import { expect, test } from "@playwright/test";

/**
 * The Gold report against the demo's gold depot: the strip leads with the buyback value, the
 * holdings table carries a total row, the side column explains the valuation, and on a phone
 * the page is a report sub-page (back to Reports). The demo has no purchase plan, so the plan
 * cards and overlays are covered by the component tests (`test/gold-report.test.tsx`).
 */

test("strip, holdings and how gold is valued", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/en/reports/gold");
  const strip = page.getByRole("region", { name: "Gold at a glance" });
  await expect(strip.getByText("Buyback value")).toBeVisible();
  await expect(strip.getByText("Total gold")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Holdings" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "How gold is valued" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Export CSV" })).toBeVisible();
  // An unknown plan id leaves the overlay closed.
  await page.goto("/en/reports/gold?plan=unknown");
  await expect(page.getByRole("heading", { name: "Holdings" })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("on a phone the page goes back to Reports", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/en/reports/gold");
  await expect(page.getByRole("link", { name: "Back to Reports" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Gold at a glance" })).toBeVisible();
});
