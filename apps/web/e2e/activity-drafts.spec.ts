import { expect, test, type Page } from "@playwright/test";

/**
 * Activity's draft filter after the last draft is resolved (#1531): the filter leaves
 * the URL and the depot's full list shows, never the first-run empty state. Runs in a depot of
 * its own, deleted afterwards, so the shared demo is not changed for the specs after it.
 */

const API = "/api/backend";

type Depot = { id?: string; importId?: string };

/** A depot with one confirmed deposit and, when `drafts` > 0, that many draft deposits. */
async function seedDepot(page: Page, depot: Depot, drafts: number): Promise<string> {
  const created = await page.request.post(`${API}/portfolios`, {
    data: { name: `Drafts e2e ${Date.now()}`, baseCurrency: "EUR", cashCounted: true },
  });
  expect(created.status()).toBe(201);
  const { id } = (await created.json()) as { id: string };
  depot.id = id;
  const confirmed = await page.request.post(`${API}/portfolios/${id}/transactions`, {
    data: {
      type: "deposit",
      price: "100",
      quantity: "1",
      currency: "EUR",
      executedAt: "2026-01-05",
    },
  });
  expect(confirmed.status()).toBe(201);
  if (drafts === 0) return id;

  const proposed = await page.request.post(`${API}/imports/propose`, {
    data: {
      portfolioId: id,
      transactions: Array.from({ length: drafts }, (_, i) => ({
        action: "deposit",
        quantity: "1",
        price: String(200 + i),
        currency: "EUR",
        executedAt: new Date(Date.UTC(2026, 1, 1 + i)).toISOString().slice(0, 10),
      })),
    },
  });
  expect(proposed.ok(), await proposed.text()).toBe(true);
  const { importId } = (await proposed.json()) as { importId: string };
  depot.importId = importId;
  return id;
}

async function removeDepot(page: Page, depot: Depot) {
  if (depot.importId) {
    const res = await page.request.delete(`${API}/imports/${depot.importId}`);
    expect(res.ok(), await res.text()).toBe(true);
  }
  if (depot.id) {
    const res = await page.request.delete(`${API}/portfolios/${depot.id}`);
    expect(res.ok(), await res.text()).toBe(true);
  }
}

/** One "View details" button per ledger row (desktop table). */
const detailButtons = (page: Page) =>
  page.getByRole("table", { name: "Activity" }).getByRole("button", { name: "View details" });

async function expectFullList(page: Page, depotId: string, rows: number) {
  await expect(page).not.toHaveURL(/[?&]status=/);
  await expect(page).toHaveURL(new RegExp(`scope=p(:|%3A)${depotId}`));
  await expect(detailButtons(page)).toHaveCount(rows);
  await expect(page.getByText("No transactions yet")).toHaveCount(0);
}

async function enableDraftFilter(page: Page, count: number) {
  const unpressed = page.getByRole("button", { name: `Drafts (${count})`, pressed: false });
  // A click before hydration can be ignored. If a click takes effect between retries,
  // wait for the URL without pressing the toggle again.
  await expect(async () => {
    if (await unpressed.isVisible()) await unpressed.click({ timeout: 2000 });
    await expect(page).toHaveURL(/[?&]status=draft(?:&|$)/, { timeout: 2000 });
  }).toPass({ timeout: 20_000 });
}

test("confirming the last drafts returns to the full list", async ({ page }) => {
  const depot: Depot = {};
  try {
    const id = await seedDepot(page, depot, 2);
    await page.goto(`/en/transactions?scope=p:${id}`);
    await expect(detailButtons(page)).toHaveCount(3);
    await enableDraftFilter(page, 2);
    await expect(detailButtons(page)).toHaveCount(2);
    await page.getByRole("button", { name: "Select rows" }).click();
    await page.locator("main table thead [role=checkbox]").click();
    await page.getByRole("button", { name: /^Confirm/ }).click();
    await expectFullList(page, id, 3);
  } finally {
    await removeDepot(page, depot);
  }
});

test("discarding the last draft from the detail sheet returns to the full list", async ({
  page,
}) => {
  const depot: Depot = {};
  try {
    const id = await seedDepot(page, depot, 1);
    await page.goto(`/en/transactions?scope=p:${id}&status=draft`);
    await expect(detailButtons(page)).toHaveCount(1);
    await detailButtons(page).click();
    await page.getByRole("dialog").getByRole("button", { name: "Discard", exact: true }).click();
    // A discarded draft is archived, so it stays listed next to the confirmed deposit.
    await expectFullList(page, id, 2);
  } finally {
    await removeDepot(page, depot);
  }
});

