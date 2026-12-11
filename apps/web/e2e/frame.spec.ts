import { expect, test, type Page } from "@playwright/test";
import { openAddMenu } from "./add-menu";

/**
 * The app frame (#1319) in a real browser: the top bar is one row that never wraps or clips
 * at any width from 760px, in English and Indonesian; below 760px the bottom bar's labels fit
 * at 360px; destinations are a `nav` landmark with the current one marked; sign-out stays
 * reachable in both layouts. jsdom cannot measure any of this, so the overflow tiers in
 * `nav-items.ts` (`barTier`) are checked here.
 */

const TOP_WIDTHS = [760, 800, 859, 860, 979, 980, 1024, 1099, 1100, 1199, 1200, 1280, 1440, 1920];
const PHONE_WIDTHS = [360, 390];
const LOCALES = ["en", "id"] as const;

const NAV_NAME = { en: "Main navigation", id: "Navigasi utama" };
const MORE = { en: "More", id: "Lainnya" };
const SIGN_OUT = { en: "Sign out", id: "Keluar" };

async function gotoHoldings(page: Page, locale: string, width: number) {
  await page.setViewportSize({ width, height: 900 });
  await page.goto(`/${locale}/holdings`);
  await expect(page.locator("header").first()).toBeVisible();
}

/** Problems with the top bar at the current width; empty when it is one clean row. */
async function topBarProblems(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const problems: string[] = [];
    const header = document.querySelector("header")!;
    const row = header.firstElementChild as HTMLElement;
    const rowBox = row.getBoundingClientRect();
    if (Math.round(rowBox.height) !== 62) problems.push(`row height ${rowBox.height}`);
    if (row.scrollWidth > row.clientWidth + 1)
      problems.push(`row overflows: ${row.scrollWidth} > ${row.clientWidth}`);
    const visible = (el: Element) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden";
    };
    for (const el of row.querySelectorAll("a, button, [role=button]")) {
      if (!visible(el)) continue;
      const r = el.getBoundingClientRect();
      const name = (el.getAttribute("aria-label") || el.textContent || el.tagName).trim();
      if (r.left < rowBox.left - 1 || r.right > rowBox.right + 1)
        problems.push(`${name} outside the row`);
      if (r.top < rowBox.top - 1 || r.bottom > rowBox.bottom + 1)
        problems.push(`${name} wraps below the row`);
    }
    // No control squeezes into its neighbour (a squeezed scope picker overlaps its own icon
    // and the last destination before anything overflows the row).
    const boxes = [...row.querySelectorAll("a, button")]
      .filter(visible)
      .map((el) => ({ el, r: el.getBoundingClientRect() }))
      .sort((a, b) => a.r.left - b.r.left);
    for (let i = 1; i < boxes.length; i++) {
      if (boxes[i].r.left < boxes[i - 1].r.right - 1)
        problems.push(
          `${(boxes[i - 1].el.textContent || "").trim()} overlaps ${(boxes[i].el.textContent || boxes[i].el.getAttribute("aria-label") || "").trim()}`,
        );
    }
    for (const b of row.querySelectorAll("button")) {
      if (!visible(b) || b.closest("nav")) continue;
      // A pill's content must fit it apart from the label it truncates on purpose.
      const minContent = [...b.children]
        .filter((c) => !c.classList.contains("truncate") && visible(c))
        .reduce((w, c) => w + c.getBoundingClientRect().width, 0);
      if (minContent > b.getBoundingClientRect().width)
        problems.push(`${b.getAttribute("aria-label")} squeezed`);
    }
    // Destination labels never truncate or wrap (the scope label is the one that may truncate).
    const nav = row.querySelector("nav");
    if (nav) {
      for (const a of nav.querySelectorAll("a")) {
        if (!visible(a)) continue;
        if (a.scrollWidth > a.clientWidth + 1) problems.push(`${a.textContent} clipped`);
        if (a.getBoundingClientRect().height > 45) problems.push(`${a.textContent} wraps`);
      }
    }
    if (document.documentElement.scrollWidth > window.innerWidth)
      problems.push(`page overflows: ${document.documentElement.scrollWidth}`);
    return problems;
  });
}

