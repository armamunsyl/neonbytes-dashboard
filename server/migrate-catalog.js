import { PACKAGE_MERGES, catalogName } from "./catalog.js";

// Safe to rerun: preserve order IDs, source labels, captured amounts, and price archives.
export async function migratePackageCatalog(db) {
  const orders = db.collection("orders");
  const prices = db.collection("prices");
  const [names, storedPrices] = await Promise.all([
    orders.distinct("package"),
    prices.find().toArray(),
  ]);
  let updatedOrders = 0;
  for (const group of PACKAGE_MERGES) {
    const oldNames = names.filter(
      (name) => name !== group.name && catalogName(name) === group.name,
    );
    const relatedPrices = storedPrices.filter(
      (p) => catalogName(p.name) === group.name,
    );
    const oldPrices = relatedPrices.filter((p) => p.name !== group.name);
    if (!oldNames.length && !oldPrices.length) continue;

    // Archive all existing price records before consolidating the catalog entries.
    for (const price of relatedPrices) {
      await db
        .collection("catalog_history")
        .updateOne(
          { _id: "shared-package-merge-v1:" + price.name },
          {
            $setOnInsert: {
              original: price,
              mergedInto: group.name,
              archivedAt: new Date(),
            },
          },
          { upsert: true },
        );
    }
    const preferred = [group.name, ...group.aliases].flatMap((name) =>
      relatedPrices.filter((p) => p.name.toLowerCase() === name.toLowerCase()),
    );
    const selected = Object.fromEntries(
      ["regular", "renewal"].map((key) => [
        key,
        preferred.find((p) => typeof p[key] === "number")?.[key] ?? null,
      ]),
    );
    await prices.updateOne(
      { name: group.name },
      { $set: { ...selected, name: group.name, updatedAt: new Date() } },
      { upsert: true },
    );
    for (const oldName of oldNames) {
      const result = await orders.updateMany({ package: oldName }, [
        {
          $set: {
            rawPackage: { $ifNull: ["$rawPackage", "$package"] },
            package: { $literal: group.name },
          },
        },
      ]);
      updatedOrders += result.modifiedCount;
    }
    if (oldPrices.length)
      await prices.deleteMany({ _id: { $in: oldPrices.map((p) => p._id) } });
  }
  if (updatedOrders) {
    await db
      .collection("settings")
      .updateOne(
        { _id: "shared-package-merge-v1" },
        { $set: { updatedOrders, completedAt: new Date() } },
        { upsert: true },
      );
  }
  return { updatedOrders };
}
