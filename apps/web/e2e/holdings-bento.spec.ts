import { expect, test, type Page } from "@playwright/test";

/**
 * The Holdings bento (#1320) in a real browser: at every width from a 360px phone to a 1920px
 * desktop, in English and Indonesian, no box heading, control, column label or figure wraps
 * onto a second line or is clipped, no box is wider than its grid cell, and the page never
 * scrolls sideways. Also with the assistant docked at 1200 and 1440px, where the page column is
 * narrower than the window. jsdom cannot measure layout, so this is checked here; the visual
 * check covers the rest of the look.
 *
 * Instrument and depot names are data and may truncate on purpose; they are not checked.
 */

const WIDTHS = [360, 390, 768, 1200, 1440, 1920];
const LOCALES = ["en", "id"] as const;
const POSITIONS = { en: "Positions", id: "Posisi" };

async function gotoHoldings(page: Page, locale: string, width: number) {
  await page.setViewportSize({ width, height: 900 });
  await page.goto(`/${locale}/holdings`);
  await expect(
    page.getByRole("heading", { name: POSITIONS[locale as "en" | "id"], exact: true }),
  ).toBeVisible();
}

/** Layout problems in the page content at the current width; empty when everything fits. */
async function bentoProblems(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const problems: string[] = [];
    const main = document.querySelector("#main") ?? document.body;
    /** Visually hidden on purpose (Tailwind `sr-only`: absolute, 1px): read out, not shown. */
    const srOnly = (el: Element) => {
      for (let p: Element | null = el; p && p !== document.body; p = p.parentElement) {
        if (getComputedStyle(p).position === "absolute" && p.getBoundingClientRect().width <= 1)
          return true;
      }
      return false;
    };
    const visible = (el: Element) => {
      const r = el.getBoundingClientRect();
      return (
        r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden" && !srOnly(el)
      );
    };
    const name = (el: Element) =>
      (el.getAttribute("aria-label") || el.textContent || el.tagName).trim().slice(0, 60);
    /** True when the element's text runs over more than one line. */
    const wraps = (el: Element) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      const rects = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
      if (rects.length === 0) return false;
      const top = Math.min(...rects.map((r) => r.top));
      const bottom = Math.max(...rects.map((r) => r.bottom));
      const lh =
        parseFloat(getComputedStyle(el).lineHeight) ||
        parseFloat(getComputedStyle(el).fontSize) * 1.3;
      return bottom - top > lh * 1.6;
    };
    const clipped = (el: Element) => el.scrollWidth > el.clientWidth + 1;

    if (document.documentElement.scrollWidth > window.innerWidth)
      problems.push(
        `page overflows: ${document.documentElement.scrollWidth} > ${window.innerWidth}`,
      );

    const boxes = [...main.querySelectorAll("section")].filter(visible);
    for (const box of boxes) {
      const r = box.getBoundingClientRect();
      if (r.right > window.innerWidth + 1 || r.left < -1)
        problems.push(`${name(box.querySelector("h2") ?? box)} box off screen`);
      if (box.scrollWidth > box.clientWidth + 1)
        problems.push(
          `${name(box.querySelector("h2") ?? box)} box overflows ${box.scrollWidth} > ${box.clientWidth}`,
        );
    }

    // A chip row on a phone scrolls sideways on purpose: its chips may sit past the box edge.
    const inScroller = (el: Element) => {
      for (let p = el.parentElement; p && p.tagName !== "SECTION"; p = p.parentElement) {
        const ox = getComputedStyle(p).overflowX;
        if (ox === "auto" || ox === "scroll") return true;
      }
      return false;
    };
    const insideBox = (el: Element) => {
      if (inScroller(el)) return true;
      const box = el.closest("section");
      if (!box) return true;
      const b = box.getBoundingClientRect();
      const r = el.getBoundingClientRect();
      return r.left >= b.left - 1 && r.right <= b.right + 1;
    };

    // Box headings and controls: one line, never clipped. A holdings map cell is a button whose
    // text stacks over several lines by design (and is clipped to the cell): not a label.
    const labels = [
      ...main.querySelectorAll("section h2"),
      ...main.querySelectorAll("section button"),
      ...main.querySelectorAll("section select"),
      ...main.querySelectorAll("section [role=radio]"),
      ...main.querySelectorAll("section a[class*='min-h-hit'][class*='rounded-pill']"),
    ]
      .filter(visible)
      .filter((el) => !el.matches("[data-cell-id]"));
    for (const el of labels) {
      if (wraps(el)) problems.push(`label wraps: ${name(el)}`);
      if (clipped(el) && !el.classList.contains("truncate"))
        problems.push(`label clipped: ${name(el)}`);
      if (!insideBox(el)) problems.push(`label outside its box: ${name(el)}`);
    }
    // Headings truncate only as a last resort: none should need to at these widths.
    for (const h of [...main.querySelectorAll("section h2")].filter(visible))
      if (clipped(h)) problems.push(`heading truncated: ${name(h)}`);

    // Column headings of the positions list.
    for (const el of [...main.querySelectorAll("section [role=columnheader]")].filter(visible)) {
      if (!el.textContent?.trim()) continue;
      if (wraps(el) || clipped(el)) problems.push(`column heading: ${name(el)}`);
    }

    // Figures (tabular numerals) meant to stay on one line.
    // A grid cell stacks its lines on purpose (a gain's percent over its amount): each line
    // is checked on its own.
    const figures = [...main.querySelectorAll("section .tabular")].flatMap((el) =>
      getComputedStyle(el).display === "grid" ? [...el.children] : [el],
    );
    for (const el of figures.filter(visible)) {
      const cs = getComputedStyle(el);
      if (cs.whiteSpace !== "nowrap") continue;
      if (clipped(el) && cs.textOverflow !== "ellipsis")
        problems.push(`figure clipped: ${name(el)}`);
      if (wraps(el)) problems.push(`figure wraps: ${name(el)}`);
      if (!insideBox(el)) problems.push(`figure outside its box: ${name(el)}`);
    }
    return [...new Set(problems)];
  });
}

