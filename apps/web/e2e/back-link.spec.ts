import { expect, test } from "@playwright/test";

/**
 * The phone back link's stand-in swap must not strand a click (#1651). With the shell's scroller
 * forced to the offset where the page's own link meets the top bar (61px on this page), the link
 * is reported away and its stand-in shows. A click aimed at the page's link used to wait on
 * "element is inert" until the test timed out (9 of 11 runs hung); it now scrolls the link back
 * out from under the bar and completes. The test first waits for the stand-in to show, so the
 * click is aimed at the hidden page link; keep that wait.
 */
test("a click on the phone back link completes while it sits under the top bar", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (let i = 0; i < 6; i++) {
    await page.goto("/en/settings/preferences");
    await expect(page.getByRole("heading", { level: 1, name: "Preferences" })).toBeVisible();
    // The route's own scroll reset runs while it fades in and would undo the offset, so set it
    // until the swap has landed: the stand-in shows and the page's own link is hidden. A role
    // query would find only the stand-in from here on, hence the attribute selector below.
    await expect(async () => {
      await page.evaluate(() => {
        document.querySelector<HTMLElement>("[data-shell=scroll]")!.scrollTop = 61;
      });
      await expect(page.locator("header [data-shell-back]")).toBeVisible({ timeout: 1_000 });
    }).toPass({ timeout: 15_000 });
    await page
      .locator('#main a[aria-label="Back to Settings"]:not([data-shell-back])')
      .click({ timeout: 8_000 });
    await expect(page).toHaveURL(/\/en\/settings$/);
  }
});
