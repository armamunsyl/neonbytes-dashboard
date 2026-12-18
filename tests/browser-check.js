import { chromium, expect } from "@playwright/test";
const browser = await chromium.launch();
const page = await browser.newPage({
  viewport: { width: 1440, height: 1100 },
  deviceScaleFactor: 1,
});
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
const base = "http://127.0.0.1:5173";
const go = (label) =>
  page.locator(".sidebar nav button").filter({ hasText: label }).click();
try {
  await page.goto(base);
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
  await expect(page.locator(".kpi-value").first()).toContainText("883");
  const status = await (await page.request.get(base + "/api/status")).json();
  expect(status.orders).toBe(9258);
  const r = await (
    await page.request.get(base + "/api/orders?from=2026-12-01&to=2026-12-18")
  ).json();
  const existing = r.rows[0];
  await page.waitForTimeout(700);
  await page.screenshot({ path: "data/desktop.png", fullPage: true });
  await page.getByRole("button", { name: "New order", exact: true }).click();
  await page.getByLabel("Phone number").fill(existing.phone);
  await page.getByRole("button", { name: "Find customer" }).click();
  await expect(
    page.getByText(
      "Existing customer found. Contact details have been filled in.",
    ),
  ).toBeVisible();
  await expect(page.getByLabel("Customer name")).toHaveValue(existing.name);
  await expect(page.getByLabel("Email address")).toHaveValue(existing.email);
  await expect(page.getByLabel("Customer name")).toHaveAttribute(
    "readonly",
    "",
  );
  await page.getByLabel("Choose a package").selectOption("Claude AI Pro");
  await page.keyboard.press("Escape");
  await expect(page.locator(".order-modal")).toHaveCount(0);
  await page.getByLabel("Filter by package").selectOption("Claude AI Pro");
  await expect(page.locator(".kpi-value").first()).toContainText("15");
  await page.getByLabel("Filter by package").selectOption("");
  await expect(page.locator(".kpi-value").first()).toContainText("883");
  await go("Sales & orders");
  await expect(page.locator("tbody tr")).toHaveCount(12);
  await page.getByLabel("Search records").fill(existing.email);
  await expect(page.locator("tbody")).toContainText(existing.name);
  await page.getByLabel("Search records").fill("no-customer-has-this-123");
  await expect(page.getByText("No orders found.")).toBeVisible();
  await go("Customers");
  await page.getByLabel("Search records").fill(existing.phone);
  await expect(page.locator(".customer-cell")).toHaveCount(1);
  await page.locator(".customer-cell").click();
  await expect(page.locator("#customer-title")).toHaveText(existing.name);
  await expect(
    page.getByRole("heading", { name: /Purchase history/ }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await go("Dashboard");
  await expect(
    page.getByRole("heading", { name: "Hourly Sales Distribution" }),
  ).toBeVisible();
  await expect(page.locator(".chart")).toHaveCount(4);
  await page.waitForTimeout(600);
  await page.screenshot({ path: "data/analytics.png", fullPage: true });
  await go("Packages & pricing");
  await expect(page.getByRole("button", { name: "Save prices" })).toBeVisible();
  await expect(page.getByLabel("Claude AI Pro regular price")).toBeVisible();
  await page.getByRole("button", { name: "Save prices" }).click();
  await expect(page.getByRole("status")).toContainText("saved successfully");
  await go("Integrations");
  await expect(
    page.getByRole("heading", { name: "Google Forms", exact: true }),
  ).toBeVisible();
  const script = await page.request.get(base + "/google-apps-script.gs");
  expect(script.ok()).toBeTruthy();
  expect(await script.text()).toContain("setupNeonBytesTriggers");
  await go("Dashboard");
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export report" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe("neonbytes-sales.csv");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
  await page.screenshot({ path: "data/mobile.png", fullPage: true });
  for (const label of [
    "Dashboard",
    "Calander comparisn",
    "Sales & orders",
    "Customers",
    "Packages & pricing",
    "Integrations",
  ]) {
    await page.getByRole("button", { name: "Open navigation" }).click();
    await go(label);
    await page.waitForTimeout(200);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
      label + " must fit mobile viewport",
    ).toBe(390);
  }
  expect(errors).toEqual([]);
  console.log(
    JSON.stringify({
      result: "PASS",
      checks: [
        "MongoDB persistence: 9,258 orders after restart",
        "overview totals",
        "returning customer auto-fill",
        "package filters",
        "sales search and empty state",
        "customer history",
        "analytics charts",
        "save prices",
        "integration script",
        "CSV download",
        "all pages fit mobile viewport",
        "no browser errors",
      ],
    }),
  );
} finally {
  await browser.close();
}