test("a drafts deep link for a depot without drafts shows the full list", async ({ page }) => {
  const depot: Depot = {};
  try {
    const id = await seedDepot(page, depot, 0);
    await page.goto(`/en/transactions?scope=p:${id}&status=draft`);
    await expectFullList(page, id, 1);
  } finally {
    await removeDepot(page, depot);
  }
});

test("confirming every draft in the Drafts only filter resolves them in one step", async ({
  page,
}) => {
  const depot: Depot = {};
  try {
    const id = await seedDepot(page, depot, 30);
    await page.goto(`/en/transactions?scope=p:${id}`);
    await enableDraftFilter(page, 30);
    await page.getByRole("button", { name: "Select rows" }).click();
    await page.getByRole("button", { name: "Select all" }).click();
    await expect(page.getByText("30 selected")).toBeVisible();
    await page.getByRole("button", { name: /^Confirm/ }).click();
    await expect(page.getByText("30 confirmed")).toBeVisible();
    await expect(page).not.toHaveURL(/[?&]status=/);
    await expect(page.getByRole("button", { name: /^Drafts \(/ })).toHaveCount(0);
  } finally {
    await removeDepot(page, depot);
  }
});

test("the phone selection bar fits at 360px without sideways scrolling", async ({ page }) => {
  const depot: Depot = {};
  try {
    const id = await seedDepot(page, depot, 3);
    await page.setViewportSize({ width: 360, height: 844 });
    await page.goto(`/en/transactions?scope=p:${id}&status=draft`);
    const row = page.locator("main [data-testid=activity-row]:visible").first();
    await expect(row).toBeVisible();
    // Long-press enters selection mode on a phone.
    await row.hover();
    await page.mouse.down();
    await page.waitForTimeout(550);
    await page.mouse.up();
    const bar = page.getByTestId("selection-bar");
    await expect(bar).toBeVisible();
    await page.getByRole("button", { name: "Select all" }).click();
    await expect(page.getByText("3 selected")).toBeVisible();

    const metrics = await bar.evaluate((el) => ({
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
    }));
    expect(metrics.scrollWidth).toBe(metrics.clientWidth);
    const clipped = await bar
      .getByRole("button")
      .evaluateAll((buttons) =>
        buttons
          .filter((b) => b.scrollWidth > b.clientWidth + 1)
          .map((b) => b.getAttribute("aria-label") || b.textContent),
      );
    expect(clipped).toEqual([]);

    const buttons = bar.getByRole("button");
    const count = await buttons.count();
    expect(count).toBeGreaterThanOrEqual(3);
    for (let i = 0; i < count; i++) {
      const button = buttons.nth(i);
      await expect(button).toBeVisible();
      const box = await button.boundingBox();
      expect(box).not.toBeNull();
      if (!box) continue;
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(361);
    }
  } finally {
    await removeDepot(page, depot);
  }
});

for (const drafts of [0, 2]) {
  for (const width of [360, 390]) {
    test(`phone filters occupy two rows with ${drafts} drafts at ${width}px`, async ({ page }) => {
      const depot: Depot = {};
      try {
        const id = await seedDepot(page, depot, drafts);
        // A second booked year makes the year picker available in both draft states.
        const priorYear = await page.request.post(`${API}/portfolios/${id}/transactions`, {
          data: {
            type: "deposit",
            price: "100",
            quantity: "1",
            currency: "EUR",
            executedAt: "2025-01-05",
          },
        });
        expect(priorYear.status()).toBe(201);

        await page.setViewportSize({ width, height: 844 });
        await page.goto(`/en/transactions?scope=p:${id}`);
        const type = page.getByRole("button", { name: "Type: All types" });
        const year = page.getByRole("button", { name: "Year: All years" });
        const toggle = page.getByRole("button", { name: /^Drafts \(/ });
        const search = page.getByRole("searchbox", { name: "Search transactions…" });

        const top = await type.evaluate((el) => el.getBoundingClientRect().top);
        expect(
          Math.abs((await year.evaluate((el) => el.getBoundingClientRect().top)) - top),
        ).toBeLessThanOrEqual(2);
        expect(await search.evaluate((el) => el.getBoundingClientRect().top)).toBeGreaterThan(top);
        if (drafts > 0) {
          expect(
            Math.abs((await toggle.evaluate((el) => el.getBoundingClientRect().top)) - top),
          ).toBeLessThanOrEqual(2);
          await enableDraftFilter(page, drafts);
          await expect(toggle).toHaveAttribute("aria-pressed", "true");
          await toggle.click();
          await expect(page).not.toHaveURL(/[?&]status=/);
        } else {
          await expect(toggle).toHaveCount(0);
        }
      } finally {
        await removeDepot(page, depot);
      }
    });
  }
}
