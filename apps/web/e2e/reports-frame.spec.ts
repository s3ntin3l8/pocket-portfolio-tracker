import { expect, test } from "@playwright/test";

/**
 * The report frame in a real browser: the Reports pill row from 760px (route links, the current
 * page marked), the phone back link with its eyebrow, and the details overlay's history (a
 * linkable detail that Back closes and × leaves clean). jsdom has no layout or real history.
 */

test("desktop: the pill row links the reports and marks the current one", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/en/income");
  const pills = page.getByRole("navigation", { name: "Reports" });
  await expect(pills.getByRole("link", { name: "Income" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("link", { name: "Back to Reports" })).toBeHidden();
  await pills.getByRole("link", { name: "Realized P&L" }).click();
  await expect(page).toHaveURL(/\/en\/trades/);
  await expect(pills.getByRole("link", { name: "Realized P&L" })).toHaveAttribute(
    "aria-current",
    "page",
  );
});

test("phones: no pill row, a back link to the hub and the eyebrow", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/en/savings");
  await expect(page.getByRole("navigation", { name: "Reports" })).toBeHidden();
  await expect(page.locator("#main p", { hasText: /^Reports$/ })).toBeVisible();
  await page.getByRole("link", { name: "Back to Reports" }).click();
  await expect(page).toHaveURL(/\/en\/reports(\?|$)/);
});

test("details overlay: Back closes it, × leaves a clean URL", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/en/trades");
  await expect(page.getByRole("region", { name: "Realized P&L at a glance" })).toBeVisible();
  const open = page.getByRole("link", { name: "Show trade detail" }).filter({ visible: true });
  // A click before hydration is a no-op, so retry the click until the overlay's URL shows.
  await expect(async () => {
    await open.first().click();
    await expect(page).toHaveURL(/[?&]trade=/, { timeout: 2_000 });
  }).toPass({ timeout: 20_000 });
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(page).not.toHaveURL(/trade=/);
  await expect(page).toHaveURL(/\/en\/trades/);

  await open.first().click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("button", { name: "Close details" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(page).not.toHaveURL(/trade=/);
  await page.reload();
  await expect(page.getByRole("dialog")).toBeHidden();
});

test("details overlay: a deep link opens it and Escape closes it in place", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/en/trades");
  await expect(page.getByRole("region", { name: "Realized P&L at a glance" })).toBeVisible();
  const open = page.getByRole("link", { name: "Show trade detail" }).filter({ visible: true });
  await expect(async () => {
    await open.first().click();
    await expect(page).toHaveURL(/[?&]trade=/, { timeout: 2_000 });
  }).toPass({ timeout: 20_000 });
  const deepLink = page.url();
  await page.goto("/en/trades");
  await page.goto(deepLink);
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(page).not.toHaveURL(/trade=/);
  await expect(page).toHaveURL(/\/en\/trades/);
});
