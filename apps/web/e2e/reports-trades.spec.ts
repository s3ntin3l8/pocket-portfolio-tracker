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

test("the year filter lives in ?year=: a deep link, a pick, and the cost-method switch keep it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/en/trades?year=2025");
  const year = page.getByRole("button", { name: "Year" });
  await expect(year).toContainText("2025");

  // Back to all years, then pick one from the menu: the ledger follows the URL.
  await year.click();
  await page.getByRole("menuitem", { name: "All years" }).click();
  await expect(page).not.toHaveURL(/year=/);
  await expect(year).toContainText("All years");
  const allRows = await page.locator("tbody tr").count();
  await year.click();
  const first = page
    .getByRole("menuitem")
    .filter({ hasText: /^\d{4}$/ })
    .first();
  const picked = (await first.textContent())!.trim();
  await first.click();
  await expect(page).toHaveURL(new RegExp(`year=${picked}`));
  await expect(year).toContainText(picked);
  await expect.poll(() => page.locator("tbody tr").count()).toBeLessThan(allRows);

  // Switching the cost method keeps the picked year.
  await page.getByRole("radio", { name: "FIFO" }).click();
  await expect(page).toHaveURL(/method=fifo/);
  await expect(page).toHaveURL(new RegExp(`year=${picked}`));
});
