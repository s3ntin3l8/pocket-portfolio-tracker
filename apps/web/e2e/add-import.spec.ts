import { expect, test } from "@playwright/test";

/**
 * The "+" overlay's Import body in a real browser: a file becomes a queue row, "Review N drafts"
 * leaves the overlay for the review page without a stray history Back cancelling the navigation,
 * and an empty queue closes on Escape. Runs against the demo dataset served by
 * `playwright.config.ts`.
 */

const TRANSACTIONS = "/en/transactions";

/** A generic CSV the parser reads into one draft. A different day per run, so a re-run is never
 *  answered as "already uploaded". */
function csv() {
  const day = String((Date.now() % 27) + 1).padStart(2, "0");
  return Buffer.from(
    "date,action,assetClass,ticker,name,quantity,unit,price,fees,currency\n" +
      `2026-09-${day},buy,equity,BBCA,Bank Central Asia,${(Date.now() % 999) + 1},shares,9500,0,IDR\n`,
  );
}

test("a file becomes a row and Review hands it to the review page", async ({ page }) => {
  await page.goto(`${TRANSACTIONS}?add=import`);
  const overlay = page.getByRole("dialog", { name: "Import files" });
  await expect(overlay).toBeVisible({ timeout: 20_000 });
  await expect(overlay.getByText("Drop files anywhere here")).toBeVisible();

  await page
    .locator('input[type="file"][accept=".csv,text/csv,image/*,application/pdf"]')
    .setInputFiles({ name: "e2e-orders.csv", mimeType: "text/csv", buffer: csv() });
  const files = overlay.getByRole("list", { name: "Files" });
  await expect(files.getByText("e2e-orders.csv")).toBeVisible();
  await expect(files.getByText("1 transaction found")).toBeVisible({ timeout: 20_000 });
  await expect(overlay).toHaveAccessibleDescription(/1 file · 1 draft found/);

  await overlay.getByRole("button", { name: "Review 1 draft" }).click();
  await expect(page).toHaveURL(/\/en\/transactions\/import\/[0-9a-f-]+\?portfolio=/, {
    timeout: 20_000,
  });
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // Back returns to the page under the overlay, which does not open again.
  await page.goBack();
  await expect(page).toHaveURL(/\/en\/transactions(\?|$)/);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("an empty queue closes on Escape", async ({ page }) => {
  await page.goto(`${TRANSACTIONS}?add=import`);
  const overlay = page.getByRole("dialog", { name: "Import files" });
  await expect(overlay).toBeVisible({ timeout: 20_000 });
  await expect(overlay.getByRole("heading", { name: "Broker sync" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page).not.toHaveURL(/add=/);
});
