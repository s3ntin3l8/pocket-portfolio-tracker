import { expect, test, type Locator, type Page } from "@playwright/test";

/**
 * The holdings map (#1321) in a real browser: the map box and the strip under it keep their size
 * through zoom, pin and switch changes (DESIGN.md "The Stable Box Rule"); zooming out returns the
 * page to where it was; zoom and pin work from the keyboard; the phone card opens fully on
 * screen, above the bottom bar. jsdom has no layout, so these are checked here.
 */

const box = (page: Page) => page.getByTestId("holdings-map-box");
const strip = (page: Page) => page.getByTestId("map-strip");
const groups = (page: Page) => box(page).locator("[data-group-id]");
const section = (page: Page) => page.locator("section[aria-labelledby=holdings-map-title]");

async function size(l: Locator) {
  const b = await l.boundingBox();
  expect(b).not.toBeNull();
  return { width: Math.round(b!.width), height: Math.round(b!.height) };
}

/** The page's scroll container's scrollTop (the app shell scrolls a div, not the window). */
async function scrollTop(page: Page, set?: number): Promise<number> {
  return page.evaluate((value) => {
    let n = document.querySelector("[data-testid=holdings-map-box]")!.parentElement;
    for (; n; n = n.parentElement) {
      const oy = getComputedStyle(n).overflowY;
      if ((oy === "auto" || oy === "scroll") && n.scrollHeight > n.clientHeight) break;
    }
    const s = (n ?? document.scrollingElement) as HTMLElement;
    if (value !== undefined) s.scrollTop = value;
    return s.scrollTop;
  }, set);
}

async function openMap(page: Page, width: number, height: number) {
  await page.setViewportSize({ width, height });
  await page.goto("/en/holdings");
  await expect(box(page).locator("[data-cell-id]").first()).toBeVisible();
}

test.describe("holdings map, desktop", () => {
  test.use({ reducedMotion: "reduce" });

  test("keeps its size through zoom, pin and switches, and zooms by keyboard", async ({ page }) => {
    await openMap(page, 1280, 900);
    const mapSize = await size(box(page));
    const stripSize = await size(strip(page));
    const sectionSize = await size(section(page));
    const total = await groups(page).count();
    expect(total).toBeGreaterThan(2);

    // Scroll so the map's top sits under the sticky header: zooming must bring the name row
    // back into view, and zooming out must return here.
    const mapTop = (await box(page).boundingBox())!.y;
    const before = await scrollTop(page, (await scrollTop(page)) + mapTop - 20);

    // Keyboard: focus the second group's name row, Enter zooms in.
    const label = groups(page).nth(1).locator("[data-group-label]");
    // The name row's accessible name begins with what it shows: "<name>, <subtotal>, zoom in".
    const name = (await label.getAttribute("aria-label"))!.split(",")[0]!;
    await label.focus();
    await page.keyboard.press("Enter");
    await expect(groups(page)).toHaveCount(1);
    await expect(
      page.getByRole("button", { name: new RegExp(`^All, ${name}, .*zoom out$`) }),
    ).toBeFocused();
    const zoomedAt = await scrollTop(page);
    expect(await size(box(page))).toEqual(mapSize);
    expect(await size(strip(page))).toEqual(stripSize);
    const headerBottom = (await page.locator("header").first().boundingBox())!;
    const labelBox = (await page.locator("[data-group-label]").boundingBox())!;
    expect(labelBox.y).toBeGreaterThanOrEqual(headerBottom.y + headerBottom.height - 1);

    // Tab reaches the group's cells as one stop; arrows move inside it; Enter pins.
    await page.keyboard.press("Tab");
    const first = page.locator("[data-cell-id]:focus");
    await expect(first).toHaveCount(1);
    const firstId = await first.getAttribute("data-cell-id");
    await page.keyboard.press("End");
    const lastId = await page.locator("[data-cell-id]:focus").getAttribute("data-cell-id");
    expect(lastId).not.toBe(firstId);
    const last = page.locator(`[data-cell-id="${lastId}"]`);
    await expect(strip(page)).not.toContainText("Select a position");
    await page.keyboard.press("Enter");
    await expect(last).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("map-announce")).toContainText("Pinned:");
    expect(await size(box(page))).toEqual(mapSize);
    expect(await size(strip(page))).toEqual(stripSize);
    // The strip's "Open position" is the next Tab stop after the map.
    await page.keyboard.press("Tab");
    await expect(page.getByRole("link", { name: "Open position" })).toBeFocused();

    // Escape releases nothing here (focus left the map); back in the map, Escape zooms out.
    await last.focus();
    // Tabbing to the strip can scroll a map taller than the viewport (a long "Needs attention"
    // box stretches it), and a reader's own scroll is kept on zoom out: undo it first.
    await scrollTop(page, zoomedAt);
    await page.keyboard.press("Escape");
    await expect(groups(page)).toHaveCount(total);
    expect(await scrollTop(page)).toBeCloseTo(before, -1);
    expect(await size(box(page))).toEqual(mapSize);

    // Pin by mouse, release by a second click; the box and the strip stay put.
    const cell = box(page).locator("[data-cell-id]").first();
    await cell.click();
    await expect(cell).toHaveAttribute("aria-pressed", "true");
    expect(await size(strip(page))).toEqual(stripSize);
    await cell.click();
    await expect(cell).toHaveAttribute("aria-pressed", "false");
    await expect(page.getByTestId("map-announce")).toContainText("Released:");

    // Switching the grouping resets zoom and keeps the size; the URL carries the switches.
    await groups(page).first().locator("[data-group-label]").click();
    await expect(groups(page)).toHaveCount(1);
    await page.getByRole("radio", { name: "Person" }).click();
    await expect(page).toHaveURL(/view=person/);
    await expect(groups(page).first()).toHaveAttribute("data-group-id", /^person:/);
    expect(await groups(page).count()).toBeGreaterThan(1);
    await page.getByRole("radio", { name: "Today" }).click();
    await expect(page).toHaveURL(/basis=day/);
    expect(await size(box(page))).toEqual(mapSize);
    expect(await size(strip(page))).toEqual(stripSize);
    await page.getByRole("radio", { name: "This year" }).click();
    expect(await size(section(page))).toEqual(sectionSize);
  });
});

