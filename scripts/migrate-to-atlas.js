import "dotenv/config";
import { MongoClient, BSON } from "mongodb";
import { MongoMemoryServer } from "mongodb-memory-server";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

// Run with the development API stopped. Existing prices and captured amounts survive.
if (!process.env.MONGODB_URI) throw new Error("Set MONGODB_URI in .env first.");
const dbName = process.env.MONGODB_DB || "neonbytes";
const sourceDbName = process.env.LOCAL_MONGODB_DB || "neonbytes";
const local = await MongoMemoryServer.create({
  binary: { version: "8.0.17" },
  instance: { dbPath: path.resolve("data/mongo"), storageEngine: "wiredTiger", dbName: sourceDbName },
});
const source = new MongoClient(local.getUri());
const target = new MongoClient(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 15000 });
try {
  await Promise.all([source.connect(), target.connect()]);
  const collections = ["orders", "prices", "catalog_history", "settings"];
  const snapshots = {};
  for (const name of collections) snapshots[name] = await source.db(sourceDbName).collection(name).find().toArray();
  if (!snapshots.orders.length) throw new Error("Local database has no orders. No changes made to Atlas.");
  await mkdir("data/backups", { recursive: true });
  await writeFile(`data/backups/pre-atlas-${Date.now()}.json`, BSON.EJSON.stringify(snapshots), { mode: 0o600 });
  for (const name of collections) {
    const destination = target.db(dbName).collection(name);
    // Never overwrite pre-existing cloud records or prices on a repeated migration.
    const docs = snapshots[name];
    if (docs.length) await destination.bulkWrite(docs.map((doc) => ({
      updateOne: { filter: { _id: doc._id }, update: { $setOnInsert: doc }, upsert: true },
    })), { ordered: false });
    const ids = docs.map((doc) => doc._id);
    const verified = ids.length ? await destination.countDocuments({ _id: { $in: ids } }) : 0;
    if (verified !== docs.length) throw new Error(`Verification failed for ${name}`);
    console.log(`${name}: ${docs.length} local records verified in Atlas`);
  }
} finally {
  await Promise.all([source.close(), target.close()]);
  await local.stop({ doCleanup: false, force: false });
}
