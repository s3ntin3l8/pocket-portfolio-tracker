import { expect, test } from "@playwright/test";

/**
 * Reports › Income (`/income`) in a real browser: the report skeleton (strip, lead box with the
 * calendar, Coming up in the side column from 1200px, timeline last), an upcoming payment and a
 * received one in the shared overlay (`?pay=`, Back and × close it), the one order below 1200px,
 * and the timeline's grouping as URL state (`?group=instrument`).
 */

test("desktop: strip, lead box and side column; an upcoming payment opens and Back closes it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/en/income");
  await expect(page.getByRole("region", { name: "Income at a glance" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Income per year" })).toBeVisible();
  await expect(page.locator("#income-calendar")).toBeVisible();

  // Coming up sits in the side column from 1200px: the visible box is the side one.
  const side = page.locator("[data-slot=settings-side]");
  await expect(page.getByRole("heading", { name: "Income per year" })).toBeVisible();
  const comingUp = side.getByRole("heading", { name: "Coming up" });
  await expect(comingUp).toBeVisible();

  const first = side.locator('a[href*="pay=c-"]').first();
  await expect(first).toBeVisible();
  await first.click();
  await expect(page).toHaveURL(/[?&]pay=c-/);
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText("not received yet")).toBeVisible();
  await page.goBack();
  await expect(dialog).toBeHidden();
  await expect(page).not.toHaveURL(/pay=/);
});

test("a received payment opens from the timeline with its breakdown; × leaves a clean URL", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/en/income");
  const timeline = page.locator("#income-timeline");
  await expect(timeline).toBeVisible();
  // The timeline opens only the current and next year. Expand the previous year, which the
  // demo always seeds with received payments, so the scenario does not depend on the runner's
  // date falling in a year whose received row is already open.
  const previousYear = await page.evaluate(() => new Date().getUTCFullYear() - 1);
  const yearHeader = timeline.getByRole("button", { name: new RegExp(`^${previousYear}\\b`) });
  await expect(yearHeader).toBeVisible();
  await expect(async () => {
    if ((await yearHeader.getAttribute("aria-expanded")) === "false") {
      await yearHeader.click({ timeout: 2_000 });
    }
    await expect(yearHeader).toHaveAttribute("aria-expanded", "true", { timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  // A received row carries no "est." tag. Scope to the panel the header controls.
  const panelId = await yearHeader.getAttribute("aria-controls");
  expect(panelId).toBeTruthy();
  const received = timeline
    .locator(`[id="${panelId}"]`)
    .locator("[role=button]")
    .filter({ visible: true })
    .filter({ hasNotText: /est\./i });
  await expect(received.first()).toBeVisible();
  // Retried until hydration has attached the row's handler (a click before it is swallowed on a
  // slow dev server), clicking only while the payment is not open: its overlay covers the row.
  await expect(async () => {
    if (!(await page.getByRole("dialog").isVisible()))
      await received.first().click({ timeout: 2_000 });
    await expect(page).toHaveURL(/[?&]pay=(?!c-)/, { timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("Net received")).toBeVisible();
  await expect(dialog.getByText("Breakdown")).toBeVisible();
  await expect(dialog.getByRole("link", { name: "Edit" })).toHaveAttribute(
    "href",
    /\/transactions\/[^/]+\/edit/,
  );
  await page.getByRole("button", { name: "Close details" }).click();
  await expect(dialog).toBeHidden();
  await expect(page).not.toHaveURL(/pay=/);
});

test("below 1200px Coming up follows the lead box, before the breakdowns", async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  await page.goto("/en/income");
  const lead = page.getByRole("heading", { name: "Income per year" });
  await expect(lead).toBeVisible();
  const comingUp = page.getByRole("heading", { name: "Coming up" }).filter({ visible: true });
  await expect(comingUp).toHaveCount(1);
  const contributors = page.getByRole("heading", { name: "Top contributors" });
  const y = async (l: typeof lead) => (await l.boundingBox())!.y;
  expect(await y(comingUp)).toBeGreaterThan(await y(lead));
  if ((await contributors.count()) > 0) {
    expect(await y(contributors)).toBeGreaterThan(await y(comingUp));
  }
});

test("phones: the calendar is a month list and a payment opens full screen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/en/income");
  await expect(page.getByRole("link", { name: "Back to Reports" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Income at a glance" })).toBeVisible();
  await expect(page.locator("#income-calendar")).toBeAttached();
  const monthList = page.getByRole("list", { name: "Payment calendar" });
  await expect(monthList).toBeVisible();
  // No sideways scroll on a phone.
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);

  await page.locator('a[href*="pay=c-"]').filter({ visible: true }).first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  const box = await dialog.boundingBox();
  expect(box?.width).toBeGreaterThanOrEqual(389);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(page).not.toHaveURL(/pay=/);
});

test("the timeline's grouping is URL state", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/en/income?group=instrument");
  const byInstrument = page.getByRole("radio", { name: "Instrument", exact: true });
  await expect(byInstrument).toHaveAttribute("aria-checked", "true");
  const byDate = page.getByRole("radio", { name: "Date", exact: true });
  // Each click is retried until the view follows: a click before hydration is swallowed on a slow
  // dev server (CI), and the URL write re-renders the group through a transition, so a click that
  // lands before that commits hits the old selection and does nothing.
  await expect(async () => {
    await byDate.click();
    await expect(byDate).toHaveAttribute("aria-checked", "true", { timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  await expect(page).not.toHaveURL(/group=/);
  await expect(async () => {
    await byInstrument.click();
    await expect(byInstrument).toHaveAttribute("aria-checked", "true", { timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  await expect(page).toHaveURL(/group=instrument/);

  // Shallow param writes keep custom history state (such as a dialog's back-to-close marker)
  // while still updating `useSearchParams`.
  const mod = process.platform === "darwin" ? "Meta" : "Control";
  await page.keyboard.press(`${mod}+k`);
  const palette = page.getByRole("dialog");
  await expect(palette).toBeVisible();
  // Dispatch a click on the Date radio behind the modal (aria-hidden while the dialog is open)
  // to trigger `replaceUrlParam` without hitting the modal backdrop.
  const dateRadio = page.locator('#income-timeline [role="radio"]', { hasText: "Date" });
  await dateRadio.dispatchEvent("click");
  await expect(dateRadio).toHaveAttribute("aria-checked", "true");
  await expect(page).not.toHaveURL(/group=/);
  const markerId = await page.evaluate(
    () => (window.history.state as { backToCloseMarkerId?: string } | null)?.backToCloseMarkerId,
  );
  expect(markerId).toBeTruthy();
  await page.goBack();
  await expect(palette).toBeHidden();
  await expect(page).toHaveURL(/\/en\/income\?group=instrument$/);
});
