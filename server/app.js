import "dotenv/config";
import express from "express";
import cookieParser from "cookie-parser";
import { rateLimit } from "express-rate-limit";
import {
  randomBytes,
  timingSafeEqual,
  createHash,
  randomUUID,
} from "node:crypto";
import { existsSync } from "node:fs";
import path from "node:path";
import { connectDB } from "./db.js";
import { createRealtime } from "./realtime.js";
import { MongoRateLimitStore } from "./rate-limit.js";
import { importCSV } from "./import.js";
import {
  analytics,
  normalizeOrder,
  normalizePhone,
  customerList,
  localDate,
  orderAmount,
  packageName,
} from "./domain.js";
import { isPackageActive } from "./catalog.js";
import {
  calendarComparison,
  validCalendarDate,
} from "./calendar-comparison.js";
export async function createApp() {
const production = (process.env.NODE_ENV === "production" || !!process.env.VERCEL),
  password = process.env.ADMIN_PASSWORD;
if (production && (!password || password.length < 12))
  throw new Error("Set ADMIN_PASSWORD to at least 12 characters.");
const db = await connectDB();
if (
  process.env.AUTO_IMPORT_CSV !== "false" &&
  (await db.collection("orders").countDocuments()) === 0 &&
  existsSync("data/import.csv")
)
  console.log("CSV import:", await importCSV(db, "data/import.csv"));
const app = express();
app.disable("x-powered-by");
if (production) app.set("trust proxy", Number(process.env.TRUST_PROXY) || 1);
app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "same-origin");
  res.setHeader("X-Frame-Options", "DENY");
  next();
});
app.use(express.json({ limit: "128kb" }));
app.use(cookieParser());
app.use("/api", (_, res, next) => { res.set("Cache-Control", "no-store"); next(); });
const sessions = db.collection("sessions");
const sessionId = (token) => createHash("sha256").update(String(token || "")).digest("hex");
const sessionValid = async (token) => !!token && /^[a-f0-9]{64}$/.test(token) && !!(await sessions.findOne({ _id: sessionId(token), expiresAt: { $gt: new Date() } }));
const safeEqual = (a, b) => {
  const aa = Buffer.from(String(a || "")),
    bb = Buffer.from(String(b || ""));
  return aa.length === bb.length && timingSafeEqual(aa, bb);
};
const auth = async (req, res, next) => {
  if ((!production && !password) || await sessionValid(req.cookies.nb_session)) return next();
  res.status(401).json({ error: "Please sign in to your dashboard." });
};
app.get("/api/health", (_, res) => res.json({ ok: true }));
app.get("/api/session", async (req, res) => {
  const valid = (!production && !password) || await sessionValid(req.cookies.nb_session);
  res.json({ authenticated: valid, local: !production && !password });
});
app.post(
  "/api/login",
  rateLimit({
    store: new MongoRateLimitStore(db, "login"),
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: true,
    legacyHeaders: false,
  }),
  async (req, res) => {
    if (!password || !safeEqual(req.body.password, password))
      return res.status(401).json({ error: "Incorrect password." });
    const token = randomBytes(32).toString("hex");
    await sessions.insertOne({ _id: sessionId(token), expiresAt: new Date(Date.now() + 86400000) });
    res.cookie("nb_session", token, {
      httpOnly: true,
      secure: production,
      sameSite: "strict",
      maxAge: 86400000,
    });
    res.json({ ok: true });
  },
);
app.post("/api/logout", async (req, res) => {
  await sessions.deleteOne({ _id: sessionId(req.cookies.nb_session) });
  res.clearCookie("nb_session");
  res.json({ ok: true });
});
const realtime = createRealtime(db);
const emit = realtime.publish;
app.locals.closeStreams = realtime.close;
async function saveOrder(raw, source) {
  const doc = normalizeOrder(raw, source);
  if (source === "website") {
    if (!isPackageActive(doc.package))
      throw new Error(
        "Shared Light is discontinued and cannot be used for new orders.",
      );
    doc._id = randomUUID();
    const price = await db.collection("prices").findOne({ name: doc.package });
    const amount =
      doc.priceType === "regular"
        ? price?.regular
        : doc.priceType === "renewal"
          ? price?.renewal
          : null;
    if (typeof amount === "number") doc.amount = amount;
  }
  const result = await db
    .collection("orders")
    .updateOne({ _id: doc._id }, { $setOnInsert: doc }, { upsert: true });
  if (result.upsertedCount) {
    await emit("order");
  }
  return { inserted: !!result.upsertedCount, id: doc._id };
}
app.post(
  "/api/webhooks/google-form",
  rateLimit({
    store: new MongoRateLimitStore(db, "webhook"),
    windowMs: 60000,
    limit: 120,
    standardHeaders: true,
    legacyHeaders: false,
  }),
  async (req, res) => {
    const key = process.env.GOOGLE_WEBHOOK_SECRET;
    if (!key || key.length < 24)
      return res
        .status(503)
        .json({ error: "Google Form webhook is not configured." });
    if (!safeEqual(req.headers["x-webhook-secret"], key))
      return res.status(401).json({ error: "Invalid webhook secret." });
    try {
      const result = await saveOrder(req.body, "google-form");
      const lastSync = new Date();
      await db
        .collection("settings")
        .updateOne({ _id: "sync" }, { $set: { lastSync } }, { upsert: true });
      res.json({ ok: true, ...result });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  },
);
app.use("/api", auth);
app.use("/api", (req, res, next) => {
  if (
    !["GET", "HEAD", "OPTIONS"].includes(req.method) &&
    req.headers.origin &&
    ![
      `${req.protocol}://${req.get("host")}`,
      process.env.APP_ORIGIN,
      ...(!production
        ? ["http://127.0.0.1:5173", "http://localhost:5173"]
        : []),
    ].includes(req.headers.origin)
  )
    return res.status(403).json({ error: "Invalid request origin." });
  next();
});
app.get("/api/events", realtime.subscribe);
app.get("/api/status", async (_, res) => {
  const count = await db.collection("orders").countDocuments();
  res.json({
    database: process.env.MONGODB_URI ? "MongoDB connected" : "Local MongoDB",
    local: !process.env.MONGODB_URI,
    googleConfigured: !!process.env.GOOGLE_WEBHOOK_SECRET,
    lastSync: (await db.collection("settings").findOne({ _id: "sync" }))?.lastSync || null,
    orders: count,
    timezone: "Asia/Dhaka",
    telegramConfigured: !!process.env.TELEGRAM_BOT_TOKEN,
  });
});
function validRange(req) {
  const from = String(req.query.from || ""),
    to = String(req.query.to || "");
  if (
    !/^\d{4}-\d\d-\d\d$/.test(from) ||
    !/^\d{4}-\d\d-\d\d$/.test(to) ||
    !Number.isFinite(+new Date(from)) ||
    !Number.isFinite(+new Date(to)) ||
    new Date(from).toISOString().slice(0, 10) !== from ||
    new Date(to).toISOString().slice(0, 10) !== to ||
    from > to ||
    (+new Date(to) - +new Date(from)) / 86400000 > 366
  )
    throw new Error("Select a valid date range of up to 367 days.");
  return { from, to };
}
app.get("/api/analytics", async (req, res) => {
  let range;
  try {
    range = validRange(req);
  } catch (e) {
    return res.status(400).json({ error: e.message });
  }
  const [orders, prices] = await Promise.all([
    db.collection("orders").find().toArray(),
    db.collection("prices").find().toArray(),
  ]);
  res.json(
    analytics(
      orders,
      prices,
      range.from,
      range.to,
      String(req.query.package || ""),
    ),
  );
});
app.get("/api/calendar-comparison", async (req, res) => {
  const selectedDate = String(req.query.date || ""),
    month = String(req.query.month || selectedDate.slice(0, 7));
  if (!validCalendarDate(selectedDate) || !validCalendarDate(month + "-01"))
    return res
      .status(400)
      .json({ error: "Select a valid calendar date and month." });
  const orders = await db
    .collection("orders")
    .find({}, { projection: { date: 1, package: 1, priceType: 1 } })
    .toArray();
  res.json(
    calendarComparison(
      orders,
      selectedDate,
      month,
      String(req.query.package || ""),
    ),
  );
});
app.get("/api/orders", async (req, res) => {
  const all = await db.collection("orders").find().sort({ date: -1 }).toArray();
  let rows = all;
  if (req.query.from || req.query.to) {
    try {
      const { from, to } = validRange(req);
      rows = rows.filter(
        (o) => localDate(o.date) >= from && localDate(o.date) <= to,
      );
    } catch (e) {
      return res.status(400).json({ error: e.message });
    }
  }
  if (req.query.package)
    rows = rows.filter((o) => o.package === packageName(req.query.package));
  const q = String(req.query.q || "").toLowerCase();
  if (q)
    rows = rows.filter((o) =>
      [o.name, o.phone, o.email, o.package].some((v) =>
        v.toLowerCase().includes(q),
      ),
    );
  const prices = await db.collection("prices").find().toArray();
  if (req.query.export === "csv") {
    const cell = (v) =>
      '"' +
      String(v ?? "")
        .replace(/^[=+@\-\t\r]/, "'$&")
        .replace(/"/g, '""') +
      '"';
    res
      .type("text/csv")
      .attachment("neonbytes-sales.csv")
      .send(
        "\uFEFF" +
          [
            [
              "Date (Asia/Dhaka)",
              "Name",
              "Phone",
              "Email",
              "Package",
              "Price type",
              "Amount (BDT)",
            ],
            ...rows.map((o) => [
              new Date(+o.date + 21600000)
                .toISOString()
                .replace("T", " ")
                .slice(0, 19),
              o.name,
              o.phone,
              o.email,
              o.package,
              o.priceType,
              orderAmount(o, prices),
            ]),
          ]
            .map((r) => r.map(cell).join(","))
            .join("\r\n"),
      );
    return;
  }
  const page = Math.max(1, parseInt(req.query.page) || 1),
    limit = 12;
  res.json({
    rows: rows
      .slice((page - 1) * limit, page * limit)
      .map((o) => ({ ...o, amount: orderAmount(o, prices) })),
    total: rows.length,
    page,
    pages: Math.ceil(rows.length / limit),
  });
});
app.get("/api/customers", async (req, res) => {
  let customers = customerList(await db.collection("orders").find().toArray());
  const q = String(req.query.q || "").toLowerCase();
  if (q)
    customers = customers.filter((c) =>
      [c.name, c.phone, c.email].some((v) => v.toLowerCase().includes(q)),
    );
  const page = Math.max(1, parseInt(req.query.page) || 1);
  res.json({
    rows: customers.slice((page - 1) * 12, page * 12),
    total: customers.length,
    pages: Math.ceil(customers.length / 12),
  });
});
app.get("/api/customers/:phone", async (req, res) => {
  const rows = await db
    .collection("orders")
    .find({
      $or: [
        { customerKey: req.params.phone },
        { phone: normalizePhone(req.params.phone) },
        { phone: req.params.phone },
      ],
    })
    .sort({ date: -1 })
    .toArray();
  if (!rows.length) return res.json({ customer: null, orders: [] });
  res.json({ customer: customerList(rows)[0], orders: rows });
});
app.get("/api/prices", async (_, res) => {
  const names = await db.collection("orders").distinct("package");
  const prices = await db.collection("prices").find().toArray();
  res.json(
    names.sort().map((name) => ({
      name,
      regular: null,
      renewal: null,
      ...prices.find((p) => p.name === name),
      active: isPackageActive(name),
    })),
  );
});
app.put("/api/prices", async (req, res) => {
  const prices = req.body.prices;
  if (!Array.isArray(prices) || prices.length > 100)
    return res.status(400).json({ error: "Invalid price list." });
  const names = await db.collection("orders").distinct("package");
  for (const p of prices) {
    if (
      !names.includes(p.name) ||
      ["regular", "renewal"].some(
        (k) =>
          p[k] !== null &&
          (typeof p[k] !== "number" ||
            !Number.isFinite(p[k]) ||
            p[k] < 0 ||
            p[k] > 1000000),
      )
    )
      return res.status(400).json({
        error: "Prices must be empty or a valid non-negative number.",
      });
  }
  await db.collection("prices").bulkWrite(
    prices.map((p) => ({
      updateOne: {
        filter: { name: p.name },
        update: {
          $set: {
            name: p.name,
            regular: p.regular,
            renewal: p.renewal,
            updatedAt: new Date(),
          },
        },
        upsert: true,
      },
    })),
  );
  await emit("prices");
  res.json({ ok: true });
});
app.post(
  "/api/orders",
  rateLimit({
    store: new MongoRateLimitStore(db, "orders"),
    windowMs: 60000,
    limit: 20,
    standardHeaders: true,
    legacyHeaders: false,
  }),
  async (req, res) => {
    try {
      const raw = { ...req.body, timestamp: new Date().toISOString() };
      const result = await saveOrder(raw, "website");
      res.status(201).json({ ok: true, ...result });
      if (
        result.inserted &&
        process.env.TELEGRAM_BOT_TOKEN &&
        process.env.TELEGRAM_CHAT_ID
      ) {
        fetch(
          `https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/sendMessage`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              chat_id: process.env.TELEGRAM_CHAT_ID,
              text: `New NeonBytes order\n${raw.name}\n${raw.package}\n${raw.phone}\n${raw.email}`,
            }),
            signal: AbortSignal.timeout(10000),
          },
        ).catch(() =>
          console.warn(
            "Telegram notification could not be delivered. Order is saved.",
          ),
        );
      }
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  },
);
app.use("/api", (_, res) =>
  res.status(404).json({ error: "Endpoint not found." }),
);
if (production && !process.env.VERCEL) {
  app.use(express.static(path.resolve("dist")));
  app.get("/{*path}", (_, res) =>
    res.sendFile(path.resolve("dist/index.html")),
  );
}
app.use((err, req, res, next) => {
  console.error(err.message);
  res.status(err.status || 500).json({
    error:
      err.status === 400
        ? "Invalid request."
        : "Something went wrong. Please try again.",
  });
});
return app;
}
