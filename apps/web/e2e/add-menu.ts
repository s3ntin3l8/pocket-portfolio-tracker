import { expect, type Locator, type Page } from "@playwright/test";

/**
 * The Add menu's trigger is a toggle, so "click, then wait for the menu" cannot simply be retried:
 * on a slow dev server (CI) the first click opens the menu after the wait gave up, the retry's
 * click closes it again, and the wait then passes on the menu that is still playing its exit.
 * The next step clicked into a menu that was going away and never came back.
 *
 * Both helpers click the trigger only while no menu is showing, and count only an open menu:
 * the popover and the phone sheet carry `data-state="open"`, and `closed` during the exit.
 */
const OPEN_MENU = '[data-state="open"] [role="menu"]';

/** Open the Add menu from `add` and return it. */
export async function openAddMenu(page: Page, add: Locator): Promise<Locator> {
  const menu = page.locator(OPEN_MENU);
  await expect(async () => {
    if (!(await menu.isVisible())) await add.click({ timeout: 2_000 });
    await expect(menu).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  return menu;
}

/**
 * Open the Add menu from `add` and choose the row named `name`. The row's click is retried with
 * the opening, so a menu that closed in between is opened again instead of timing the test out.
 */
export async function chooseFromAddMenu(page: Page, add: Locator, name: RegExp): Promise<void> {
  const row = page.locator(OPEN_MENU).getByRole("menuitem", { name });
  await expect(async () => {
    if (!(await row.isVisible())) await add.click({ timeout: 2_000 });
    await row.click({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
}
