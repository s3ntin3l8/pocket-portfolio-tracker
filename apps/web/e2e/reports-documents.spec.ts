import { expect, test } from "@playwright/test";

/**
 * The Documents report against the demo's tax reports: the coverage grid, an upload from a
 * missing cell (depot and year preset) that fills the cell, and the delete confirm that empties
 * it again, so the demo data is left as it was found. jsdom has no real upload or history.
 */

const PDF = Buffer.from("%PDF-1.4\n%e2e\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");

test("upload into a missing cell, open it, delete it", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/en/reports/documents");
  const grid = page.getByTestId("coverage-grid");
  const missing = grid.getByRole("link", {
    name: "Upload the Interactive Brokers report for 2025",
  });
  await expect(missing).toBeVisible();

  await missing.click();
  await expect(page).toHaveURL(/[?&]upload=/);
  const sheet = page.getByRole("dialog", { name: "Upload a document" });
  await expect(sheet.getByRole("combobox", { name: "Portfolio" })).toHaveValue(/.+/);
  await expect(sheet.getByRole("combobox", { name: "Tax year" })).toHaveValue("2025");
  await sheet.getByLabel("Choose a PDF").setInputFiles({
    name: "e2e_statement_2025.pdf",
    mimeType: "application/pdf",
    buffer: PDF,
  });
  await sheet.getByRole("button", { name: "Upload" }).click();
  await expect(page.getByText("Document uploaded")).toBeVisible();
  await expect(sheet).toBeHidden();
  await expect(page).not.toHaveURL(/upload=/);

  const cell = grid.getByRole("link", { name: /^Interactive Brokers 2025: open the report/ });
  await expect(cell).toBeVisible();
  await cell.click();
  const details = page.getByRole("dialog", { name: "e2e_statement_2025.pdf" });
  await expect(details).toBeVisible();
  // Back closes the details (one shallow history entry).
  await page.goBack();
  await expect(details).toBeHidden();

  const ledger = page.getByTestId("documents-ledger");
  await ledger.getByRole("link", { name: "Delete e2e_statement_2025.pdf" }).first().click();
  const confirm = page.getByRole("dialog", { name: "Delete this document?" });
  await expect(confirm).toBeVisible();
  await confirm.getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText("Document deleted")).toBeVisible();
  await expect(missing).toBeVisible();
  await expect(ledger.getByText("e2e_statement_2025.pdf")).toHaveCount(0);
});

test("a document without a year is filed from its details and fills its cell", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/en/reports/documents");
  const grid = page.getByTestId("coverage-grid");
  const missing = grid.getByRole("link", {
    name: "Upload the Interactive Brokers report for 2025",
  });
  await missing.click();
  const sheet = page.getByRole("dialog", { name: "Upload a document" });
  // An upload that kept no year, as the old inbox upload made them.
  await sheet.getByRole("combobox", { name: "Tax year" }).selectOption("none");
  await sheet.getByLabel("Choose a PDF").setInputFiles({
    name: "e2e_noyear.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4\n%e2e-noyear\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n"),
  });
  await sheet.getByRole("button", { name: "Upload" }).click();
  await expect(page.getByText("Document uploaded")).toBeVisible();
  await expect(sheet).toBeHidden();
  // It does not fill its depot's 2025 cell.
  await expect(missing).toBeVisible();

  const ledger = page.getByTestId("documents-ledger");
  await ledger.getByRole("link", { name: "e2e_noyear.pdf" }).first().click();
  const details = page.getByRole("dialog", { name: "e2e_noyear.pdf" });
  await details.getByRole("button", { name: "Edit" }).click();
  await details.getByRole("combobox", { name: "Tax year" }).selectOption("2025");
  await details.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Saved")).toBeVisible();
  await expect(page.getByRole("button", { name: "Undo" })).toBeVisible();

  // The cell turns in without a reload.
  await page.keyboard.press("Escape");
  await expect(details).toBeHidden();
  await expect(
    grid.getByRole("link", { name: /^Interactive Brokers 2025: open the report/ }),
  ).toBeVisible();
  await expect(missing).toHaveCount(0);

  // Delete it from the list, which also leaves the demo data as it was found. The router got
  // stuck here after the save: `?delete=` in the URL and no confirm (#1859).
  await ledger.getByRole("link", { name: "Delete e2e_noyear.pdf" }).first().click();
  const confirm = page.getByRole("dialog", { name: "Delete this document?" });
  await expect(confirm).toBeVisible();
  await confirm.getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText("Document deleted")).toBeVisible();
  await expect(missing).toBeVisible();
  await expect(ledger.getByText("e2e_noyear.pdf")).toHaveCount(0);
});

test("phones: the grid shows depot codes with the names listed under it", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/en/reports/documents");
  await expect(page.getByTestId("coverage-grid")).toBeVisible();
  await expect(page.getByTestId("coverage-depot-legend")).toBeVisible();
  const scroll = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(scroll).toBeLessThanOrEqual(0);
});

test("the list filters by year and the URL keeps it", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/en/reports/documents");
  const ledger = page.getByTestId("documents-ledger");
  await expect(
    ledger.getByRole("link", { name: "ActivityStatement_2023.pdf" }).first(),
  ).toBeVisible();
  await page.getByRole("combobox", { name: "Year" }).selectOption("2024");
  await expect(page).toHaveURL(/[?&]dyear=2024/);
  await expect(ledger.getByRole("link", { name: "ActivityStatement_2023.pdf" })).toHaveCount(0);
  await expect(
    ledger.getByRole("link", { name: "ActivityStatement_2024.pdf" }).first(),
  ).toBeVisible();
  await page.reload();
  await expect(page.getByRole("combobox", { name: "Year" })).toHaveValue("2024");
  await expect(ledger.getByRole("link", { name: "ActivityStatement_2023.pdf" })).toHaveCount(0);
});
