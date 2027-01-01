import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { openAddMenu } from "./add-menu";

/**
 * Activity and Add transaction in the redesign (#1323), in a real browser: nothing wraps or
 * clips (bar a long symbol in a phone row, which truncates) and every control is 44px tall at
 * 360, 390, 768, 1200, 1440 and 1920px in English and Indonesian; the ledger table fits its box
 * from 1200px (also in selection mode); a 390 × 844 phone shows at least two transactions on its
 * first screen; the add menu (a sheet on phones) and the By hand overlay fit every width. jsdom
 * cannot measure any of this.
 */

const WIDTHS = [360, 390, 768, 1200, 1440, 1920];
const LOCALES = ["en", "id"] as const;
const ADD = { en: "Add transaction", id: "Tambah transaksi" };
const MANUAL = { en: "Add by hand", id: "Tambah manual" };
const SELECT_ROWS = { en: "Select rows", id: "Pilih baris" };

async function gotoActivity(page: Page, locale: string, width: number, height = 900) {
  await page.setViewportSize({ width, height });
  await page.goto(`/${locale}/transactions`);
  await expect(page.getByTestId("activity-summary")).toBeAttached();
  await expect(page.getByTestId("activity-row").first()).toBeAttached();
}

/**
 * Layout problems inside `root`: page overflow, a pill control that wraps or clips its label,
 * a control under 44px, a table wider than its box, a column heading on two lines. Inline text
 * links in rows and checkboxes (a 20px box with a 44px hit area) are not controls here.
 */
async function layoutProblems(page: Page, rootSelector: string): Promise<string[]> {
  return page.evaluate((sel) => {
    const problems: string[] = [];
    if (document.documentElement.scrollWidth > window.innerWidth)
      problems.push(`page overflows: ${document.documentElement.scrollWidth}`);
    const root = document.querySelector(sel);
    if (!root) return [`${sel} missing`];
    const visible = (el: Element) => {
      const r = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none";
    };
    const name = (el: Element) =>
      (el.getAttribute("aria-label") || el.textContent || el.tagName).trim().slice(0, 40);
    for (const el of root.querySelectorAll("button, select, input, a[href]")) {
      if (!visible(el)) continue;
      if (el.getAttribute("role") === "checkbox") continue;
      if (el.matches("a") && el.closest("td, [role=button]")) continue;
      if (el.closest("[aria-hidden=true]")) continue;
      const r = el.getBoundingClientRect();
      if (r.width <= 1 || r.height <= 1) continue; // visually hidden (sr-only) fields
      if (r.height < 43.5) problems.push(`${name(el)} is ${r.height}px tall`);
      if (el.matches(".rounded-pill, select")) {
        if (r.height > 46) problems.push(`${name(el)} wraps (${r.height}px)`);
        const he = el as HTMLElement;
        if (he.scrollWidth > he.clientWidth + 1) problems.push(`${name(el)} clips its label`);
      }
    }
    for (const table of root.querySelectorAll("table")) {
      if (!visible(table)) continue;
      const box = table.parentElement as HTMLElement;
      if (table.scrollWidth > box.clientWidth + 1)
        problems.push(`table ${table.scrollWidth} wider than its box ${box.clientWidth}`);
      for (const th of table.querySelectorAll("th")) {
        if (th.getBoundingClientRect().height > 46) problems.push(`${name(th)} heading wraps`);
      }
    }
    // Phone rows: the amount and a ticker-length symbol show whole. A longer symbol may
    // truncate (it then carries its full value in `title`), but it ends before the amount.
    for (const el of root.querySelectorAll(
      "[data-testid=activity-row] [data-part=symbol], [data-testid=activity-row] [data-part=amount]",
    )) {
      if (!visible(el)) continue;
      const rowEl = el.closest("[data-testid=activity-row]")!;
      const row = rowEl.getBoundingClientRect();
      const r = el.getBoundingClientRect();
      const he = el as HTMLElement;
      const truncates = el.matches("[data-part=symbol][title]");
      const limit = truncates
        ? rowEl.querySelector("[data-part=amount]")!.getBoundingClientRect().left
        : row.right;
      if ((!truncates && he.scrollWidth > he.clientWidth + 1) || r.right > limit + 1)
        problems.push(`row ${name(el)} clipped`);
    }
    // Summary figures never wrap or clip.
    for (const el of root.querySelectorAll("[data-testid=activity-summary] .whitespace-nowrap")) {
      if (!visible(el)) continue;
      const box = el.parentElement!.getBoundingClientRect();
      const r = el.getBoundingClientRect();
      if (r.right > box.right + 1) problems.push(`summary ${name(el)} overflows its box`);
    }
    return problems;
  }, rootSelector);
}

/**
 * Transactions fully on the first screen: above the phone bottom bar's top edge.
 * The demo's "Waiting for review" and broker reconciliation strips each add
 * their height and margin to the limit. The assertion guards the summary,
 * filters and first two rows fitting one phone screen.
 */
