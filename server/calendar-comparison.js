import { localDate, packageName } from "./domain.js";
import { isPackageActive } from "./catalog.js";

export function validCalendarDate(value) {
  return (
    typeof value === "string" &&
    /^20\d{2}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(+new Date(value + "T00:00:00Z")) &&
    new Date(value + "T00:00:00Z").toISOString().slice(0, 10) === value
  );
}
function monthStart(month) {
  return new Date(month + "-01T00:00:00Z");
}
function dateInMonth(month, day) {
  const d = monthStart(month);
  d.setUTCDate(day);
  return d.toISOString().slice(0, 7) === month
    ? d.toISOString().slice(0, 10)
    : null;
}
export function calendarComparison(
  orders,
  selectedDate,
  calendarMonth = selectedDate?.slice(0, 7),
  filter = "",
  now = new Date(),
) {
  if (!validCalendarDate(selectedDate))
    throw new Error("Select a valid date between 2000 and 2099.");
  if (!validCalendarDate(calendarMonth + "-01"))
    throw new Error("Select a valid calendar month.");
  const today = localDate(now),
    dayOfMonth = Number(selectedDate.slice(-2)),
    pkg = packageName(filter);
  const dates = orders.map((o) => localDate(o.date)).sort();
  const coverage = { from: dates[0] || null, to: dates.at(-1) || null };
  const filtered = orders.filter((o) => !pkg || packageName(o.package) === pkg);
  const byDate = new Map();
  for (const order of filtered) {
    const day = localDate(order.date);
    let bucket = byDate.get(day);
    if (!bucket) {
      bucket = {
        total: 0,
        regular: 0,
        renewal: 0,
        unknown: 0,
        packages: new Map(),
      };
      byDate.set(day, bucket);
    }
    bucket.total++;
    const type = ["regular", "renewal"].includes(order.priceType)
      ? order.priceType
      : "unknown";
    bucket[type]++;
    const name = packageName(order.package);
    let item = bucket.packages.get(name);
    if (!item) {
      item = { name, count: 0, regular: 0, renewal: 0, unknown: 0 };
      bucket.packages.set(name, item);
    }
    item.count++;
    item[type]++;
  }
  const statusFor = (day) => {
    if (!day) return "no-date";
    if (day > today) return "future";
    if (!coverage.from || day < coverage.from) return "before-data";
    if (day > coverage.to) return "after-data";
    return day === today ? "in-progress" : "recorded";
  };
  const summarize = (month, day) => {
    const status = statusFor(day),
      available = ["recorded", "in-progress"].includes(status),
      bucket = day ? byDate.get(day) : null;
    return {
      month,
      date: day,
      status,
      total: available ? bucket?.total || 0 : null,
      regular: available ? bucket?.regular || 0 : null,
      renewal: available ? bucket?.renewal || 0 : null,
      unknown: available ? bucket?.unknown || 0 : null,
      packages: available
        ? [...(bucket?.packages.values() || [])].sort(
            (a, b) => b.count - a.count || a.name.localeCompare(b.name),
          )
        : [],
    };
  };
  const months = [];
  // Include the selected month and every earlier month for which source history exists.
  if (coverage.from) {
    const endMonth =
      selectedDate.slice(0, 7) < today.slice(0, 7)
        ? selectedDate.slice(0, 7)
        : today.slice(0, 7);
    for (
      let cursor = monthStart(coverage.from.slice(0, 7));
      cursor <= monthStart(endMonth);
      cursor.setUTCMonth(cursor.getUTCMonth() + 1)
    ) {
      const month = cursor.toISOString().slice(0, 7);
      months.push(summarize(month, dateInMonth(month, dayOfMonth)));
    }
  }
  const calendar = [];
  for (let day = 1; dateInMonth(calendarMonth, day); day++) {
    const date = dateInMonth(calendarMonth, day),
      status = statusFor(date);
    calendar.push({
      date,
      day,
      total: ["recorded", "in-progress"].includes(status)
        ? byDate.get(date)?.total || 0
        : null,
      status,
    });
  }
  const packageTotals = new Map();
  for (const month of months)
    for (const item of month.packages)
      packageTotals.set(
        item.name,
        (packageTotals.get(item.name) || 0) + item.count,
      );
  const packages = [...packageTotals]
    .map(([name, total]) => ({ name, total, active: isPackageActive(name) }))
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
  return {
    selectedDate,
    dayOfMonth,
    calendarMonth,
    today,
    timezone: "Asia/Dhaka",
    coverage,
    calendar,
    months,
    packages,
    summary: {
      comparedMonths: months.filter((m) => m.total !== null).length,
      totalOrders: months.reduce((n, m) => n + (m.total || 0), 0),
    },
  };
}
