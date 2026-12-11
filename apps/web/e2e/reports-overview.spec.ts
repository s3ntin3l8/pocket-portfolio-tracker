import { expect, test } from "@playwright/test";

/**
 * The Reports overview against the demo data: a box per report, the year ledger "Money by year",
 * a year row opening the year sheet (`?year=`, Back closes it), a sheet line linking into its
 * report for that year, and on phones the overview as the Reports menu (a box is one link) with
 * no sideways scroll.
 */

test("open a year, close it with Back, follow a line into Costs", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/en/reports");
  // The top bar names the page; its <h1> is for screen readers only.
  await expect(page.getByRole("heading", { name: "Reports", level: 1 })).toHaveClass("sr-only");
  const nav = page.getByRole("navigation", { name: "Reports" });
  // Export sits at the right end of the pill row, as a 44px icon button.
  const exportButton = page.getByRole("button", { name: "Export CSV" });
  await expect(exportButton).toHaveCount(1);
  const navBox = (await nav.boundingBox())!;
  const exportBox = (await exportButton.boundingBox())!;
  expect([exportBox.width, exportBox.height]).toEqual([44, 44]);
  expect(exportBox.x).toBeGreaterThanOrEqual(navBox.x + navBox.width);
  expect(
    Math.abs(exportBox.y + exportBox.height / 2 - (navBox.y + navBox.height / 2)),
  ).toBeLessThanOrEqual(1);
  await expect(nav.getByRole("link", { name: "Overview" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("link", { name: "Open Costs" })).toBeVisible();

  const ledger = page.locator("[data-slot=year-ledger]");
  const first = ledger.locator("[data-year-row]").nth(1);
  await expect(first).toBeVisible();
  const year = await first.getAttribute("data-year-row");
  await first.click();
  await expect(page).toHaveURL(new RegExp(`[?&]year=${year}`));
  const sheet = page.locator("[data-report-detail=year]");
  await expect(sheet).toBeVisible();
  await expect(sheet.locator(`[data-year-sheet='${year}']`)).toBeVisible();
  await page.goBack();
  await expect(sheet).toBeHidden();
  await expect(page).not.toHaveURL(/year=/);

  await first.click();
  await sheet.locator("[data-sheet-line=costs]").click();
  await expect(page).toHaveURL(new RegExp(`/en/reports/costs\\?(.*&)?year=${year}`));
  await expect(page.getByRole("heading", { name: "Costs", level: 1 })).toBeVisible();
});

test("phones: the overview is the menu, a box is one link", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/en/reports");
  await expect(page.getByRole("navigation", { name: "Reports" })).toBeHidden();
  await expect(page.getByRole("link", { name: "Back to Reports" })).toHaveCount(0);
  await expect(page.locator("[data-slot=year-ledger]")).toBeVisible();
  // No pill row to hold Export: it follows the report tiles, before the ledger, 44px tall.
  const exportButton = page.getByRole("button", { name: "Export CSV" });
  await expect(exportButton).toHaveCount(1);
  const exportBox = (await exportButton.boundingBox())!;
  const tiles = (await page.locator("[data-slot=hub-grid]").boundingBox())!;
  const ledgerBox = (await page.locator("[data-slot=year-ledger]").boundingBox())!;
  expect(exportBox.y).toBeGreaterThan(tiles.y + tiles.height);
  expect(exportBox.y + exportBox.height).toBeLessThan(ledgerBox.y);
  expect(exportBox.height).toBeGreaterThanOrEqual(44);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  // Tap the box away from its open button: the stretched link takes it to the report.
  const income = page.locator("[data-slot=hub-grid] > section", {
    has: page.getByRole("link", { name: "Open Income" }),
  });
  const box = (await income.boundingBox())!;
  await income.click({ position: { x: 40, y: box.height - 20 } });
  await expect(page).toHaveURL(/\/en\/income/);
});
