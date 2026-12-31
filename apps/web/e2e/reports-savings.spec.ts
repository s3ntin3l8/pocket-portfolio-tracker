import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";

/**
 * Reports › Savings in a real browser (STRUCTURE-reports round 8): the "Show projection" switch is
 * view state (`?projection=1&years=`, a replace, never a history entry) that survives a reload;
 * the horizon redraws the chart; below 1200px the projection settings sit right under the chart;
 * a plan opens in the details overlay and Back closes it. jsdom has no layout or real history.
 */

const chart = (page: import("@playwright/test").Page) => page.getByTestId("savings-chart");

test("downloads the monthly contributions CSV", async ({ page }) => {
  await page.goto("/en/savings?scope=all");
  await expect(chart(page)).toHaveAttribute("data-projection", "off");
  const button = page.getByRole("button", { name: "Export CSV" });
  await expect(button).toBeVisible();
  const [download] = await Promise.all([page.waitForEvent("download"), button.click()]);
  expect(download.suggestedFilename()).toBe("contributions.csv");
  const csv = new TextDecoder().decode(await readFile(await download.path()));
  const [header, firstRow] = csv.split(/\r?\n/);
  expect(header).toMatch(/^month,net_contributed/);
  expect(firstRow).toMatch(/^\d{4}-\d{2},/);
});

test("does not offer an export for a depot without contributions", async ({ page }) => {
  const created = await page.request.post("/api/backend/portfolios", {
    data: { name: "Empty Savings e2e", baseCurrency: "EUR", cashCounted: true },
  });
  expect(created.status()).toBe(201);
  const { id } = (await created.json()) as { id: string };
  try {
    await page.goto(`/en/savings?scope=p:${id}`);
    await expect(page.getByText("No contributions yet")).toBeVisible();
    await expect(page.getByRole("button", { name: "Export CSV" })).toHaveCount(0);
  } finally {
    const removed = await page.request.delete(`/api/backend/portfolios/${id}`);
    expect(removed.ok()).toBe(true);
  }
});

test("the projection switch is view state in the URL", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/en/savings");
  await expect(chart(page)).toHaveAttribute("data-projection", "off");
  const before = await page.evaluate(() => history.length);

  await page.getByRole("switch", { name: "Show projection" }).click();
  await expect(chart(page)).toHaveAttribute("data-projection", "on");
  await expect(page).toHaveURL(/[?&]projection=1&years=\d+/);
  expect(await page.evaluate(() => history.length)).toBe(before);
  await expect(page.getByTestId("savings-end-labels")).toBeVisible();

  await page.getByLabel("Horizon").focus();
  await page.keyboard.press("End");
  await expect(page).toHaveURL(/years=50/);
  await expect(page.getByTestId("projection-scenarios")).toContainText("In 50 years");

  await page.reload();
  await expect(chart(page)).toHaveAttribute("data-projection", "on");
  await expect(page.getByTestId("projection-scenarios")).toContainText("In 50 years");

  await page.getByRole("switch", { name: "Show projection" }).click();
  await expect(chart(page)).toHaveAttribute("data-projection", "off");
  await expect(page).not.toHaveURL(/projection=/);
  await expect(page.getByRole("button", { name: "Show in chart" })).toBeVisible();
});

test("phones: the projection settings follow the chart", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/en/savings?projection=1&years=10");
  await expect(chart(page)).toHaveAttribute("data-projection", "on");
  const top = async (name: string) =>
    (await page.getByRole("heading", { name, exact: true }).boundingBox())!.y;
  const lead = await top("Contributions over time");
  const settings = await top("Projection settings");
  const perYear = await top("Contributed per year");
  expect(settings).toBeGreaterThan(lead);
  expect(perYear).toBeGreaterThan(settings);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test("a plan opens in the overlay and Back closes it", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/en/savings");
  // Wait for hydration (the chart is a client-only lazy chunk): a click before it lands races
  // the router's own first history write, which drops the overlay param.
  await expect(chart(page)).toHaveAttribute("data-projection", "off");
  const ledger = page.locator("#savings-plans");
  // Stopped plans fold into a closed <details>, and which plans count as stopped moves with the
  // run date (the demo's dates are relative to it): some days every plan of the first depot is
  // stopped, so the first link in DOM order is hidden. Take the first visible one.
  await ledger.locator('a[href*="plan="]').filter({ visible: true }).first().click();
  await expect(page).toHaveURL(/[?&]plan=/);
  await expect(page.getByTestId("savings-plan-detail")).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(page).not.toHaveURL(/plan=/);
});
