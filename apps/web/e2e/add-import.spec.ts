import { expect, test } from "@playwright/test";

/**
 * The "+" overlay's Import body in a real browser: a file becomes a queue row, "Review N drafts"
 * leaves the overlay for the review page without a stray history Back cancelling the navigation,
 * Confirm there writes the row that Activity then lists, and an empty queue closes on Escape. Runs against the demo dataset served by
 * `playwright.config.ts`.
 */

const TRANSACTIONS = "/en/transactions";
const API = "/api/backend";
const FILE_INPUT = 'input[type="file"][accept=".csv,text/csv,image/*,application/pdf"]';

/** A generic CSV the parser reads into one draft. */
function csvRow(row: string) {
  return Buffer.from(
    `date,action,assetClass,ticker,name,quantity,unit,price,fees,currency\n${row}\n`,
  );
}

/** A different day per run, so a re-run is never answered as "already uploaded". */
function csv() {
  const day = String((Date.now() % 27) + 1).padStart(2, "0");
  return csvRow(
    `2026-09-${day},buy,equity,BBCA,Bank Central Asia,${(Date.now() % 999) + 1},shares,9500,0,IDR`,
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

test("Confirm on the review page writes the row Activity lists", async ({ page }) => {
  // A depot of its own, deleted afterwards, so the shared demo is not changed for later specs.
  const created = await page.request.post(`${API}/portfolios`, {
    data: { name: `Import e2e ${Date.now()}`, baseCurrency: "IDR", cashCounted: false },
  });
  expect(created.status()).toBe(201);
  const { id } = (await created.json()) as { id: string };
  const file = "e2e-confirm.csv";

  try {
    await page.goto(`${TRANSACTIONS}?scope=p:${id}&add=import`);
    const overlay = page.getByRole("dialog", { name: "Import files" });
    await expect(overlay).toBeVisible({ timeout: 20_000 });
    // The demo seed holds no ASII, so nothing there can make this a duplicate.
    await page.locator(FILE_INPUT).setInputFiles({
      name: file,
      mimeType: "text/csv",
      buffer: csvRow("2026-03-17,buy,equity,ASII,Astra International,137,shares,5000,0,IDR"),
    });
    const review = overlay.getByRole("button", { name: "Review 1 draft" });
    await expect(review).toBeVisible({ timeout: 20_000 });

    // The review page asks for duplicate flags after it loads: wait for that answer, so the
    // "no flag" assertions below are not made before a flag could have appeared.
    const duplicateCheck = page.waitForResponse((r) => r.url().includes("duplicate"));
    await review.click();
    await expect(page).toHaveURL(
      new RegExp(`/en/transactions/import/[0-9a-f-]+\\?portfolio=${id}`),
      {
        timeout: 20_000,
      },
    );
    expect((await duplicateCheck).ok()).toBe(true);
    await expect(page.getByText("1 draft will be added.")).toBeVisible();
    await expect(page.getByText(/Already imported|already imported/)).toHaveCount(0);

    await page
      .getByRole("button", { name: "Confirm", exact: true })
      .filter({ visible: true })
      .first()
      .click();
    await expect(page).not.toHaveURL(/\/transactions\/import\//, { timeout: 20_000 });

    await page.goto(`${TRANSACTIONS}?scope=p:${id}`);
    const row = page
      .getByRole("table", { name: "Activity" })
      .getByRole("row")
      .filter({ hasText: "ASII" });
    await expect(row).toHaveCount(1);
    await expect(row).toContainText(/17 Mar|Mar 17/);
    await expect(row.getByRole("cell", { name: "137", exact: true })).toBeVisible();
    await expect(page.getByTestId("waiting-review")).toHaveCount(0);
  } finally {
    const removed = await page.request.delete(`${API}/portfolios/${id}`);
    expect(removed.ok(), await removed.text()).toBe(true);
  }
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
