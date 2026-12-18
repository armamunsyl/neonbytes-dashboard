import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { MongoMemoryServer } from "mongodb-memory-server";
import { setTimeout as delay } from "node:timers/promises";

test("authenticated API, webhook idempotency, pricing, customer lookup, and CSV export", async () => {
  const mongo = await MongoMemoryServer.create({
    binary: { version: "8.0.17" },
  });
  const port = 3021,
    secret = "test-webhook-secret-long-enough-for-tests",
    password = "test-admin-password-only";
  const child = spawn(process.execPath, ["server/index.js"], {
    env: {
      ...process.env,
      NODE_ENV: "production",
      HOST: "127.0.0.1",
      PORT: String(port),
      MONGODB_URI: mongo.getUri(),
      MONGODB_DB: "neonbytes_test",
      ADMIN_PASSWORD: password,
      GOOGLE_WEBHOOK_SECRET: secret,
      AUTO_IMPORT_CSV: "false",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  child.stdout.on("data", (d) => (output += d));
  child.stderr.on("data", (d) => (output += d));
  const base = `http://127.0.0.1:${port}`;
  let cookie = "";
  const req = (url, method = "GET", body, extra = {}) =>
    fetch(base + "/api" + url, {
      method,
      headers: {
        "Content-Type": "application/json",
        ...(cookie ? { Cookie: cookie } : {}),
        ...extra,
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  try {
    let ready = false;
    for (let i = 0; i < 80; i++) {
      try {
        if ((await req("/health")).ok) {
          ready = true;
          break;
        }
      } catch {}
      await delay(100);
    }
    assert.ok(ready, output);
    assert.equal((await req("/orders")).status, 401);
    assert.equal(
      (await req("/calendar-comparison?date=2026-12-18")).status,
      401,
    );
    assert.equal(
      (await req("/login", "POST", { password: "wrong" })).status,
      401,
    );
    const login = await req("/login", "POST", { password });
    assert.equal(login.status, 200);
    cookie = login.headers.get("set-cookie").split(";")[0];
    assert.ok(login.headers.get("set-cookie").includes("HttpOnly"));
    const order = {
      timestamp: "2026-12-18T09:56:26Z",
      name: "=SUM(1)",
      phone: "01712345678",
      email: "customer@example.com",
      package: "Test Package",
      priceType: "Regular Price",
      acquisition: "Website",
    };
    assert.equal(
      (await req("/webhooks/google-form", "POST", order)).status,
      401,
    );
    const webhook = () =>
      req("/webhooks/google-form", "POST", order, {
        "X-Webhook-Secret": secret,
      });
    const first = await (await webhook()).json();
    assert.equal(first.inserted, true);
    const second = await (await webhook()).json();
    assert.equal(second.inserted, false);
    let list = await (await req("/orders")).json();
    assert.equal(list.total, 1);
    assert.equal(list.rows[0].amount, null);
    assert.equal(
      (
        await req("/prices", "PUT", {
          prices: [{ name: "Test Package", regular: -1, renewal: 200 }],
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await req("/prices", "PUT", {
          prices: [{ name: "Test Package", regular: 300, renewal: 250 }],
        })
      ).status,
      200,
    );
    list = await (await req("/orders")).json();
    assert.equal(list.rows[0].amount, 300);
    const customer = await (
      await req("/customers/" + encodeURIComponent("+8801712345678"))
    ).json();
    assert.equal(customer.customer.orders, 1);
    const website = await req("/orders", "POST", {
      ...order,
      priceType: "regular",
    });
    assert.equal(website.status, 201);
    await req("/prices", "PUT", {
      prices: [{ name: "Test Package", regular: 350, renewal: 250 }],
    });
    list = await (await req("/orders")).json();
    assert.equal(list.rows.find((o) => o.source === "website").amount, 300);
    assert.equal(list.rows.find((o) => o.source === "google-form").amount, 350);
    const csv = await (await req("/orders?export=csv")).text();
    assert.ok(csv.includes('"\'=SUM(1)"'));
    assert.ok(csv.includes("Amount (BDT)"));
    assert.equal((await req("/analytics?from=bad&to=2026-12-18")).status, 400);
    assert.equal(
      (await req("/orders", "POST", { ...order, phone: "1" })).status,
      400,
    );
    assert.equal(
      (
        await req(
          "/prices",
          "PUT",
          { prices: [{ name: "Test Package", regular: 10, renewal: 10 }] },
          { Origin: "https://attacker.example" },
        )
      ).status,
      403,
    );
    const standardResponse = await req(
      "/webhooks/google-form",
      "POST",
      { ...order, package: "ChatGPT Plus Shared (1)" },
      { "X-Webhook-Secret": secret },
    );
    assert.equal(standardResponse.status, 200);
    const lightResponse = await req(
      "/webhooks/google-form",
      "POST",
      { ...order, package: "ChatGPT Plus Shared (2)" },
      { "X-Webhook-Secret": secret },
    );
    assert.equal(lightResponse.status, 200);
    const catalog = await (await req("/prices")).json();
    assert.equal(
      catalog.find((p) => p.name === "ChatGPT Plus Shared Light").active,
      false,
    );
    assert.equal(
      catalog.find((p) => p.name === "ChatGPT Plus Shared Standard").active,
      true,
    );
    assert.ok(
      !catalog.some(
        (p) =>
          p.name === "ChatGPT Plus Shared (1)" ||
          p.name === "ChatGPT Plus Shared (2)",
      ),
    );
    for (const retiredName of [
      "ChatGPT Plus Shared (2)",
      "ChatGPT Plus Shared Lite",
      "ChatGPT Plus Shared Light",
    ]) {
      const retiredResponse = await req("/orders", "POST", {
        ...order,
        package: retiredName,
      });
      assert.equal(retiredResponse.status, 400);
      assert.match((await retiredResponse.json()).error, /discontinued/i);
    }
    assert.equal(
      (await req("/calendar-comparison?date=2026-02-31")).status,
      400,
    );
    assert.equal(
      (await req("/calendar-comparison?date=2026-12-18&month=bad")).status,
      400,
    );
    const comparisonResponse = await req(
      "/calendar-comparison?date=2026-12-18",
    );
    assert.equal(comparisonResponse.status, 200);
    const comparison = await comparisonResponse.json();
    assert.equal(comparison.dayOfMonth, 18);
    assert.ok(comparison.months.find((m) => m.month === "2026-12").total >= 3);
    assert.equal(
      comparison.packages.find((p) => p.name === "ChatGPT Plus Shared Light")
        .active,
      false,
    );
    assert.ok(!JSON.stringify(comparison).includes("customer@example.com"));
    await req("/logout", "POST", {});
    assert.equal((await req("/orders")).status, 401);
  } finally {
    child.kill("SIGTERM");
    await new Promise((resolve) => {
      child.once("exit", resolve);
      setTimeout(() => {
        child.kill("SIGKILL");
        resolve();
      }, 5000).unref();
    });
    await mongo.stop();
  }
});
