import { expect, test } from "@playwright/test";

/**
 * The phone back link's stand-in swap must not strand a click (#1651). With the shell's scroller
 * forced to the offset where the page's own link meets the top bar (61px on this page), the link
 * is reported away and its stand-in shows. A click aimed at the page's link used to wait on
 * "element is inert" until the test timed out (9 of 11 runs hung); it now scrolls the link back
 * out from under the bar and completes. Deliberately no guard on the stand-in being absent.
 */
test("a click on the phone back link completes while it sits under the top bar", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (let i = 0; i < 6; i++) {
    await page.goto("/en/settings/preferences");
    await expect(page.getByRole("heading", { level: 1, name: "Preferences" })).toBeVisible();
    await page.evaluate(() => {
      document.querySelector<HTMLElement>("[data-shell=scroll]")!.scrollTop = 61;
    });
    await page.getByRole("link", { name: "Back to Settings" }).click({ timeout: 8_000 });
    await expect(page).toHaveURL(/\/en\/settings$/);
  }
});
