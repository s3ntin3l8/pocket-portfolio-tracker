import { expect, test, type Page } from "@playwright/test";

/** Open the open plan's schedule from its card. Retried until hydration has attached the link's
 *  click handler: a click before that is swallowed on a slow dev server (CI). */
async function openSchedule(page: Page) {
  const detail = page.locator("[data-report-detail=plan]");
  await expect(async () => {
    await page
      .getByRole("region", { name: "Purchase plans" })
      .getByRole("link", { name: "Schedule" })
      .click();
    await expect(detail).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  return detail;
}

/**
 * The Gold report against the demo's gold depot: the strip leads with the buyback value, the
 * holdings table carries a total row, the side column explains the valuation, and on a phone
 * the page is a report sub-page (back to Reports). The demo has two purchase plans (one open with
 * a skipped installment, one paid off early): a plan opens from its card and Back closes it, and
 * an installment skipped from the schedule is restored from the toast, leaving the demo as found.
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

test("open a plan from its card, Back closes it", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/en/reports/gold");
  const plans = page.getByRole("region", { name: "Purchase plans" });
  await expect(plans.getByTestId("gold-paid-off-row")).toHaveCount(1);
  const detail = await openSchedule(page);
  await expect(page).toHaveURL(/[?&]plan=/);
  await expect(detail.getByTestId("gold-schedule-row").first()).toBeVisible();
  await page.goBack();
  await expect(detail).toBeHidden();
  await expect(page).not.toHaveURL(/plan=/);
});

test("skip an installment, then undo it from the toast", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/en/reports/gold");
  const detail = await openSchedule(page);
  // The plan's last installment: far enough ahead that skipping it changes nothing else.
  const last = detail.getByTestId("gold-schedule-row").last();
  await expect(last.getByText("Upcoming")).toBeVisible();
  await last.getByRole("button", { name: /^Actions for installment #/ }).click();
  await page.getByRole("menuitem", { name: "Skip installment" }).click();
  const toast = page.locator("[data-slot=save-toast]");
  await expect(toast).toContainText("Installment skipped");
  await expect(last.getByText("Skipped")).toBeVisible();
  await toast.getByRole("button", { name: "Undo" }).click();
  await expect(last.getByText("Upcoming")).toBeVisible();
});
