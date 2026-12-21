import { expect, test } from "@playwright/test";

/**
 * The figures for the tax return (`/tax/return`) against the demo (German regime): reached from
 * Tax, the lines of Anlage KAP with "How this is built" in the details overlay (Back closes it),
 * finished years only, the print layout (`?print=1`) and the phone back link to Tax.
 */

const lastYear = new Date().getUTCFullYear() - 1;

test("from Tax to the figures, a line's parts in the overlay, Back closes it", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/en/tax?year=${lastYear}`);
  await page.getByRole("link", { name: "Figures for the tax return" }).first().click();
  await expect(page).toHaveURL(new RegExp(`/tax/return\\?holder=[^&]+&year=${lastYear}`));
  await expect(page.getByRole("heading", { name: "Figures for your tax return" })).toBeVisible();
  // Tax stays the marked report.
  await expect(
    page.getByRole("navigation", { name: "Reports" }).getByRole("link", { name: "Tax" }),
  ).toHaveAttribute("aria-current", "page");

  const pane = page.locator("[data-holder-pane]:visible");
  await expect(pane.locator("[data-kap-line]")).toHaveCount(9);
  await expect(pane.getByTestId("kap-bank-credited")).toContainText("Not known");
  await expect(pane.getByRole("heading", { name: "Owed or due back" })).toBeVisible();

  await pane.getByRole("link", { name: "How this is built: Capital income" }).click();
  await expect(page).toHaveURL(/[?&]how=/);
  const details = page.locator("[data-report-detail=how]");
  await expect(details).toBeVisible();
  await expect(details.getByText("On the form")).toBeVisible();
  await page.goBack();
  await expect(details).toBeHidden();
  await expect(page).not.toHaveURL(/how=/);
});

test("the year select offers finished years only", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/en/tax/return");
  const picker = page.getByRole("button", { name: `Tax year: ${lastYear}` });
  // Wait for the page to replace its loading skeleton before reading the menu.
  await expect(picker).toBeVisible();
  await picker.click();
  const items = page.getByRole("menuitemradio");
  await expect(items.first()).toHaveText(String(lastYear));
  const options = await items.allTextContents();
  expect(options[0]).toBe(String(lastYear));
  expect(options.map(Number).every((y) => y <= lastYear)).toBe(true);
});

test("print layout: the sheets without the shell, and back to the figures", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/en/tax/return");
  await page.getByRole("link", { name: "Print / save as PDF" }).click();
  await expect(page).toHaveURL(/[?&]print=1/);
  const sheets = page.locator("[data-print-sheet]");
  await expect(sheets.first()).toBeVisible();
  await expect(sheets.first()).toContainText("Line on Anlage KAP");
  await expect(page.locator("header[data-shell=chrome]")).toBeHidden();

  await page.emulateMedia({ media: "print" });
  await expect(sheets.first()).toBeVisible();
  await expect(page.getByRole("link", { name: "Back to the figures" })).toBeHidden();
  await page.emulateMedia({ media: "screen" });

  await page.getByRole("link", { name: "Back to the figures" }).click();
  await expect(page).not.toHaveURL(/print=/);
  await expect(page.locator("[data-kap-line]").first()).toBeVisible();
});

test("phones: back to Tax under the eyebrow Reports · Tax", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/en/tax/return");
  // The loading frame hands over to the page's: read the eyebrow once the figures are in.
  await expect(page.locator("[data-kap-line]:visible").first()).toBeVisible();
  await expect(page.getByText("Reports · Tax")).toHaveCount(1);
  await expect(page.getByText("Reports · Tax")).toBeVisible();
  const back = page.getByRole("link", { name: "Back to Tax" });
  await expect(back).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  await back.click();
  await expect(page).toHaveURL(/\/en\/tax(\?|$)/);
});
