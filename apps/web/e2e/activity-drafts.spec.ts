import { expect, test, type Page } from "@playwright/test";

/**
 * Activity's "Drafts only" filter after the last draft is resolved (#1531): the filter leaves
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
        executedAt: `2026-02-0${i + 1}`,
      })),
    },
  });
  expect(proposed.ok(), await proposed.text()).toBe(true);
  const { importId } = (await proposed.json()) as { importId: string };
  depot.importId = importId;
  const materialized = await page.request.post(`${API}/imports/${importId}/materialize`, {
    data: { portfolioId: id },
  });
  expect(materialized.ok(), await materialized.text()).toBe(true);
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

test("confirming the last drafts returns to the full list", async ({ page }) => {
  const depot: Depot = {};
  try {
    const id = await seedDepot(page, depot, 2);
    await page.goto(`/en/transactions?scope=p:${id}`);
    await expect(detailButtons(page)).toHaveCount(3);
    // Retried: the server-rendered select can be changed before React listens to it.
    await expect(async () => {
      await page.getByRole("combobox", { name: "Draft filter" }).selectOption("drafts");
      await expect(page).toHaveURL(/status=draft/, { timeout: 2000 });
    }).toPass({ timeout: 20_000 });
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
