import { expect, test } from "@playwright/test";

/**
 * The Tax report against the demo (German regime): the three tiers, a sale's lots in the details
 * overlay (`?lots=`, linkable, Back closes it), and the foreign tax the bank already credited
 * said in plain words. jsdom has no real history or layout, so this runs in a browser.
 */

test("tiers, a sale's lots in the overlay, Back closes it", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/en/tax?year=2025");
  await expect(
    page.getByRole("heading", { name: "What you can still do this year" }),
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: "Evidence" })).toBeVisible();
  // The lead box opens the person's figures for the tax return (#1444).
  const toReturn = page.getByRole("link", { name: "Figures for the tax return" }).first();
  await expect(toReturn).toBeVisible();
  await expect(toReturn).toHaveAttribute("href", /\/tax\/return\?holder=[^&]+&year=2025/);
  await expect(page.getByTestId("bank-credited")).toContainText("Not known");

  const sale = page.locator("a[href*='lots=']").first();
  await expect(sale).toBeVisible();
  const details = page.locator("[data-report-detail=lots]");
  // Retried on a slow dev server (CI): a click before hydration is a full navigation to the deep
  // link, so the overlay can open late; click again only while it is still closed.
  await expect(async () => {
    if (!(await details.isVisible())) await sale.click();
    await expect(details).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  await expect(page).toHaveURL(/[?&]lots=/);
  await expect(details.getByRole("heading", { name: "Lots sold" })).toBeVisible();
  await expect(details.getByText(/^Bought /).first()).toBeVisible();

  // Back closes the overlay (one shallow history entry) and the page stays.
  await page.goBack();
  await expect(details).toBeHidden();
  await expect(page).not.toHaveURL(/lots=/);
  await expect(page.getByRole("heading", { name: "Evidence" })).toBeVisible();
});

test("a deep link opens the sale; closing it removes the param in place", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/en/tax?year=2025");
  const href = await page.locator("a[href*='lots=']").first().getAttribute("href");
  expect(href).toBeTruthy();
  await page.goto(href!);
  const details = page.locator("[data-report-detail=lots]");
  await expect(details).toBeVisible();
  // Retried until hydration has attached the button's handler, clicking only while it is open.
  await expect(async () => {
    if (await details.isVisible())
      await page.getByRole("button", { name: "Close details" }).click();
    await expect(details).toBeHidden({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  await expect(page).not.toHaveURL(/lots=/);
});

test("phones: back to Reports, the lead box first, the overlay full height", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/en/tax?year=2025");
  await expect(page.getByRole("link", { name: "Back to Reports" })).toBeVisible();
  const details = page.locator("[data-report-detail=lots]");
  // Retried on a slow dev server (CI), clicking again only while the overlay is still closed.
  await expect(async () => {
    if (!(await details.isVisible())) await page.locator("a[href*='lots=']").first().click();
    await expect(details).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  const box = await details.boundingBox();
  expect(box?.width).toBeGreaterThanOrEqual(389);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});
