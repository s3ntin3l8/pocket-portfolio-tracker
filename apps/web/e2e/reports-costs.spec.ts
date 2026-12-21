import { expect, test } from "@playwright/test";

/**
 * The Costs report against the demo data: its pill, the per-year chart, a ledger row opening the
 * transaction overlay (Back closes it) and its link to the transaction, the year picker writing
 * `?year=`, and a phone width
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
  const id = new URL(page.url()).searchParams.get("tx");
  await expect(detail.getByRole("link", { name: "Open in Activity" })).toHaveAttribute(
    "href",
    `/en/transactions?tx=${id}`,
  );
  await page.goBack();
  await expect(detail).toBeHidden();
  await expect(page).not.toHaveURL(/tx=/);

  const year = page.getByRole("button", { name: /^Year: / });
  await expect(year).toHaveText("All years");
  await year.click();
  // The first option is this year, the default: it drops the param.
  await page.getByRole("menuitemradio").first().click();
  await expect(page).not.toHaveURL(/year=all/);

  // The overlay's link opens Activity with the transaction's detail sheet open,
  // reloading keeps it open, and closing leaves a clean URL.
  await page.goto(`/en/reports/costs?year=all&tx=${id}`);
  await page
    .locator("[data-report-detail=tx]")
    .getByRole("link", { name: "Open in Activity" })
    .click();
  await expect(page).toHaveURL(new RegExp(`/en/transactions\\?tx=${id}$`));
  await expect(page.getByRole("dialog")).toBeVisible();

  await page.reload();
  await expect(page.getByRole("dialog")).toBeVisible();

  await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(page).not.toHaveURL(/tx=/);

  // Back from a deep link leaves Activity as usual.
  await page.goto(`/en/reports/costs?year=all&tx=${id}`);
  await page
    .locator("[data-report-detail=tx]")
    .getByRole("link", { name: "Open in Activity" })
    .click();
  await expect(page).toHaveURL(new RegExp(`/en/transactions\\?tx=${id}$`));
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`/en/reports/costs\\?year=all&tx=${id}$`));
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
