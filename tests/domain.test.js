import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizePhone,
  normalizeOrder,
  previousPeriod,
  analytics,
  orderAmount,
  customerList,
  liveSalesSummary,
} from "../server/domain.js";
const sample = {
  timestamp: "12/18/2026 15:56:26",
  name: "A customer",
  phone: "01712345678",
  email: "customer@example.com",
  package: "ChatGPT Plus Shared Standard",
  priceType: "Regular Price",
  acquisition: "ফেসবুক গ্রুপ",
};
test("Bangladeshi phone formats share one identity", () => {
  for (const p of [
    "01712-345678",
    "+8801712345678",
    "8801712345678",
    "008801712345678",
    "1712345678",
    "০১৭১২৩৪৫৬৭৮",
  ])
    assert.equal(normalizePhone(p), "+8801712345678");
});
test("CSV Dhaka timestamps and Apps Script ISO timestamps deduplicate", () => {
  const csv = normalizeOrder(sample, "csv");
  const webhook = normalizeOrder(
    {
      ...sample,
      timestamp: "2026-12-18T09:56:26.123Z",
      phone: "+8801712345678",
    },
    "google-form",
  );
  assert.equal(csv._id, webhook._id);
  assert.equal(csv.date.toISOString(), "2026-12-18T09:56:26.000Z");
});
test("same-date comparison clamps short months", () => {
  assert.deepEqual(previousPeriod("2026-03-01", "2026-03-31"), {
    from: "2026-02-01",
    to: "2026-02-28",
  });
  assert.deepEqual(previousPeriod("2026-01-05", "2026-01-18"), {
    from: "2025-12-05",
    to: "2025-12-18",
  });
});
test("historical missing prices and unknown price types never produce invented revenue", () => {
  const o = normalizeOrder(sample, "csv");
  assert.equal(orderAmount(o, []), null);
  assert.equal(
    orderAmount({ ...o, priceType: "unknown" }, [
      { name: o.package, regular: 300, renewal: 250 },
    ]),
    null,
  );
  assert.equal(
    orderAmount(o, [{ name: o.package, regular: 0, renewal: null }]),
    0,
  );
  assert.equal(
    orderAmount({ ...o, amount: 280 }, [{ name: o.package, regular: 300 }]),
    280,
  );
});
test("one customer retains purchase history across phone formatting", () => {
  const a = normalizeOrder(sample, "csv"),
    b = normalizeOrder(
      { ...sample, timestamp: "12/18/2026 16:56:26", phone: "+8801712345678" },
      "csv",
    );
  const c = customerList([a, b]);
  assert.equal(c.length, 1);
  assert.equal(c[0].orders, 2);
});
test("malformed historical phones are preserved and do not merge unrelated emails", () => {
  const a = normalizeOrder({ ...sample, phone: "123" }, "csv"),
    b = normalizeOrder(
      { ...sample, phone: "123", email: "someone-else@example.com" },
      "csv",
    );
  assert.equal(a.phoneValid, false);
  assert.equal(customerList([a, b]).length, 2);
  assert.throws(() => normalizeOrder({ ...sample, phone: "123" }, "website"));
});
test("Google Form responses with incomplete contact details are retained for review", () => {
  const order = normalizeOrder(
    { ...sample, phone: "123", email: "incomplete" },
    "google-form",
  );
  assert.equal(order.phoneValid, false);
  assert.equal(order.phone, "123");
  assert.equal(order.email, "incomplete");
});
test("analytics uses Dhaka midnight, previous calendar month, and hourly totals", () => {
  const rows = [
    normalizeOrder({ ...sample, timestamp: "2026-11-18T17:59:00Z" }, "csv"),
    normalizeOrder({ ...sample, timestamp: "2026-12-17T18:01:00Z" }, "csv"),
    normalizeOrder({ ...sample, timestamp: "2026-12-18T18:01:00Z" }, "csv"),
  ];
  const d = analytics(rows, [], "2026-12-18", "2026-12-18");
  assert.equal(d.totals.orders, 1);
  assert.equal(d.totals.previousOrders, 1);
  assert.equal(d.hours[0].count, 1);
  assert.equal(
    d.hours.reduce((s, h) => s + h.count, 0),
    d.totals.orders,
  );
  assert.equal(
    d.heatmap.reduce((s, h) => s + h.count, 0),
    d.totals.orders,
  );
  assert.equal(d.totals.revenue, 0);
  assert.equal(d.totals.unpricedOrders, 1);
});
test("empty periods are finite and all-time packages with no sales remain visible", () => {
  const d = analytics(
    [normalizeOrder(sample, "csv")],
    [],
    "2026-10-01",
    "2026-10-18",
  );
  assert.equal(d.totals.orders, 0);
  assert.equal(d.totals.repeatRate, 0);
  assert.equal(d.packages[0].count, 0);
  assert.equal(d.packages[0].previous, 0);
});

test("header day totals use Dhaka dates across midnight and keep the latest stored response", () => {
  const dates = [
    "2026-12-17T17:59:59Z",
    "2026-12-17T18:00:00Z",
    "2026-12-18T17:59:59Z",
    "2026-12-18T18:00:00Z",
  ];
  const rows = dates.map((date) => ({ date: new Date(date) }));
  const live = liveSalesSummary(rows, new Date("2026-12-18T18:00:00Z"));
  assert.equal(live.today, "2026-12-19");
  assert.equal(live.yesterday, "2026-12-18");
  assert.equal(live.todayOrders, 1);
  assert.equal(live.yesterdayOrders, 2);
  assert.equal(live.latestResponse.toISOString(), "2026-12-18T18:00:00.000Z");
  const empty = liveSalesSummary([], new Date("2026-12-18T18:00:00Z"));
  assert.equal(empty.todayOrders, 0);
  assert.equal(empty.yesterdayOrders, 0);
  assert.equal(empty.latestResponse, null);
});
