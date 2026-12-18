import { readFile } from "node:fs/promises";
import { parse } from "csv-parse/sync";
import { normalizeOrder } from "./domain.js";
import { connectDB, disconnectDB } from "./db.js";
export async function importCSV(db, path) {
  const rows = parse(await readFile(path, "utf8"), {
    columns: true,
    bom: true,
    skip_empty_lines: true,
  });
  const docs = rows.map((r, i) => {
    try {
      return normalizeOrder(r, "csv");
    } catch (e) {
      throw new Error(`CSV row ${i + 2}: ${e.message}`);
    }
  });
  if (!docs.length) return { total: 0, inserted: 0 };
  const r = await db.collection("orders").bulkWrite(
    docs.map((d) => ({
      updateOne: {
        filter: { _id: d._id },
        update: { $setOnInsert: d },
        upsert: true,
      },
    })),
    { ordered: false },
  );
  return {
    total: rows.length,
    inserted: r.upsertedCount,
    duplicates: rows.length - r.upsertedCount,
  };
}
if (process.argv[1]?.endsWith("/import.js")) {
  if (!process.argv[2])
    throw new Error("Usage: npm run import -- /path/to/responses.csv");
  try {
    const db = await connectDB();
    console.log(await importCSV(db, process.argv[2]));
  } finally {
    await disconnectDB();
  }
}
