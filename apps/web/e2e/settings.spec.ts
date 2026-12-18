import { expect, test } from "@playwright/test";

/**
 * Settings in a real browser: one page with jump pills from 760px (a sub-route lands on its
 * section), a menu with sub-pages on phones, and the one save rule (a switch saves at once and the
 * toast offers Undo). jsdom cannot scroll or lay out, so the landing and the widths are checked
 * here.
 */

test("a sub-route lands on its section and marks its pill on desktop", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/en/settings/assistant");
  const pills = page.getByRole("navigation", { name: "Jump to a section" });
  await expect(pills.getByRole("link", { name: "Assistant and access" })).toHaveAttribute(
    "aria-current",
    "location",
  );
  // Every section is on the one page.
  for (const id of ["investing", "preferences", "assistant", "maintenance"]) {
    await expect(page.locator(`#${id}`)).toBeVisible();
  }
  await expect(page.getByRole("heading", { name: "About Assistant and access" })).toBeVisible();
});

test("phones open a sub-page from the menu and come back", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/en/settings");
  await expect(page.locator("#investing")).toBeHidden();
  await page.getByRole("link", { name: /^Preferences/ }).click();
  await expect(page).toHaveURL(/\/en\/settings\/preferences$/);
  await expect(page.getByRole("heading", { level: 1, name: "Preferences" })).toBeVisible();
  await expect(page.locator("#preferences")).toBeVisible();
  await expect(page.locator("#investing")).toBeHidden();
  // The Sign-in box ends the Preferences sub-page.
  await expect(page.getByLabel("Login name")).toBeVisible();
  // The route's cross-fade (a view transition, ~300 ms) is still running here: the assertions
  // above pass while the page fades in. A click inside it is not a hit on the link, so Playwright
  // retries with other scroll alignments, and the last one scrolls the link under the top bar,
  // where it turns inert and the click waits on it until the test times out (#1650).
  await page.waitForFunction(() => !document.activeViewTransition);
  await page.getByRole("link", { name: "Back to Settings" }).click();
  await expect(page).toHaveURL(/\/en\/settings$/);
});

test("old routes redirect to their new sections", async ({ page }) => {
  await page.goto("/en/settings/account");
  await expect(page).toHaveURL(/\/en\/settings\/preferences$/);
  await page.goto("/en/settings/connections");
  await expect(page).toHaveURL(/\/en\/settings\/assistant$/);
});

test("a switch saves at once and the toast undoes it", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/en/settings/preferences");
  const shortcuts = page.getByRole("switch", { name: "Keyboard shortcuts" });
  await expect(shortcuts).toBeChecked();
  await shortcuts.click();
  await expect(shortcuts).not.toBeChecked();
  const toast = page.locator("[data-slot=save-toast]");
  await expect(toast).toContainText("Saved");
  await toast.getByRole("button", { name: "Undo" }).click();
  await expect(shortcuts).toBeChecked();
});
