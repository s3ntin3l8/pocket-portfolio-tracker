import { expect, test } from "@playwright/test";

/**
 * Reports › Realized P&L (`/trades`) in a real browser: the report skeleton (strip, per-year
 * lead box, side column, ledger last) and a trade's details in the shared overlay (`?trade=`),
 * which Back closes; a `?year=` deep link (the Overview's year sheet) filters the ledger.
 */

test("desktop: strip, lead box and ledger; a trade opens in the overlay and Back closes it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/en/trades");
  await expect(page.getByRole("region", { name: "Realized P&L at a glance" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Realized and income per year" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Cost basis method" })).toBeVisible();

  const detail = page.getByRole("link", { name: "Show trade detail" }).filter({ visible: true });
  await detail.first().click();
  await expect(page).toHaveURL(/[?&]trade=/);
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("link", { name: "View transactions" })).toHaveAttribute(
    "href",
    /\/transactions\?q=/,
  );
  await page.goBack();
  await expect(dialog).toBeHidden();
  await expect(page).not.toHaveURL(/trade=/);
});

test("phones: the strip comes first and a trade opens full screen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/en/trades");
  await expect(page.getByRole("link", { name: "Back to Reports" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Realized P&L at a glance" })).toBeVisible();
  await page
    .getByRole("link", { name: "Show trade detail" })
    .filter({ visible: true })
    .first()
    .click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  const box = await dialog.boundingBox();
  expect(box?.width).toBeGreaterThanOrEqual(389);
  await page.getByRole("button", { name: "Close details" }).click();
  await expect(dialog).toBeHidden();
  await expect(page).not.toHaveURL(/trade=/);
});

test("a ?year= deep link keeps the year in the URL and the filter", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/en/trades?year=2025");
  await expect(page.getByRole("button", { name: "Year" })).toContainText("2025");
});