for (const locale of LOCALES) {
  test(`top bar is one row from 760 to 1920px (${locale})`, async ({ page }) => {
    await gotoHoldings(page, locale, TOP_WIDTHS[0]);
    for (const width of TOP_WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      await expect.poll(() => topBarProblems(page), { message: `${width}px` }).toEqual([]);
      const nav = page.getByRole("navigation", { name: NAV_NAME[locale] });
      await expect(nav).toBeVisible();
      // The current destination is marked, wherever it sits.
      await expect(nav.locator('a[aria-current="page"]')).toHaveCount(1);
      if (width >= 1200) {
        // Every destination is in the bar from 1200px.
        const links = nav.getByRole("link");
        const count = await links.count();
        for (let i = 0; i < count; i++) await expect(links.nth(i)).toBeVisible();
      }
      // No bottom bar from 760px.
      await expect(page.locator("nav.fixed")).toBeHidden();
    }
  });

  test(`bottom bar labels fit at 360 and 390px (${locale})`, async ({ page }) => {
    await gotoHoldings(page, locale, PHONE_WIDTHS[0]);
    for (const width of PHONE_WIDTHS) {
      await page.setViewportSize({ width, height: 800 });
      const bar = page.locator("nav.fixed");
      await expect(bar).toBeVisible();
      const problems = await bar.evaluate((nav) => {
        const out: string[] = [];
        const list = nav.querySelector("ul")!;
        if (list.scrollWidth > list.clientWidth + 1) out.push(`bar overflows ${list.scrollWidth}`);
        for (const cell of nav.querySelectorAll("li > a, li > button")) {
          const r = cell.getBoundingClientRect();
          if (cell.scrollWidth > cell.clientWidth + 1) out.push(`${cell.textContent} clipped`);
          if (r.left < 0 || r.right > window.innerWidth) out.push(`${cell.textContent} off screen`);
          if (r.height < 44) out.push(`${cell.textContent} under 44px`);
        }
        return out;
      });
      expect(problems, `${width}px`).toEqual([]);
      // The compact top row stays one row too, and the page never scrolls sideways.
      await expect.poll(() => topBarProblems(page), { message: `${width}px` }).toEqual([]);
      // Content is not hidden under the bar: <main> reserves at least its height.
      const [mainPad, barHeight] = await Promise.all([
        page.locator("#main").evaluate((m) => parseFloat(getComputedStyle(m).paddingBottom)),
        bar.evaluate((n) => n.getBoundingClientRect().height),
      ]);
      expect(mainPad).toBeGreaterThanOrEqual(barHeight);
    }
  });
}

/**
 * Open the top bar's More menu. Its trigger toggles, so it is clicked only while the menu is not
 * open, and only an open menu counts (`closed` while it plays its exit): see `e2e/add-menu.ts`.
 */
async function openMore(page: Page) {
  const more = page.getByRole("navigation", { name: NAV_NAME.en }).getByRole("button", {
    name: MORE.en,
  });
  const signOut = page
    .locator('[role="menu"][data-state="open"]')
    .getByRole("menuitem", { name: SIGN_OUT.en });
  await expect(async () => {
    if (!(await signOut.isVisible())) await more.click({ timeout: 2_000 });
    await expect(signOut).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
}

test("sign-out is reachable from the top bar's More menu", async ({ page }) => {
  await gotoHoldings(page, "en", 1440);
  await openMore(page);
});

test("the phone Settings tab opens Settings, which ends with sign-out", async ({ page }) => {
  await gotoHoldings(page, "en", 390);
  const settings = page.locator("nav.fixed").getByRole("link", { name: "Settings" });
  await expect(async () => {
    await settings.click();
    await expect(page).toHaveURL(/\/en\/settings/, { timeout: 2000 });
  }).toPass({ timeout: 20_000 });
  await expect(settings).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("button", { name: SIGN_OUT.en })).toBeVisible();
});

test("a long depot name truncates in the phone picker sheet at 360px", async ({ page }) => {
  await gotoHoldings(page, "en", 360);
  const sheet = page.getByRole("dialog", { name: "Show" });
  await expect(async () => {
    await page.getByRole("button", { name: /^Portfolio:/ }).click();
    await expect(sheet).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 20_000 });
  const measured = await sheet.evaluate((el) => {
    const name = el.querySelector<HTMLElement>("ul ul button span.truncate")!;
    name.textContent = "A very long synthetic depot name that cannot possibly fit in one row";
    const list = el.querySelector("nav")!;
    return {
      truncated: name.scrollWidth > name.clientWidth,
      overflow: list.scrollWidth - list.clientWidth,
      fontSize: getComputedStyle(name).fontSize,
    };
  });
  expect(measured).toEqual({ truncated: true, overflow: 0, fontSize: "15px" });
});

test("the phone add button raises the add sheet over the tab bar", async ({ page }) => {
  await gotoHoldings(page, "en", 390);
  const add = page.locator("nav.fixed").getByRole("button", { name: "Add transaction" });
  const sheet = page.getByRole("dialog", { name: "Add" });
  await openAddMenu(page, add);
  await expect(sheet.getByRole("menu")).toBeVisible();
  // The sheet sits on the bottom edge, over the tab bar.
  await expect
    .poll(async () => {
      const box = await sheet.boundingBox();
      return Math.round(box!.y + box!.height);
    })
    .toBe(900);
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await expect(add).toBeFocused();
});

test("a destination link keeps the scope in the URL", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/en/holdings?scope=all");
  const nav = page.getByRole("navigation", { name: NAV_NAME.en });
  await expect(nav.getByRole("link", { name: "Reports" })).toHaveAttribute(
    "href",
    /\/reports\?scope=all$/,
  );
});

