import { randomUUID } from "node:crypto";

// MongoDB coordinates updates across separate Vercel workers.
export function createRealtime(db, { intervalMs = 1500, lifetimeMs = 50000 } = {}) {
  const settings = db.collection("settings");
  const streams = new Set();
  return {
    async publish(type) {
      await settings.updateOne({ _id: "realtime" }, {
        $set: { version: randomUUID(), type, at: new Date() },
      }, { upsert: true });
    },
    subscribe(req, res) {
      res.set({
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
      });
      res.flushHeaders();
      res.write('retry: 1000\nevent: update\ndata: {"type":"sync"}\n\n');
      let previous = req.headers["last-event-id"], busy = false, closed = false;
      const poll = async () => {
        if (busy || closed) return;
        busy = true;
        try {
          const revision = await settings.findOne({ _id: "realtime" });
          if (!closed && revision?.version && revision.version !== previous) {
            previous = revision.version;
            res.write(`id: ${revision.version}\nevent: update\ndata: ${JSON.stringify(revision)}\n\n`);
          } else if (!closed) res.write(": heartbeat\n\n");
        } catch {
          if (!closed) res.end();
        } finally { busy = false; }
      };
      const timer = setInterval(poll, intervalMs);
      const endTimer = setTimeout(() => res.end(), lifetimeMs);
      const close = () => {
        closed = true;
        clearInterval(timer);
        clearTimeout(endTimer);
        streams.delete(closeStream);
      };
      const closeStream = () => res.end();
      streams.add(closeStream);
      res.on("close", close);
      void poll();
    },
    close() { for (const close of streams) close(); },
  };
}
