import test from "node:test";
import assert from "node:assert/strict";
import {
  calendarComparison,
  validCalendarDate,
} from "../server/calendar-comparison.js";
const order = (
  date,
  pkg = "ChatGPT Plus Shared Standard",
  priceType = "regular",
) => ({ date: new Date(date + "T12:00:00+06:00"), package: pkg, priceType });
const now = new Date("2026-12-18T14:00:00Z");

test("same calendar day is compared across years, preserving package and renewal breakdowns", () => {
  const rows = [
    order("2025-12-17", "ChatGPT Plus Shared (1)", "unknown"),
    order("2026-01-17"),
    order("2026-01-17", "ChatGPT Plus Personal", "renewal"),
    order("2026-02-17", "ChatGPT Plus Shared Standard", "renewal"),
    order("2026-02-18"),
  ];
  const result = calendarComparison(rows, "2026-02-17", "2026-02", "", now);
  assert.deepEqual(
    result.months.map((m) => m.month),
    ["2025-12", "2026-01", "2026-02"],
  );
  assert.deepEqual(
    result.months.map((m) => m.total),
    [1, 2, 1],
  );
  assert.equal(result.summary.totalOrders, 4);
  const jan = result.months[1];
  assert.equal(jan.regular, 1);
  assert.equal(jan.renewal, 1);
  assert.equal(
    jan.packages.find((p) => p.name === "ChatGPT Plus Personal").renewal,
    1,
  );
  assert.equal(result.months[0].unknown, 1);
  assert.equal(
    result.months[0].packages[0].name,
    "ChatGPT Plus Shared Standard",
  );
  assert.equal(result.calendar.find((d) => d.day === 18).total, 1);
  const filtered = calendarComparison(
    rows,
    "2026-02-17",
    "2026-02",
    "ChatGPT Plus Shared (1)",
    now,
  );
  assert.deepEqual(
    filtered.months.map((m) => m.total),
    [1, 1, 1],
  );
  assert.equal(filtered.calendar.find((d) => d.day === 17).total, 1);
});

test("31st never falls back to February 28; zero sales differ from unavailable dates", () => {
  const rows = [
    order("2026-01-31"),
    order("2026-02-28"),
    order("2026-03-31"),
    order("2026-04-01"),
  ];
  const result = calendarComparison(rows, "2026-03-31", "2026-03", "", now);
  assert.deepEqual(
    result.months.map((m) => m.total),
    [1, null, 1],
  );
  assert.equal(result.months[1].date, null);
  assert.equal(result.months[1].status, "no-date");
  assert.equal(result.calendar.find((day) => day.day === 20).total, 0);
  assert.equal(
    result.calendar.find((day) => day.day === 20).status,
    "recorded",
  );
  const boundary = calendarComparison(rows, "2026-04-18", "2026-04", "", now);
  assert.equal(boundary.months[0].status, "before-data");
  assert.equal(boundary.months.at(-1).status, "after-data");
  assert.equal(boundary.months.at(-1).total, null);
});

test("Dhaka day boundaries, leap years, future dates, and empty history are explicit", () => {
  const rows = [
    {
      date: new Date("2024-02-28T18:00:00Z"),
      package: "ChatGPT Plus Personal",
      priceType: "renewal",
    },
    order("2024-03-01"),
  ];
  const result = calendarComparison(rows, "2024-02-29", "2024-02", "", now);
  assert.equal(result.months[0].total, 1);
  assert.equal(result.months[0].renewal, 1);
  assert.equal(result.calendar.length, 29);
  const future = calendarComparison(
    [order("2026-12-18")],
    "2026-12-31",
    "2026-12",
    "",
    now,
  );
  assert.equal(future.months[0].status, "future");
  assert.equal(future.months[0].total, null);
  assert.equal(future.calendar.find((d) => d.day === 18).status, "in-progress");
  const empty = calendarComparison([], "2026-12-17", "2026-12", "", now);
  assert.equal(empty.months.length, 0);
  assert.equal(empty.calendar.length, 31);
  assert.equal(empty.summary.totalOrders, 0);
  assert.equal(empty.coverage.from, null);
});

test("invalid dates and invalid month inputs are rejected", () => {
  assert.equal(validCalendarDate("2026-02-29"), false);
  assert.equal(validCalendarDate("2024-02-29"), true);
  assert.equal(validCalendarDate("2026-13-01"), false);
  assert.equal(validCalendarDate("2026-12-01"), true);
  assert.throws(
    () => calendarComparison([], "2026-02-31", "2026-02"),
    /valid date/,
  );
  assert.throws(
    () => calendarComparison([], "2026-02-17", "2026-13"),
    /calendar month/,
  );
});
