import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { MongoMemoryServer } from "mongodb-memory-server";
import { MongoClient } from "mongodb";
import {
  PACKAGE_MERGES,
  SHARED_STANDARD,
  SHARED_LIGHT,
  isPackageActive,
} from "../server/catalog.js";
import {
  packageName,
  normalizeOrder,
  analytics,
  FIELDS,
} from "../server/domain.js";
import { migratePackageCatalog } from "../server/migrate-catalog.js";
import { importCSV } from "../server/import.js";

test("confirmed old package labels share canonical names, retaining source labels", () => {
  for (const group of PACKAGE_MERGES)
    for (const name of [group.name, ...group.aliases]) {
      assert.equal(packageName("  " + name.toUpperCase() + "  "), group.name);
    }
  assert.equal(
    packageName("ChatGPT Plus Shared Exclusive (New)"),
    "ChatGPT Plus Shared Exclusive (New)",
  );
  assert.equal(isPackageActive("ChatGPT Plus Shared (2)"), false);
  assert.equal(isPackageActive("ChatGPT Plus Shared Lite"), false);
  assert.equal(isPackageActive(SHARED_STANDARD), true);
  const raw = {
    timestamp: "12/18/2026 15:56:26",
    phone: "01712345678",
    email: "customer@example.com",
    name: "Customer",
    package: "ChatGPT Plus Shared (1)",
    priceType: "Regular Price",
  };
  const csv = normalizeOrder(raw, "csv"),
    webhook = normalizeOrder(
      { ...raw, timestamp: "2026-12-18T09:56:26Z" },
      "google-form",
    );
  assert.equal(csv.package, SHARED_STANDARD);
  assert.equal(csv.rawPackage, raw.package);
  assert.equal(csv._id, webhook._id);
});

test("catalog migration keeps every order, captured amount, source label, and archived price; re-import stays idempotent", async () => {
  const mongo = await MongoMemoryServer.create({
    binary: { version: "8.0.17" },
  });
  const client = new MongoClient(mongo.getUri());
  await client.connect();
  const db = client.db("catalog_migration_test");
  const directory = await mkdtemp(path.join(tmpdir(), "neonbytes-catalog-"));
  try {
    await db.collection("prices").createIndex({ name: 1 }, { unique: true });
    const labels = [
      "ChatGPT Plus Shared (1)",
      SHARED_STANDARD,
      "ChatGPT Plus Shared (2)",
      "ChatGPT Plus Shared Lite",
      "ChatGPT Plus Shared Exclusive (New)",
    ];
    const sourceRows = labels.map((name, i) => [
      `12/18/2026 15:56:${String(10 + i).padStart(2, "0")}`,
      "Customer",
      name,
      "Regular Price",
      "01712345678",
      "customer@example.com",
      "Website",
    ]);
    const legacy = sourceRows.map((row, i) => ({
      ...normalizeOrder(row, "csv"),
      package: labels[i],
      ...(i === 3 ? { amount: 129 } : {}),
    }));
    await db.collection("orders").insertMany(legacy);
    await db.collection("prices").insertMany([
      { name: labels[0], regular: 300, renewal: 329 },
      { name: SHARED_STANDARD, regular: 349, renewal: null },
      { name: labels[2], regular: 279, renewal: 265 },
      { name: labels[3], regular: 299, renewal: 285 },
    ]);
    const result = await migratePackageCatalog(db);
    assert.equal(result.updatedOrders, 3);
    const orders = await db.collection("orders").find().toArray();
    assert.equal(orders.length, 5);
    assert.deepEqual(
      orders.map((o) => o._id).sort(),
      legacy.map((o) => o._id).sort(),
    );
    for (const before of legacy) {
      const after = orders.find((o) => o._id === before._id);
      assert.equal(after.rawPackage, before.rawPackage);
      assert.equal(after.amount, before.amount);
    }
    assert.deepEqual(
      [...new Set(orders.map((o) => o.package))].sort(),
      [SHARED_STANDARD, SHARED_LIGHT, labels[4]].sort(),
    );
    const prices = await db.collection("prices").find().toArray();
    assert.equal(prices.length, 2);
    const standard = prices.find((p) => p.name === SHARED_STANDARD),
      light = prices.find((p) => p.name === SHARED_LIGHT);
    assert.equal(standard.regular, 349);
    assert.equal(standard.renewal, 329);
    assert.equal(light.regular, 299);
    assert.equal(light.renewal, 285);
    assert.equal(await db.collection("catalog_history").countDocuments(), 4);
    const report = analytics(orders, prices, "2026-12-18", "2026-12-18");
    assert.equal(
      report.packages.find((p) => p.name === SHARED_STANDARD).count,
      2,
    );
    assert.equal(report.packages.find((p) => p.name === SHARED_LIGHT).count, 2);
    assert.equal(
      report.packages.find((p) => p.name === SHARED_LIGHT).active,
      false,
    );
    const csvFile = path.join(directory, "responses.csv");
    const cell = (v) => '"' + String(v).replace(/"/g, '""') + '"';
    await writeFile(
      csvFile,
      [FIELDS, ...sourceRows].map((row) => row.map(cell).join(",")).join("\n"),
    );
    const imported = await importCSV(db, csvFile);
    assert.equal(imported.inserted, 0);
    assert.equal(imported.duplicates, 5);
    await db
      .collection("prices")
      .updateOne({ name: SHARED_STANDARD }, { $set: { regular: 449 } });
    assert.equal((await migratePackageCatalog(db)).updatedOrders, 0);
    assert.equal(
      (await db.collection("prices").findOne({ name: SHARED_STANDARD }))
        .regular,
      449,
    );
    assert.equal(await db.collection("catalog_history").countDocuments(), 4);
  } finally {
    await client.close();
    await mongo.stop();
    await rm(directory, { recursive: true, force: true });
  }
});
