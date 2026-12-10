import { expect, test, type Page } from "@playwright/test";

/**
 * The four top-level pages (the top bar and tab bar already name them) draw no heading row: each
 * keeps one screen-reader `<h1>`, and their first box starts the same distance down the page.
 */

const PAGES = [
  { path: "/en/holdings", title: "Holdings" },
  { path: "/en/transactions", title: "Activity" },
  { path: "/en/reports", title: "Reports" },
  { path: "/en/insights", title: "Insights" },
];

/** The top of the first thing drawn in `<main>`: a box or pill with a fill or an outline. */
function firstBoxTop(page: Page) {
  return page.evaluate(() => {
    const drawn = [...document.querySelectorAll<HTMLElement>("main *")].filter((el) => {
      const { width, height } = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return (
        width > 1 &&
        height > 1 &&
        style.visibility !== "hidden" &&
        (style.backgroundColor !== "rgba(0, 0, 0, 0)" || style.boxShadow !== "none")
      );
    });
    return Math.round(Math.min(...drawn.map((el) => el.getBoundingClientRect().top)));
  });
}

for (const width of [390, 768, 1440]) {
  test(`${width}px: no heading row, content starts at the same height`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const tops: Record<string, number> = {};
    for (const { path, title } of PAGES) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
      await expect(page.getByRole("heading", { level: 1, name: title })).toHaveClass("sr-only");
      await page.waitForLoadState("networkidle");
      tops[title] = await firstBoxTop(page);
    }
    expect(new Set(Object.values(tops)).size, JSON.stringify(tops)).toBe(1);
  });
}