for (const locale of LOCALES) {
  test(`holdings bento fits from 360 to 1920px (${locale})`, async ({ page }) => {
    await gotoHoldings(page, locale, WIDTHS[0]!);
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      await expect.poll(() => bentoProblems(page), { message: `${width}px` }).toEqual([]);
    }
  });
}

const DEMO_DEPOT = "p:063ebfed-e376-4a54-9e3f-8d12019f2b95";
const TOTAL_SCOPES = [
  { scope: DEMO_DEPOT, title: { en: "Depot total", id: "Total depot" } },
  {
    scope: "h:a71f933a-eda9-4af8-ad0a-58d46060b3a3",
    title: { en: "Person total", id: "Total orang" },
  },
  { scope: "all", title: { en: "Household total", id: "Total rumah tangga" } },
];

for (const locale of LOCALES) {
  test(`the Total box fits a 360px phone in every scope (${locale})`, async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 844 });
    for (const { scope, title } of TOTAL_SCOPES) {
      await page.goto(`/${locale}/holdings?scope=${scope}`);
      const box = page.getByRole("region", { name: title[locale], exact: true });
      await expect(box).toBeVisible();
      await expect.poll(() => bentoProblems(page), { message: title[locale] }).toEqual([]);
      // The facts' labels are not covered by the figure checks: none may be cut off either.
      const cut = await box
        .locator("dt")
        .evaluateAll((els) => els.filter((e) => e.scrollWidth > e.clientWidth).length);
      expect(cut, title[locale]).toBe(0);
      const info = (await box.locator("button[aria-haspopup=dialog]").boundingBox())!;
      expect([info.width, info.height], title[locale]).toEqual([44, 44]);
    }
  });
}

