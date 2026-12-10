import { expect, test, type Locator, type Page } from "@playwright/test";

/**
 * The assistant panel's layout in a real browser: the dock beside the page on desktop, the
 * full-screen page on a phone, and the header controls sharing one centre line (#1248). The API
 * runs the scripted chat provider (`DEMO_CHAT_STUB`, see `e2e/stack-env.mjs`).
 */

const HOLDINGS = "/en/holdings";
const OVERVIEW = "How is my portfolio doing?";

async function gotoReady(page: Page) {
  await page.goto(HOLDINGS);
  const open = page.getByRole("button", { name: "Open the assistant" });
  await expect(open).toBeVisible();
  // Hydration: the button works only once React has attached handlers.
  await expect(async () => {
    await open.click();
    await expect(page.getByLabel("Message to the assistant")).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 20_000 });
}

async function box(locator: Locator) {
  const b = await locator.boundingBox();
  if (!b) throw new Error("element has no box");
  return b;
}
const centreY = (b: { y: number; height: number }) => b.y + b.height / 2;

test.describe("assistant panel", () => {
  test("docks beside the page from xl and narrows it", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(HOLDINGS);
    const main = page.locator("#main");
    await expect(main).toBeVisible();
    const before = (await box(main)).width;

    await gotoReady(page);
    const dock = page.getByRole("complementary", { name: "Assistant" });
    await expect(dock).toBeVisible();
    expect((await box(dock)).width).toBeCloseTo(400, 0);
    // In the flex row, not over the page: the page lost the dock's width.
    await expect.poll(async () => (await box(main)).width).toBeLessThan(before - 350);
    // Not a modal: the page behind stays reachable.
    await expect(page.getByRole("dialog")).toHaveCount(0);

    await page.getByRole("button", { name: "Close the assistant" }).click();
    await expect(dock).toBeHidden();
    await expect.poll(async () => (await box(main)).width).toBeCloseTo(before, 0);
  });

  test("floats over the page between md and xl instead of squeezing it", async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 800 });
    await page.goto(HOLDINGS);
    const main = page.locator("#main");
    const before = (await box(main)).width;
    await gotoReady(page);
    await expect(page.getByRole("complementary", { name: "Assistant" })).toBeVisible();
    expect((await box(main)).width).toBeCloseTo(before, 0);
  });

  test("History, New chat, expand and × share one centre line", async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 900 });
    await gotoReady(page);
    await page.getByRole("button", { name: OVERVIEW }).click();
    await expect(page.getByText("This is a demo answer")).toBeVisible();

    const dock = page.getByRole("complementary", { name: "Assistant" });
    const controls = [
      dock.getByRole("button", { name: "History" }),
      dock.getByRole("button", { name: "New chat" }),
      dock.getByRole("button", { name: "Widen the assistant" }),
      dock.getByRole("button", { name: "Close the assistant" }),
    ];
    const centres = [];
    for (const c of controls) centres.push(centreY(await box(c)));
    for (const y of centres) expect(Math.abs(y - centres[0]!)).toBeLessThanOrEqual(1);
    // ...and the title is on that line too.
    const title = centreY(await box(dock.getByRole("heading", { name: "Assistant" })));
    expect(Math.abs(title - centres[0]!)).toBeLessThanOrEqual(1);
  });

  test("widens at 2xl and remembers it", async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 900 });
    await gotoReady(page);
    const dock = page.getByRole("complementary", { name: "Assistant" });
    await page.getByRole("button", { name: "Widen the assistant" }).click();
    expect((await box(dock)).width).toBeCloseTo(640, 0);

    await page.reload();
    await gotoReady(page);
    expect((await box(page.getByRole("complementary", { name: "Assistant" }))).width).toBeCloseTo(
      640,
      0,
    );
  });

  test("on a phone it is a full-screen page with the composer off the screen edge", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await gotoReady(page);
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    const d = await box(dialog);
    expect(d.width).toBeCloseTo(390, 0);
    expect(d.height).toBeCloseTo(844, 0);

    // History sits in the header row beside the back arrow, not on a row of its own. Polled:
    // measured while the sheet's entrance animation still runs, the two can be a pixel or two
    // apart for the first frames.
    await expect
      .poll(async () => {
        const back = centreY(await box(dialog.getByRole("button", { name: "Back" })));
        const history = centreY(await box(dialog.getByRole("button", { name: "History" })));
        return Math.abs(back - history);
      })
      .toBeLessThanOrEqual(1);

    // A real gap under the composer even with no home-indicator inset.
    const input = await box(page.getByLabel("Message to the assistant"));
    expect(844 - (input.y + input.height)).toBeGreaterThanOrEqual(12);
  });

  test("hands a drafted entry over from Add transaction without sending it", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(HOLDINGS);
    const add = page.getByRole("button", { name: "Add transaction" }).first();
    await expect(add).toBeVisible();
    const row = page.getByRole("menuitem", { name: /Describe to the assistant/ });
    await expect(async () => {
      await add.click();
      await expect(row).toBeVisible({ timeout: 1000 });
    }).toPass({ timeout: 20_000 });
    await row.click();

    const input = page.getByLabel("Message to the assistant");
    await expect(input).toBeVisible();
    await expect(input).toHaveValue(/^Record this in .+: $/);
    await expect(input).toBeFocused();
    // Nothing was sent: the add intro is showing, not the question suggestions.
    await expect(page.getByRole("heading", { name: "Describe a transaction" })).toBeVisible();
    await expect(page.getByText("Ask a question about your portfolio")).toHaveCount(0);
  });

  test("turns an example into a draft and shows the draft card", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(HOLDINGS);
    const add = page.getByRole("button", { name: "Add transaction" }).first();
    const row = page.getByRole("menuitem", { name: /Describe to the assistant/ });
    await expect(async () => {
      await add.click();
      await expect(row).toBeVisible({ timeout: 1000 });
    }).toPass({ timeout: 20_000 });
    await row.click();

    // The chip only fills the composer; Send is the user's.
    await page.getByRole("button", { name: "Bought 10 VWCE at €128.44 today" }).click();
    const input = page.getByLabel("Message to the assistant");
    await expect(input).toHaveValue(/^Record this in .+: Bought 10 VWCE at €128\.44 today$/);
    await page.getByRole("button", { name: "Send" }).click();

    const card = page.getByRole("group", { name: "Draft" });
    await expect(card).toBeVisible({ timeout: 20_000 });
    await expect(card).toContainText("Draft · 1 transaction");
    await expect(card).toContainText("not added yet");
    await expect(card).toContainText("Buy · VWCE");
    await expect(card).toContainText("10 × €128.44 + €1.00 fees");
    await expect(card.getByRole("button", { name: "Edit by hand" })).toBeVisible();

    await card.getByRole("button", { name: "Review draft" }).click();
    await expect(page).toHaveURL(/\/transactions\/import\/[0-9a-f-]{36}/);
  });

  for (const { width, otherDepot } of [
    { width: 1440, otherDepot: false },
    { width: 390, otherDepot: false },
    { width: 1440, otherDepot: true },
  ]) {
    const how = otherDepot ? ", in another depot" : "";
    test(`Edit by hand prefills By hand from the draft, and adding it marks the draft added${how} (${width}px)`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: width < 760 ? 844 : 900 });
      await page.goto(HOLDINGS);
      const add = page.locator('button[aria-label="Add transaction"]:visible').first();
      const row = page.getByRole("menuitem", { name: /Describe to the assistant/ });
      await expect(async () => {
        await add.click();
        await expect(row).toBeVisible({ timeout: 1000 });
      }).toPass({ timeout: 20_000 });
      await row.click();
      await page.getByRole("button", { name: "Bought 10 VWCE at €128.44 today" }).click();
      await page.getByRole("button", { name: "Send" }).click();
      const card = page.getByRole("group", { name: "Draft" });
      await expect(card).toContainText("not added yet", { timeout: 20_000 });

      await card.getByRole("button", { name: "Edit by hand" }).click();
      const dialog = page.getByRole("dialog", { name: "Add by hand" });
      await expect(dialog).toBeVisible();
      await expect(page).toHaveURL(/[?&]add=manual/);
      await expect(page).toHaveURL(/[?&]draft=[0-9a-f-]{36}/);
      const importId = new URL(page.url()).searchParams.get("draft")!;
      // Prefilled from the draft, with the note that adding it marks the draft added.
      await expect(dialog.getByText(/Prefilled from the assistant's draft/)).toBeVisible();
      await expect(dialog.getByLabel("Quantity")).toHaveValue("10");
      await expect(dialog.getByLabel("Price per unit")).toHaveValue("128.44");
      await expect(dialog.getByRole("button", { name: "Change instrument" })).toBeVisible();
      const proposed = (await (await page.request.get(`/api/backend/imports/${importId}`)).json())
        .portfolioId as string;
      expect(proposed).toBeTruthy();

      if (otherDepot) {
        await expect(dialog.getByText("From the assistant's draft", { exact: true })).toBeVisible();
        await dialog.getByRole("button", { name: /^Depot / }).click();
        await page.getByRole("menuitem", { name: /Interactive Brokers/ }).click();
        await expect(
          dialog.getByRole("button", { name: /^Depot Interactive Brokers/ }),
        ).toBeVisible();
        await expect(dialog.getByText("From the assistant's draft", { exact: true })).toHaveCount(
          0,
        );
        // Still the draft's entry, only elsewhere.
        await expect(dialog.getByText(/Prefilled from the assistant's draft/)).toBeVisible();
        await expect(dialog.getByLabel("Quantity")).toHaveValue("10");
        await expect(dialog.getByLabel("Price per unit")).toHaveValue("128.44");
      }

      const created = page.waitForResponse(
        (r) =>
          r.request().method() === "POST" && /\/portfolios\/[^/]+\/transactions$/.test(r.url()),
      );
      await dialog.getByRole("button", { name: "Add transaction" }).click();
      const response = await created;
      expect(response.status()).toBe(201);
      const { id, portfolioId } = (await response.json()) as { id: string; portfolioId: string };
      try {
        // The overlay closes and the page is Activity, without the draft in the URL.
        await expect(dialog).toBeHidden({ timeout: 20_000 });
        await expect(page).toHaveURL(/\/en\/transactions(?:\?|$)/);
        await expect(page).not.toHaveURL(/[?&](draft|add)=/);
        // Written first, then the draft is closed as added, so nothing is counted twice. The
        // import follows the transaction to its depot.
        if (otherDepot) expect(portfolioId).not.toBe(proposed);
        else expect(portfolioId).toBe(proposed);
        await expect
          .poll(async () => {
            const res = await page.request.get(`/api/backend/imports/${importId}`);
            if (!res.ok()) return `http ${res.status()}`;
            const stored = await res.json();
            return `${stored.status} ${stored.portfolioId}`;
          })
          .toBe(`confirmed ${portfolioId}`);
        // Leave Activity first (a client-side move, which keeps the conversation), so that the
        // card's link has somewhere to go.
        await page.getByRole("link", { name: "Pocket", exact: true }).click();
        await expect(page).toHaveURL(/\/en\/holdings/);
        // The card says so. The phone page was left for the form: open it again.
        if (width < 760) await page.getByRole("button", { name: "Open the assistant" }).click();
        await expect(card).toContainText("Added");
        await expect(card).not.toContainText("not added yet");
        await expect(card).not.toContainText("Discarded");
        await expect(card.getByRole("button", { name: "Review draft" })).toHaveCount(0);
        await card.getByRole("button", { name: "See it in Activity" }).click();
        await expect(page).toHaveURL(/\/en\/transactions(?:\?|$)/);
      } finally {
        // The demo is shared by every spec after this one: take the transaction out again, and
        // undo the import, so the same words make a fresh draft at the next width.
        await page.request.delete(`/api/backend/portfolios/${portfolioId}/transactions/${id}`);
        await page.request.delete(`/api/backend/imports/${importId}`);
      }
    });
  }

  test("hands over from the By hand form's link, for the depot it shows", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${HOLDINGS}?add=manual`);
    const dialog = page.getByRole("dialog", { name: "Add by hand" });
    await expect(dialog).toBeVisible();
    const link = dialog.getByRole("button", { name: "Describe it to the assistant" });
    await expect(async () => {
      await link.click();
      await expect(page.getByLabel("Message to the assistant")).toBeVisible({ timeout: 1000 });
    }).toPass({ timeout: 20_000 });
    await expect(page.getByLabel("Message to the assistant")).toHaveValue(/^Record this in .+: $/);
    await expect(dialog).toBeHidden();
  });
});