test.describe("holdings map, tablet strip", () => {
  test.use({ reducedMotion: "reduce" });

  for (const width of [768, 1024]) {
    test(`keeps every strip item on one row, unclipped, at ${width}px`, async ({ page }) => {
      await openMap(page, width, 1024);
      // Pin the largest cell (first in layout order) so the strip shows a full position.
      const cell = box(page).locator("[data-cell-id]").first();
      await cell.click();
      await expect(cell).toHaveAttribute("aria-pressed", "true");
      const problems = await strip(page).evaluate((el) => {
        const out: string[] = [];
        const s = el.getBoundingClientRect();
        const grid = el.firstElementChild as HTMLElement;
        const items = [...grid.children].filter((c) => getComputedStyle(c).display !== "none");
        const rows = new Set<number>();
        for (const c of items) {
          const r = c.getBoundingClientRect();
          if (r.width === 0) continue;
          rows.add(Math.round(r.top + r.height / 2));
          if (
            r.left < s.left - 1 ||
            r.right > s.right + 1 ||
            r.top < s.top - 1 ||
            r.bottom > s.bottom + 1
          )
            out.push(`${(c.textContent ?? "").slice(0, 30)} outside the strip`);
        }
        const centres = [...rows];
        if (Math.max(...centres) - Math.min(...centres) > 2)
          out.push(`items on ${centres.length} rows`);
        if (grid.scrollHeight > grid.clientHeight + 1) out.push("strip content clipped");
        return out;
      });
      expect(problems).toEqual([]);
      const open = strip(page).getByRole("link", { name: "Open position" });
      await open.scrollIntoViewIfNeeded();
      await expect(open).toBeInViewport({ ratio: 1 });
    });
  }
});

test("zooms with the view transition when motion is allowed", async ({ page }) => {
  await openMap(page, 1280, 900);
  const mapSize = await size(box(page));
  await groups(page).first().locator("[data-group-label]").click();
  await expect(groups(page)).toHaveCount(1);
  expect(await size(box(page))).toEqual(mapSize);
  await page.keyboard.press("Escape");
  await expect(groups(page)).not.toHaveCount(1);
});

test.describe("holdings map, phone", () => {
  test.use({ reducedMotion: "reduce" });

  test("opens a card beside a tapped cell, fully on screen above the bottom bar", async ({
    page,
  }) => {
    await openMap(page, 390, 844);
    const mapSize = await size(box(page));
    // Zoom into the biggest group first so the tapped cell is large enough to open the card.
    await groups(page).first().locator("[data-group-label]").click();
    await expect(groups(page)).toHaveCount(1);
    const cell = box(page).locator("[data-cell-id]").first();
    await cell.scrollIntoViewIfNeeded();
    await cell.click();
    const card = page.getByTestId("map-card");
    await expect(card).toBeVisible();
    const c = (await card.boundingBox())!;
    const nav = (await page
      .getByRole("navigation", { name: "Main navigation" })
      .last()
      .boundingBox())!;
    expect(c.x).toBeGreaterThanOrEqual(0);
    expect(c.x + c.width).toBeLessThanOrEqual(390);
    expect(c.y).toBeGreaterThanOrEqual(0);
    expect(c.y + c.height).toBeLessThanOrEqual(nav.y + 1);
    expect(await size(box(page))).toEqual(mapSize);
    await page.keyboard.press("Escape");
    await expect(card).toHaveCount(0);
  });

  test("keeps the whole map box the same size across the pickers, in Indonesian", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/id/holdings");
    await expect(box(page).locator("[data-cell-id]").first()).toBeVisible();
    const sectionSize = await size(section(page));
    const colour = page.getByRole("button", { name: /^Warnai menurut: / });
    const group = page.getByRole("button", { name: /^Kelompokkan menurut: / });
    // The pickers open the app's own menu; the options are named by their Indonesian labels.
    const pick = async (trigger: typeof colour, option: string) => {
      await trigger.click();
      await page.getByRole("menuitemradio", { name: option, exact: true }).click();
    };
    for (const [g, c] of [
      ["Per orang", "Hari ini"],
      ["Per jenis", "Tahun ini"],
      ["Per depot", "vs biaya"],
    ] as const) {
      await pick(group, g);
      await pick(colour, c);
      await expect(page).toHaveURL(
        g === "Per depot"
          ? /holdings(?!.*view=)/
          : new RegExp(`view=${g === "Per orang" ? "person" : "type"}`),
      );
      expect(await size(section(page))).toEqual(sectionSize);
    }
  });
});
