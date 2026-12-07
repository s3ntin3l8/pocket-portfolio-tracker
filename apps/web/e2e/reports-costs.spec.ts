import { expect, test } from "@playwright/test";

/**
 * The Costs report against the demo data: its pill, the per-year chart, a ledger row opening the
 * transaction overlay (Back closes it), the year picker writing `?year=`, and a phone width
 * without sideways scroll. "All years" keeps it independent of which year the demo's clock is in.
 */

test("open a cost row, close it with Back, switch the year", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/en/reports/costs?year=all");
  await expect(page.getByRole("heading", { name: "Costs", level: 1 })).toBeVisible();
  const nav = page.getByRole("navigation", { name: "Reports" });
  await expect(nav.getByRole("link", { name: "Costs" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("table", { name: "Costs per year" })).toBeAttached();

  const ledger = page.getByTestId("costs-ledger");
  const first = ledger.locator("[data-cost-row]").first();
  await expect(first).toBeVisible();
  await first.click();
  await expect(page).toHaveURL(/[?&]tx=/);
  const detail = page.locator("[data-report-detail=tx]");
  await expect(detail).toBeVisible();
  await expect(detail.getByText(/^Counted as /)).toBeVisible();
  await expect(detail.getByRole("link", { name: "Open in Activity" })).toHaveAttribute(
    "href",
    /\/transactions\//,
  );
  await page.goBack();
  await expect(detail).toBeHidden();
  await expect(page).not.toHaveURL(/tx=/);

  const year = page.getByRole("combobox", { name: "Year" });
  await expect(year).toHaveValue("all");
  const option = await year.locator("option").first().getAttribute("value");
  await year.selectOption(option!);
  await expect(page).not.toHaveURL(/year=all/);
});

test("phones: back to Reports, no sideways scroll", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/en/reports/costs?year=all");
  await expect(page.getByRole("link", { name: "Back to Reports" })).toBeVisible();
  await expect(page.getByTestId("costs-ledger")).toBeVisible();
  const scroll = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(scroll).toBeLessThanOrEqual(0);
});
