import { createHash } from "node:crypto";

// Fixed windows and counters live in MongoDB, shared by every API worker.
export class MongoRateLimitStore {
  constructor(db, prefix) {
    this.collection = db.collection("rate_limits");
    this.prefix = prefix;
  }
  init({ windowMs }) { this.windowMs = windowMs; }
  id(key) {
    const window = Math.floor(Date.now() / this.windowMs);
    return `${this.prefix}:${window}:${createHash("sha256").update(key).digest("hex")}`;
  }
  async increment(key) {
    const resetTime = new Date((Math.floor(Date.now() / this.windowMs) + 1) * this.windowMs);
    const result = await this.collection.findOneAndUpdate({ _id: this.id(key) }, {
      $inc: { totalHits: 1 }, $setOnInsert: { resetTime },
    }, { upsert: true, returnDocument: "after" });
    return { totalHits: result.totalHits, resetTime: result.resetTime };
  }
  async decrement(key) {
    await this.collection.updateOne({ _id: this.id(key), totalHits: { $gt: 0 } }, { $inc: { totalHits: -1 } });
  }
  async resetKey(key) { await this.collection.deleteOne({ _id: this.id(key) }); }
}
