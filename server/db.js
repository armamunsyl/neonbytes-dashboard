import "dotenv/config";
import { MongoClient } from "mongodb";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { migratePackageCatalog } from "./migrate-catalog.js";
let client, localServer, connection;
export function connectDB() {
  connection ??= openDB().catch((error) => { connection = undefined; throw error; });
  return connection;
}
async function openDB() {
  let uri = process.env.MONGODB_URI;
  if (!uri) {
    if (process.env.NODE_ENV === "production" || process.env.VERCEL)
      throw new Error("MONGODB_URI is required in production.");
    const { MongoMemoryServer } = await import("mongodb-memory-server");
    const dbPath = path.resolve("data/mongo");
    await mkdir(dbPath, { recursive: true });
    localServer = await MongoMemoryServer.create({
      instance: {
        dbPath,
        storageEngine: "wiredTiger",
        dbName: process.env.MONGODB_DB || "neonbytes",
      },
      binary: { version: "8.0.17" },
    });
    uri = localServer.getUri();
  }
  client = new MongoClient(uri, { serverSelectionTimeoutMS: 10000, maxPoolSize: 10 });
  await client.connect();
  const db = client.db(process.env.MONGODB_DB || "neonbytes");
  await Promise.all([
    db.collection("sessions").createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    db.collection("rate_limits").createIndex({ resetTime: 1 }, { expireAfterSeconds: 0 }),
    db.collection("orders").createIndex({ date: -1 }),
    db.collection("orders").createIndex({ phone: 1, date: -1 }),
    db.collection("prices").createIndex({ name: 1 }, { unique: true }),
  ]);
  const migration = await migratePackageCatalog(db);
  if (migration.updatedOrders)
    console.log("Shared package catalog updated:", migration);
  return db;
}
export async function disconnectDB() {
  await client?.close();
  await localServer?.stop({ doCleanup: false, force: false });
  connection = undefined;
}
