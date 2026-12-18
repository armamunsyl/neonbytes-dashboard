import { chromium, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { parse } from "csv-parse/sync";
import assert from "node:assert/strict";

const base = "http://127.0.0.1:5173";
const records = parse(await readFile("data/import.csv", "utf8"), {
  columns: true,
  bom: true,
  skip_empty_lines: true,
});
const expected = new Map();
for (const row of records) {
  const [, month, day, year] = row.Timestamp.match(/^(\d+)\/(\d+)\/(\d+)/);
  if (Number(day) !== 17) continue;
  const key = year + "-" + month.padStart(2, "0");
  let item = expected.get(key);
  if (!item) {
    item = {
      total: 0,
      regular: 0,
      renewal: 0,
      unknown: 0,
      standard: 0,
      personal: 0,
    };
    expected.set(key, item);
  }
  item.total++;
  const type = row["রিনিউ প্রাইস ? নাকি রেগুলার প্রাইসে নিচ্ছেন ?"];
  if (/renew/i.test(type)) item.renewal++;
  else if (/regular/i.test(type)) item.regular++;
  else item.unknown++;
  const name = row["What are you Purchasing ?"].trim();
  if (
    ["ChatGPT Plus Shared (1)", "ChatGPT Plus Shared Standard"].includes(name)
  )
    item.standard++;
  if (name === "ChatGPT Plus Personal") item.personal++;
}
const report = await (
  await fetch(base + "/api/calendar-comparison?date=2026-12-17")
).json();
for (const month of report.months) {
  const source = expected.get(month.month);
  assert.equal(month.total, source.total);
  for (const type of ["regular", "renewal", "unknown"])
    assert.equal(month[type], source[type]);
  assert.equal(
    month.packages.find((p) => p.name === "ChatGPT Plus Shared Standard")
      ?.count || 0,
    source.standard,
  );
  assert.equal(
    month.packages.find((p) => p.name === "ChatGPT Plus Personal")?.count || 0,
    source.personal,
  );
}

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 1050 } });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
const menu = (label) =>
  page.locator(".sidebar nav button").filter({ hasText: label }).click();
const choose = async (month, day) => {
  await page.getByLabel("Calendar month", { exact: true }).fill(month);
  await page
    .locator(".date-calendar-day")
    .filter({
      has: page.locator("strong", { hasText: new RegExp("^" + day + "$") }),
    })
    .click();
  await expect(page.locator(".date-calendar-day.selected strong")).toHaveText(
    String(day),
  );
  await expect(
    page.locator(".same-date-chart-panel .soft-badge"),
  ).not.toContainText("Updating");
};
try {
  await page.goto(base);
  await menu("Calander comparisn");
  await expect(
    page.getByRole("heading", { name: "Calander comparisn", exact: true }),
  ).toBeVisible();
  await choose("2026-12", 17);
  await expect(
    page.locator(".calendar-breakdown-panel .soft-badge"),
  ).toHaveText("327 orders");
  await expect(page.locator(".calendar-breakdown-table tbody>tr")).toHaveCount(
    9,
  );
  const december = page
    .locator(".calendar-breakdown-table tbody>tr")
    .filter({
      has: page.getByRole("button", {
        name: "Package details for Dec 2026",
        exact: true,
      }),
    });
  await expect(december.locator("td").nth(1)).toHaveText("44");
  await page
    .getByRole("button", {
      name: "Toggle package details for Dec 2026",
      exact: true,
    })
    .click();
  await expect(
    page
      .locator(".calendar-package-detail")
      .filter({ hasText: "ChatGPT Plus Shared Standard" }),
  ).toContainText("33 orders");
  await expect(
    page
      .locator(".calendar-package-detail")
      .filter({ hasText: "ChatGPT Plus Personal" }),
  ).toContainText("4 orders");
  await expect(page.locator(".calendar-package-details")).toContainText(
    "Renewal",
  );
  await page
    .getByRole("button", {
      name: "Toggle package details for Dec 2026",
      exact: true,
    })
    .click();
  await page
    .getByLabel("Calendar package filter")
    .selectOption("ChatGPT Plus Shared Standard");
  await expect(
    page.locator(".calendar-breakdown-panel .soft-badge"),
  ).toHaveText("206 orders");
  await page.getByLabel("Calendar package filter").selectOption("");
  await expect(
    page.locator(".calendar-breakdown-panel .soft-badge"),
  ).toHaveText("327 orders");
  await page
    .getByRole("button", { name: "Previous calendar month", exact: true })
    .click();
  await expect(page.getByLabel("Calendar month", { exact: true })).toHaveValue(
    "2026-11",
  );
  await expect(page.locator(".date-calendar-selection")).toContainText(
    "17 December",
  );
  await choose("2026-11", 17);
  await expect(page.locator(".calendar-breakdown-table tbody>tr")).toHaveCount(
    8,
  );
  await expect(
    page.locator(".calendar-breakdown-panel .soft-badge"),
  ).toHaveText("283 orders");
  await choose("2026-10", 31);
  await expect(page.locator(".calendar-breakdown-table")).toContainText(
    "Date does not exist",
  );
  await expect(
    page.locator(".calendar-month-row").filter({ hasText: "Apr 2026" }),
  ).toContainText("No day 31");
  await choose("2026-03", 17);
  await expect(
    page.getByText("No comparison history for this date", { exact: true }),
  ).toBeVisible();
  await page.getByLabel("Calendar month", { exact: true }).fill("");
  await expect(
    page.locator(".calendar-comparison-page .error-banner"),
  ).toContainText("valid calendar month");
  await choose("2026-12", 17);
  await expect(
    page.locator(".calendar-breakdown-panel .soft-badge"),
  ).toHaveText("327 orders");
  const download = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Export report", exact: true })
    .click();
  expect((await download).suggestedFilename()).toBe(
    "neonbytes-day-17-comparison.csv",
  );
  await page
    .getByRole("button", { name: "Refresh workspace", exact: true })
    .click();
  await expect(page.locator(".date-calendar-day.selected strong")).toHaveText(
    "17",
  );
  await expect(
    page.locator(".calendar-breakdown-panel .soft-badge"),
  ).toHaveText("327 orders");
  for (const width of [1440, 1280, 1024, 900, 768, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(100);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
      "viewport " + width,
    ).toBe(width);
  }
  await page.setViewportSize({ width: 1440, height: 1050 });
  await page.waitForTimeout(400);
  await page.screenshot({
    path: "data/calendar-comparison-desktop.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(200);
  await page.screenshot({
    path: "data/calendar-comparison-mobile.png",
    fullPage: true,
  });
  await page.getByRole("button", { name: "Open navigation" }).click();
  await menu("Dashboard");
  await expect(page.locator(".kpi-value").first()).toContainText("883");
  expect(errors).toEqual([]);
  console.log(
    JSON.stringify({
      result: "PASS",
      sourceCsvVerified: true,
      sameDateMonths: 9,
      packageAndRenewalBreakdown: true,
      monthNavigation: true,
      invalidDateHandling: true,
      packageFilter: true,
      details: true,
      csvExport: true,
      refreshPreservesDate: true,
      mobile: true,
      errors,
    }),
  );
} finally {
  await browser.close();
}
