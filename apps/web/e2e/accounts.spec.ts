import { expect, test, type Page } from "@playwright/test";

/**
 * Accounts (people and depots) in a real browser, against the demo household: the list with
 * its attention strip, a depot's and a person's page, the old Settings routes redirecting there,
 * the scope switcher's way in, and the create → land → delete round trip with the save toast.
 */

async function gotoAccounts(page: Page, width = 1440, path = "/en/accounts") {
  await page.setViewportSize({ width, height: 900 });
  await page.goto(path);
  await expect(page.getByRole("heading", { level: 1, name: "Accounts" })).toBeVisible({
    timeout: 60_000,
  });
}

test("Accounts lists people with their depots and what needs attention", async ({ page }) => {
  await gotoAccounts(page);
  await expect(page.getByRole("heading", { name: "People and depots" })).toBeVisible();
  await expect(page.getByRole("link", { name: /^Sample Investor/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /^Sample Child/ })).toBeVisible();
  // The demo's Trade Republic login is expired: the strip offers Renew to the connection box.
  const strip = page.getByRole("region", { name: "Needs attention" });
  await expect(strip.getByRole("link", { name: "Renew" })).toHaveAttribute(
    "href",
    /\/accounts\/depot\/[^/]+#connection$/,
  );
  await expect(page.getByRole("link", { name: "Back to Holdings" })).toBeVisible();
  // No horizontal overflow on a phone.
  await page.setViewportSize({ width: 390, height: 900 });
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  );
  expect(overflow).toBe(false);
});

test("the old Settings routes land on Accounts, with the way back to Settings", async ({
  page,
}) => {
  await page.goto("/en/settings/portfolios");
  await expect(page).toHaveURL(/\/en\/accounts\?from=settings$/);
  await expect(page.getByRole("link", { name: "Back to Settings" })).toBeVisible();
  await page.goto("/en/portfolios");
  await expect(page).toHaveURL(/\/en\/accounts$/);
});

test("a depot's page holds its connection, accounting and details", async ({ page }) => {
  await gotoAccounts(page);
  await page.getByRole("link", { name: /^DKB Tagesgeld/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "DKB Tagesgeld" })).toBeVisible();
  await expect(page.getByRole("switch", { name: "Cash is part of this portfolio" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Edit details" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Spread the allowance" })).toBeVisible();
  await page.getByRole("link", { name: "Back to Accounts" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Accounts" })).toBeVisible();
});

test("the scope switcher leads to Accounts", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/en/holdings");
  await page.getByRole("button", { name: /^Portfolio:/ }).click();
  const panel = page.getByRole("dialog", { name: "Show" });
  await expect(panel.getByRole("button", { name: "All portfolios" })).toBeVisible();
  await panel.getByRole("link", { name: "Manage people and depots" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Accounts" })).toBeVisible();
});

test("add a person, land on their page, rename them, then delete them", async ({ page }) => {
  await gotoAccounts(page);
  const dialog = page.getByRole("dialog", { name: "Add person" });
  // Retried until hydration has attached the click handler.
  await expect(async () => {
    await page.getByRole("button", { name: "Add person" }).click();
    await expect(dialog).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  await dialog.getByLabel("Name").fill("E2E Person");
  await dialog.getByRole("button", { name: "Create person" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E Person" })).toBeVisible({
    timeout: 60_000,
  });
  await expect(page.getByText("Person created")).toBeVisible();

  // getByRole skips the copy of the box that is hidden at this width.
  const name = page.getByRole("textbox", { name: "Name" });
  await name.fill("E2E Renamed");
  await name.press("Enter");
  await expect(page.getByText("Saved")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1, name: "E2E Renamed" })).toBeVisible();

  await page.getByRole("button", { name: "Delete E2E Renamed" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Accounts" })).toBeVisible();
  await expect(page.getByText("Person deleted")).toBeVisible();
  await expect(page.getByRole("link", { name: /^E2E Renamed/ })).toHaveCount(0);
});
