import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { MongoMemoryServer } from "mongodb-memory-server";
import { MongoClient } from "mongodb";
import { setTimeout as delay } from "node:timers/promises";

test("separate API workers share login sessions, webhook updates and logout", async () => {
  const mongo = await MongoMemoryServer.create({ binary: { version: "8.0.17" } });
  const password = "workers-test-password", secret = "workers-test-webhook-secret-123456";
  const workers = [3022, 3023].map((port) => spawn(process.execPath, ["server/index.js"], {
    env: { ...process.env, PORT: String(port), HOST: "127.0.0.1", NODE_ENV: "production", MONGODB_URI: mongo.getUri(), MONGODB_DB: "workers", ADMIN_PASSWORD: password, GOOGLE_WEBHOOK_SECRET: secret, AUTO_IMPORT_CSV: "false" },
    stdio: "ignore",
  }));
  const client = new MongoClient(mongo.getUri());
  const abort = new AbortController();
  let reader;
  try {
    for (const port of [3022, 3023]) {
      let ready = false;
      for (let attempt = 0; attempt < 100; attempt++) {
        try { if ((await fetch(`http://127.0.0.1:${port}/api/health`)).ok) { ready = true; break; } } catch {}
        await delay(100);
      }
      assert.ok(ready, `worker ${port} starts`);
    }
    const login = await fetch("http://127.0.0.1:3022/api/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password }) });
    const cookie = login.headers.get("set-cookie").split(";")[0];
    assert.equal((await fetch("http://127.0.0.1:3023/api/orders", { headers: { Cookie: cookie } })).status, 200);
    await client.connect();
    const session = await client.db("workers").collection("sessions").findOne();
    assert.notEqual(session._id, cookie.split("=")[1], "DB only stores the token hash");
    const stream = await fetch("http://127.0.0.1:3023/api/events", { headers: { Cookie: cookie }, signal: abort.signal });
    reader = stream.body.getReader();
    await reader.read();
    const webhook = await fetch("http://127.0.0.1:3022/api/webhooks/google-form", { method: "POST", headers: { "Content-Type": "application/json", "X-Webhook-Secret": secret }, body: JSON.stringify({ timestamp: "2026-12-18T12:00:00Z", name: "Worker Test", phone: "01712345678", email: "workers@example.com", package: "Test Package", priceType: "Regular Price" }) });
    assert.equal(webhook.status, 200);
    const result = await Promise.race([
      (async () => {
        let text = "";
        while (!text.includes('"type":"order"')) {
          const part = await reader.read();
          if (part.done) throw new Error("SSE ended before cross-worker update");
          text += new TextDecoder().decode(part.value);
        }
        return text;
      })(),
      delay(7000).then(() => { throw new Error("Cross-worker update timed out"); }),
    ]);
    assert.match(result, /event: update/);
    const status = await (await fetch("http://127.0.0.1:3023/api/status", { headers: { Cookie: cookie } })).json();
    assert.ok(status.lastSync);
    await fetch("http://127.0.0.1:3023/api/logout", { method: "POST", headers: { Cookie: cookie } });
    assert.equal((await fetch("http://127.0.0.1:3022/api/orders", { headers: { Cookie: cookie } })).status, 401);
  } finally {
    abort.abort();
    await reader?.cancel().catch(() => {});
    await Promise.all(workers.map((child) => new Promise((resolve) => { child.once("exit", resolve); child.kill("SIGTERM"); })));
    await client.close();
    await mongo.stop();
  }
});