test("top bar stays one row with the assistant docked beside the page", async ({ page }) => {
  await gotoHoldings(page, "en", 1440);
  const open = page.getByRole("button", { name: "Open the assistant" });
  await expect(async () => {
    await open.click();
    await expect(page.getByRole("complementary", { name: "Assistant" })).toBeVisible({
      timeout: 1000,
    });
  }).toPass({ timeout: 20_000 });
  // The dock takes width from the page column, so the bar's overflow follows the bar's own
  // width (container queries), not the window's.
  for (const width of [1280, 1440, 1600, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await expect.poll(() => topBarProblems(page), { message: `${width}px` }).toEqual([]);
  }
});

/** The destination names "More" lists right now (opens it, reads it, closes it). */
async function moreDestinations(page: Page): Promise<string[]> {
  await openMore(page);
  const names = await page
    .getByRole("menu")
    .locator('a[role="menuitem"]:not([target])')
    .allTextContents();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toBeHidden();
  return names.map((n) => n.trim());
}

test("More lists exactly the destinations the bar is hiding", async ({ page }) => {
  await gotoHoldings(page, "en", 1440);
  const nav = page.getByRole("navigation", { name: NAV_NAME.en });
  const barNames = async () =>
    (
      await nav
        .locator("li[data-nav-key]")
        .evaluateAll((lis) =>
          lis
            .filter((li) => getComputedStyle(li).display !== "none")
            .map((li) => li.textContent!.trim()),
        )
    ).join(",");
  const allNames = await nav
    .locator("li[data-nav-key]")
    .evaluateAll((lis) => lis.map((li) => li.textContent!.trim()));
  const complement = async () => {
    const shown = (await barNames()).split(",");
    return allNames.filter((n) => !shown.includes(n));
  };

  // Wide, no dock: every destination is in the bar, so More lists none.
  expect(await moreDestinations(page)).toEqual([]);

  // Narrow: More lists exactly what the bar hides.
  await page.setViewportSize({ width: 800, height: 900 });
  const hiddenNarrow = await complement();
  expect(hiddenNarrow.length).toBeGreaterThan(0);
  expect(await moreDestinations(page)).toEqual(hiddenNarrow);

  // Wide with the assistant docked: the bar is narrower, More follows it.
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(async () => {
    await page.getByRole("button", { name: "Open the assistant" }).click();
    await expect(page.getByRole("complementary", { name: "Assistant" })).toBeVisible({
      timeout: 1000,
    });
  }).toPass({ timeout: 20_000 });
  const hiddenDocked = await complement();
  expect(hiddenDocked.length).toBeGreaterThan(0);
  expect(await moreDestinations(page)).toEqual(hiddenDocked);
});

test("More carries aria-current when the current destination is folded into it", async ({
  page,
}) => {
  // Top bar: Insights is folded at 800px and back in the bar at 1440px.
  await page.setViewportSize({ width: 800, height: 900 });
  await page.goto("/en/insights");
  const nav = page.getByRole("navigation", { name: NAV_NAME.en });
  const more = nav.getByRole("button", { name: MORE.en });
  await expect(more).toHaveAttribute("aria-current", "page");
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(more).not.toHaveAttribute("aria-current");
  await expect(nav.getByRole("link", { name: "Insights" })).toHaveAttribute("aria-current", "page");
});
