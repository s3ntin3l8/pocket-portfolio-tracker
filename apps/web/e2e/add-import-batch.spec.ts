import { expect, test } from "@playwright/test";

/**
 * Two files in the "+" overlay's Import queue, each with its own depot: "Review" opens the batch
 * page, which lists both imports (read by `batchId`) with the depot each landed in. Nothing is
 * written as a transaction until a section's own confirm. Runs against the demo dataset served by
 * `playwright.config.ts`.
 */

const TRANSACTIONS = "/en/transactions";

/** A picker shows "Name · Broker · Holder · Country": the depot is its first part. */
const depotName = (text: string) => text.split(" · ")[0]!.trim();

/** A generic CSV the parser reads into one draft. Unique per file and run, so a re-run is never
 *  answered as "already uploaded". */
function csv(ticker: string) {
  const day = String((Date.now() % 27) + 1).padStart(2, "0");
  return Buffer.from(
    "date,action,assetClass,ticker,name,quantity,unit,price,fees,currency\n" +
      `2026-08-${day},buy,equity,${ticker},${ticker} Corp,${(Date.now() % 999) + 1},shares,9500,0,IDR\n`,
  );
}

test("two files get their own depots and open one batch review page", async ({ page }) => {
  await page.goto(`${TRANSACTIONS}?add=import`);
  const overlay = page.getByRole("dialog", { name: "Import files" });
  await expect(overlay).toBeVisible({ timeout: 20_000 });

  await page
    .locator(
      'input[type="file"][accept=".csv,text/csv,image/png,image/jpeg,image/webp,application/pdf"]',
    )
    .setInputFiles([
      { name: "e2e-batch-a.csv", mimeType: "text/csv", buffer: csv("BBCA") },
      { name: "e2e-batch-b.csv", mimeType: "text/csv", buffer: csv("TLKM") },
    ]);
  const files = overlay.getByRole("list", { name: "Files" });
  await expect(files.getByText("1 transaction found")).toHaveCount(2, { timeout: 20_000 });

  // Different depots: the first row keeps its default, the second takes another one.
  const pickerA = files.getByRole("button", { name: "Import e2e-batch-a.csv into" });
  const pickerB = files.getByRole("button", { name: "Import e2e-batch-b.csv into" });
  const current = (await pickerA.innerText()).trim();
  await pickerB.click();
  const options = page.getByRole("menuitem");
  const other = options.filter({ hasNotText: current }).first();
  const otherName = (await other.innerText()).trim();
  await other.click();
  await expect(pickerB).not.toHaveText(current);

  await overlay.getByRole("button", { name: "Review 2 drafts" }).click();
  await expect(page).toHaveURL(/\/en\/transactions\/import\/batch\/[0-9a-f-]+$/, {
    timeout: 20_000,
  });

  const sections = page.locator("section[data-import-id]");
  await expect(sections).toHaveCount(2);
  const a = sections.filter({ hasText: "e2e-batch-a.csv" });
  const b = sections.filter({ hasText: "e2e-batch-b.csv" });
  await expect(a).toHaveCount(1);
  await expect(b).toHaveCount(1);
  await expect(a.locator("[data-import-depot]")).toContainText(depotName(current));
  await expect(b.locator("[data-import-depot]")).toContainText(depotName(otherName));
});
