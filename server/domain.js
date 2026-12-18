import { createHash } from "node:crypto";
import { catalogName, isPackageActive } from "./catalog.js";
export const FIELDS = [
  "Timestamp",
  "Your Facebook Account Name ?",
  "What are you Purchasing ?",
  "রিনিউ প্রাইস ? নাকি রেগুলার প্রাইসে নিচ্ছেন ?",
  "Contact Mobile Number (Whatsapp Preferred) ",
  "Contact Email Address",
  "NeonBytes সম্পর্কে কোথা থেকে জানলেন?",
];
const digits = "০১২৩৪৫৬৭৮৯";
export function normalizePhone(input) {
  let p = String(input ?? "")
    .replace(/[০-৯]/g, (c) => digits.indexOf(c))
    .replace(/\D/g, "");
  if (p.startsWith("00880")) p = p.slice(2);
  if (/^8801\d{9}$/.test(p)) return "+" + p;
  if (/^01\d{9}$/.test(p)) return "+88" + p;
  if (/^1\d{9}$/.test(p)) return "+880" + p;
  if (p.length >= 10 && p.length <= 15) return "+" + p;
  return p;
}
export function parseDate(value) {
  if (value instanceof Date) return value;
  const s = String(value ?? "").trim();
  const m = s.match(
    /^(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?$/,
  );
  if (m) {
    const [, month, day, year, hour, minute, second = "00"] = m;
    return new Date(
      `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}T${hour.padStart(2, "0")}:${minute}:${second}+06:00`,
    );
  }
  if (!/^\d{4}-\d\d-\d\dT.*(?:Z|[+-]\d\d:\d\d)$/.test(s))
    throw new Error("Timestamp must contain a timezone.");
  const d = new Date(s);
  if (!Number.isFinite(+d)) throw new Error("Invalid timestamp.");
  return d;
}
export function packageName(value) {
  const p = String(value ?? "")
    .trim()
    .replace(/\s+/g, " ");
  const aliases = {
    canva: "Canva Pro",
    "canva pro": "Canva Pro",
    "canva premium": "Canva Pro",
    quillboat: "QuillBot",
    quillbot: "QuillBot",
    netflix: "Netflix",
    "chatt gtp shared exclusive": "ChatGPT Plus Shared Exclusive (New)",
    exclusive: "ChatGPT Plus Shared Exclusive (New)",
    gemini: "Google AI Pro",
    "gemini pro": "Google AI Pro",
  };
  return catalogName(aliases[p.toLowerCase()] || p);
}
export function normalizeOrder(raw, source = "form") {
  const imported = source === "csv" || source === "google-form";
  const v = Array.isArray(raw)
    ? raw
    : FIELDS.map(
        (k, i) =>
          raw[k] ??
          raw[
            [
              "timestamp",
              "name",
              "package",
              "priceType",
              "phone",
              "email",
              "acquisition",
            ][i]
          ] ??
          "",
      );
  const date = parseDate(v[0]);
  date.setMilliseconds(0);
  if (!Number.isFinite(+date)) throw new Error("Invalid timestamp.");
  let phone = normalizePhone(v[4]);
  const phoneValid = phone.length >= 10 && phone.length <= 16;
  const email = String(v[5] ?? "")
      .trim()
      .toLowerCase(),
    pkg = packageName(v[2]);
  if (!phoneValid && !imported)
    throw new Error("A valid contact phone number is required.");
  if (!phoneValid) phone = String(v[4] ?? "").trim();
  if (!pkg || pkg.length > 200) throw new Error("A valid package is required.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && !imported)
    throw new Error("A valid email is required.");
  const priceType = /renew/i.test(String(v[3]))
    ? "renewal"
    : /regular/i.test(String(v[3]))
      ? "regular"
      : "unknown";
  const fingerprint = createHash("sha256")
    .update([date.toISOString(), phone, String(v[2]).trim(), email].join("|"))
    .digest("hex");
  return {
    _id: fingerprint,
    date,
    phone,
    phoneValid,
    customerKey: phoneValid
      ? phone
      : createHash("sha256")
          .update(phone + "|" + email)
          .digest("hex"),
    name: String(v[1] ?? "")
      .trim()
      .slice(0, 160),
    email,
    package: pkg,
    rawPackage: String(v[2]).trim(),
    priceType,
    acquisition: String(v[6] ?? "")
      .trim()
      .slice(0, 200),
    source,
    createdAt: new Date(),
  };
}
export function localDate(date) {
  return new Date(+new Date(date) + 21600000).toISOString().slice(0, 10);
}
export function liveSalesSummary(orders, now = new Date()) {
  const today = localDate(now);
  const yesterday = localDate(new Date(+now - 86400000));
  let todayOrders = 0,
    yesterdayOrders = 0,
    latestResponse = null;
  for (const order of orders) {
    const day = localDate(order.date);
    if (day === today) todayOrders++;
    if (day === yesterday) yesterdayOrders++;
    if (!latestResponse || +new Date(order.date) > +new Date(latestResponse))
      latestResponse = order.date;
  }
  return { today, yesterday, todayOrders, yesterdayOrders, latestResponse };
}
export function previousPeriod(from, to) {
  const shift = (s) => {
    let d = new Date(s + "T00:00:00Z");
    const day = d.getUTCDate();
    d.setUTCDate(1);
    d.setUTCMonth(d.getUTCMonth() - 1);
    const last = new Date(
      Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0),
    ).getUTCDate();
    d.setUTCDate(Math.min(day, last));
    return d.toISOString().slice(0, 10);
  };
  return { from: shift(from), to: shift(to) };
}
export function orderAmount(order, prices) {
  if (Number.isFinite(order.amount)) return order.amount;
  const p = prices.find((p) => p.name === order.package);
  if (!p) return null;
  const value =
    order.priceType === "regular"
      ? p.regular
      : order.priceType === "renewal"
        ? p.renewal
        : null;
  return typeof value === "number" ? value : null;
}
export function customerList(orders) {
  const map = new Map();
  for (const o of [...orders].sort(
    (a, b) => +new Date(a.date) - +new Date(b.date),
  )) {
    let c = map.get(o.customerKey || o.phone);
    if (!c) {
      c = {
        customerKey: o.customerKey || o.phone,
        phone: o.phone,
        name: o.name || "Unnamed customer",
        email: o.email,
        phoneValid: o.phoneValid,
        orders: 0,
        firstOrder: o.date,
        lastOrder: o.date,
        packages: [],
      };
      map.set(o.customerKey || o.phone, c);
    }
    c.orders++;
    c.lastOrder = o.date;
    if (o.name) c.name = o.name;
    if (o.email) c.email = o.email;
    if (!c.packages.includes(o.package)) c.packages.push(o.package);
  }
  return [...map.values()].sort(
    (a, b) => +new Date(b.lastOrder) - +new Date(a.lastOrder),
  );
}
export function analytics(orders, prices, from, to, pkg = "") {
  pkg = packageName(pkg);
  const previous = previousPeriod(from, to);
  const select = (a, b) =>
    orders.filter((o) => {
      const d = localDate(o.date);
      return d >= a && d <= b && (!pkg || o.package === pkg);
    });
  const current = select(from, to),
    prev = select(previous.from, previous.to);
  const identity = (o) => o.customerKey || o.phone;
  const totalCustomers = customerList(orders),
    currentCustomers = new Set(current.map(identity));
  const priorPhones = new Set(
    orders.filter((o) => localDate(o.date) < from).map(identity),
  );
  const counts = new Map();
  for (const o of current)
    counts.set(identity(o), (counts.get(identity(o)) || 0) + 1);
  const repeats = [...currentCustomers].filter(
    (p) => priorPhones.has(p) || counts.get(p) > 1,
  ).length;
  const priceValues = current.map((o) => orderAmount(o, prices));
  const revenue = priceValues.reduce((s, n) => s + (n ?? 0), 0);
  const days = [];
  for (
    let d = new Date(from + "T00:00:00Z");
    d <= new Date(to + "T00:00:00Z");
    d.setUTCDate(d.getUTCDate() + 1)
  ) {
    const day = d.toISOString().slice(0, 10);
    const offset = days.length;
    const pd = new Date(previous.from + "T00:00:00Z");
    pd.setUTCDate(pd.getUTCDate() + offset);
    const pday = pd.toISOString().slice(0, 10);
    days.push({
      date: day,
      orders: current.filter((o) => localDate(o.date) === day).length,
      previous:
        pday <= previous.to
          ? prev.filter((o) => localDate(o.date) === pday).length
          : null,
    });
  }
  const packageNames = [...new Set(orders.map((o) => o.package))];
  const packages = packageNames
    .map((name) => ({
      name,
      active: isPackageActive(name),
      count: current.filter((o) => o.package === name).length,
      previous: prev.filter((o) => o.package === name).length,
      allTime: orders.filter((o) => o.package === name).length,
    }))
    .sort((a, b) => b.count - a.count);
  const hours = Array.from({ length: 24 }, (_, hour) => ({
    hour,
    count: current.filter(
      (o) => new Date(+new Date(o.date) + 21600000).getUTCHours() === hour,
    ).length,
  }));
  const heatmap = Array.from({ length: 7 }, (_, day) =>
    Array.from({ length: 24 }, (_, hour) => ({
      day,
      hour,
      count: current.filter((o) => {
        const d = new Date(+new Date(o.date) + 21600000);
        return (d.getUTCDay() + 6) % 7 === day && d.getUTCHours() === hour;
      }).length,
    })),
  ).flat();
  const sources = Object.entries(
    current.reduce((m, o) => {
      const key = o.acquisition || "Not recorded";
      m[key] = (m[key] || 0) + 1;
      return m;
    }, {}),
  ).map(([name, value]) => ({ name, value }));
  return {
    from,
    to,
    live: liveSalesSummary(orders),
    previous,
    totals: {
      orders: current.length,
      previousOrders: prev.length,
      customers: currentCustomers.size,
      repeatCustomers: repeats,
      repeatRate: currentCustomers.size
        ? (repeats / currentCustomers.size) * 100
        : 0,
      revenue,
      estimatedOrders: current.filter(
        (o, i) => !Number.isFinite(o.amount) && priceValues[i] !== null,
      ).length,
      pricedOrders: priceValues.filter((v) => v !== null).length,
      unpricedOrders: priceValues.filter((v) => v === null).length,
      newCustomers: [...currentCustomers].filter((p) => !priorPhones.has(p))
        .length,
      allTimeCustomers: totalCustomers.length,
    },
    trend: days,
    packages,
    hours,
    heatmap,
    sources,
    recent: current
      .sort((a, b) => +new Date(b.date) - +new Date(a.date))
      .slice(0, 8),
    range: {
      min: orders.length
        ? localDate(orders.reduce((a, b) => (a.date < b.date ? a : b)).date)
        : from,
      max: orders.length
        ? localDate(orders.reduce((a, b) => (a.date > b.date ? a : b)).date)
        : to,
    },
    types: ["regular", "renewal", "unknown"].map((name) => ({
      name,
      active: isPackageActive(name),
      value: current.filter((o) => o.priceType === name).length,
    })),
  };
}