test("on a phone one depot's map starts high on the first screen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/en/holdings?scope=${DEMO_DEPOT}`);
  const map = page.getByRole("region", { name: "Holdings map", exact: true });
  await expect(map).toBeVisible();
  // The map's top edge was at y = 474 before the Total box was tightened (#1535).
  await expect.poll(async () => (await map.boundingBox())!.y).toBeLessThanOrEqual(474 - 150);
});

const SORT_BY = { en: "Sort positions by", id: "Urutkan posisi menurut" };

for (const locale of LOCALES) {
  test(`the positions sort control is there, fits and follows ?sort= (${locale})`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`/${locale}/holdings?sort=gain`);
    const label = SORT_BY[locale];
    await expect(page.getByRole("radiogroup", { name: label })).toBeVisible();
    await expect(
      page.getByRole("radiogroup", { name: label }).getByRole("radio", { checked: true }),
    ).toHaveText(/gain|untung/i);
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      const segmented = page.getByRole("radiogroup", { name: label });
      const picker = page.getByRole("button", { name: new RegExp(`^${label}: `) });
      // The segmented switch from 760px, the picker pill on a phone: one of them.
      await expect(segmented.or(picker)).toBeVisible();
      if (width <= 390) await expect(picker).toBeVisible();
      if (width >= 1200) await expect(segmented).toBeVisible();
      await expect.poll(() => bentoProblems(page), { message: `${width}px sort` }).toEqual([]);
    }
    // A change rewrites the URL in place: no new history entry, and the default is left out.
    await page.setViewportSize({ width: 390, height: 900 });
    const history = await page.evaluate(() => window.history.length);
    const picker = page.getByRole("button", { name: new RegExp(`^${label}: `) });
    await picker.click();
    await page.getByRole("menuitemradio", { name: /name|nama/i }).click();
    await expect(page).toHaveURL(/sort=name/);
    await picker.click();
    await page.getByRole("menuitemradio", { name: /value|nilai/i }).click();
    await expect(page).not.toHaveURL(/sort=/);
    expect(await page.evaluate(() => window.history.length)).toBe(history);
  });
}

test("the household boxes are all there on a desktop, and the map keeps its place", async ({
  page,
}) => {
  await gotoHoldings(page, "en", 1440);
  for (const name of [
    "Household total",
    "Needs attention",
    "Holdings map",
    "Depots by value",
    "People",
    "Currencies",
    "Asset types",
    "Positions",
  ]) {
    await expect(page.getByRole("region", { name, exact: true })).toBeVisible();
  }
  // Rail, map and ranked panel side by side.
  const box = async (name: string) =>
    (await page.getByRole("region", { name, exact: true }).boundingBox())!;
  const [total, map, ranked] = await Promise.all([
    box("Household total"),
    box("Holdings map"),
    box("Depots by value"),
  ]);
  expect(total.x + total.width).toBeLessThan(map.x);
  expect(map.x + map.width).toBeLessThan(ranked.x);
  expect(Math.abs(total.y - map.y)).toBeLessThan(2);
});

test("on a phone the boxes stack in the documented order, without the ranked panel", async ({
  page,
}) => {
  await gotoHoldings(page, "en", 390);
  await expect(page.getByRole("region", { name: "Depots by value", exact: true })).toBeHidden();
  const tops = await Promise.all(
    ["Household total", "Holdings map", "Needs attention", "Positions", "People"].map(
      async (name) => (await page.getByRole("region", { name, exact: true }).boundingBox())!.y,
    ),
  );
  expect([...tops].sort((a, b) => a - b)).toEqual(tops);
});

test("the bento fits with the assistant docked beside the page", async ({ page }) => {
  await gotoHoldings(page, "en", 1440);
  const open = page.getByRole("button", { name: "Open the assistant" });
  await expect(async () => {
    await open.click();
    await expect(page.getByRole("complementary", { name: "Assistant" })).toBeVisible({
      timeout: 1000,
    });
  }).toPass({ timeout: 20_000 });
  for (const width of [1200, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expect.poll(() => bentoProblems(page), { message: `${width}px docked` }).toEqual([]);
  }
});