function countRowsOnFirstScreen(page: Page): Promise<number> {
  return page.evaluate(() => {
    const bar = document.querySelector("nav.fixed");
    const strips = document.querySelectorAll<HTMLElement>(
      "main [data-testid=waiting-review], main [data-testid=activity-reconciliation]",
    );
    const stripOffset = [...strips].reduce((offset, strip) => {
      if (strip.offsetHeight === 0) return offset;
      const style = getComputedStyle(strip);
      const margin = parseFloat(style.marginBottom) || parseFloat(style.marginTop) || 0;
      return offset + strip.offsetHeight + margin;
    }, 0);
    const limit = (bar ? bar.getBoundingClientRect().top : window.innerHeight) + stripOffset;
    return [...document.querySelectorAll("main [data-testid=activity-row]")].filter((el) => {
      const r = el.getBoundingClientRect();
      return r.height > 0 && r.top >= 0 && r.bottom <= limit;
    }).length;
  });
}

for (const locale of LOCALES) {
  test(`Activity fits from 360 to 1920px (${locale})`, async ({ page }) => {
    test.setTimeout(180_000);
    for (const width of WIDTHS) {
      await gotoActivity(page, locale, width);
      expect(await layoutProblems(page, "main"), `${locale} ${width}px`).toEqual([]);
    }
  });

  test(`the table still fits in selection mode at 1200px (${locale})`, async ({ page }) => {
    await gotoActivity(page, locale, 1200);
    await page.getByRole("button", { name: SELECT_ROWS[locale] }).click();
    await expect(page.locator("table [role=checkbox]").first()).toBeVisible();
    expect(await layoutProblems(page, "main")).toEqual([]);
  });

  test(`a 390 × 844 phone shows two transactions on its first screen (${locale})`, async ({
    page,
  }) => {
    await gotoActivity(page, locale, 390, 844);
    // Poll: a scope sync can refresh the page once right after load.
    await expect
      .poll(() => countRowsOnFirstScreen(page), { timeout: 15_000 })
      .toBeGreaterThanOrEqual(2);
  });

  test(`the add dialog fits from 360 to 1920px (${locale})`, async ({ page }) => {
    test.setTimeout(180_000);
    for (const width of WIDTHS) {
      await gotoActivity(page, locale, width);
      const add = page.locator(`button[aria-label="${ADD[locale]}"]:visible`).first();
      const menu = await openAddMenu(page, add);
      // The menu (anchored from 760px, a sheet below), then the By hand overlay.
      expect(await layoutProblems(page, "[role=menu]"), `${locale} ${width}px menu`).toEqual([]);
      await menu.getByRole("menuitem", { name: new RegExp(MANUAL[locale]) }).click();
      await expect(page.locator("[role=dialog] form")).toBeVisible();
      const problems = await layoutProblems(page, "[role=dialog]");
      // The flow switch's segments and the type row's pills must show their whole label (the
      // longest is Indonesian), and the type row fits its width: pills that do not fit move
      // into "More" instead of running off the edge.
      const clipped = await page.evaluate(() => {
        const out = [...document.querySelectorAll("[role=dialog] [role=radio]")]
          .filter((el) => (el as HTMLElement).scrollWidth > (el as HTMLElement).clientWidth + 1)
          .map((el) => el.textContent);
        const row = document.querySelector<HTMLElement>("[role=dialog] form [role=group]");
        if (row) {
          const edge = row.getBoundingClientRect().right + 1;
          for (const pill of row.querySelectorAll("button"))
            if (pill.getBoundingClientRect().right > edge) out.push(`type ${pill.textContent}`);
        }
        return out;
      });
      expect([...problems, ...clipped.map((c) => `${c} clipped`)], `${locale} ${width}px`).toEqual(
        [],
      );
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toBeHidden();
    }
  });
}

test("a scope naming a missing portfolio renders the aggregate ledger, not the unavailable state", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/en/transactions?scope=p:${randomUUID()}`);
  await expect(page.getByTestId("activity-summary")).toBeAttached();
  await expect(page.getByTestId("activity-row").first()).toBeAttached();
  // The Portfolio column belongs to the aggregate (a single-portfolio scope hides it).
  await expect(page.getByRole("columnheader", { name: "Portfolio" })).toBeVisible();
  await expect(page.getByText("Can't reach the API")).toHaveCount(0);
});

test("Export CSV downloads every transaction of the list, with fees and tax", async ({ page }) => {
  await gotoActivity(page, "en", 1440);
  // The demo has more rows than one page, so the list states its total below the rows.
  const showing = await page.getByText(/^Showing [\d,]+ of [\d,]+$/).innerText();
  const total = Number(showing.split(" of ")[1]!.replaceAll(",", ""));
  expect(total).toBeGreaterThan(25);
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Export CSV" }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^transactions-\d{4}-\d{2}-\d{2}\.csv$/);
  const csv = await readFile((await download.path())!, "utf8");
  // Records end with CRLF; a line break inside a quoted note is a bare LF.
  const [header, ...rows] = csv.trimEnd().split("\r\n");
  expect(header).toContain("fees,tax,amount");
  expect(rows).toHaveLength(total);
});

test("the ledger embedded on an instrument page fits its column", async ({ page }) => {
  await gotoActivity(page, "en", 1440);
  const href = await page.locator('main a[href*="/instruments/"]').first().getAttribute("href");
  for (const width of [390, 1200, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(href!);
    await expect(page.getByTestId("activity-row").first()).toBeAttached();
    // The ledger's own box; the instrument header above it is not part of this change.
    expect(await layoutProblems(page, "[data-testid=activity-list]"), `${width}px`).toEqual([]);
  }
});
