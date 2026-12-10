import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../messages/en.json";
import idMessages from "../messages/id.json";

let mockPathname = "/income";
vi.mock("@/i18n/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/i18n/navigation")>()),
  usePathname: () => mockPathname,
}));
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useSearchParams: () => new URLSearchParams("scope=all"),
}));

import { ReportFrame } from "../src/components/reports/frame/report-frame";
import { REPORT_PAGES } from "../src/lib/reports/report-nav";

function renderFrame(
  path: string,
  props: Partial<React.ComponentProps<typeof ReportFrame>> = {},
  locale: "en" | "id" = "en",
) {
  mockPathname = path;
  return render(
    <NextIntlClientProvider locale={locale} messages={locale === "en" ? messages : idMessages}>
      <ReportFrame title="Income" {...props}>
        <p>content</p>
      </ReportFrame>
    </NextIntlClientProvider>,
  );
}

const pills = () =>
  within(screen.getByRole("navigation", { name: "Reports" })).getAllByRole("link");

describe("ReportFrame", () => {
  it("draws the pills in order, the current one marked, scope kept", () => {
    renderFrame("/income");
    expect(pills().map((a) => a.textContent)).toEqual([
      "Overview",
      "Income",
      "Realized P&L",
      "Costs",
      "Savings",
      "Tax",
      "Gold",
      "Documents",
    ]);
    const current = pills().filter((a) => a.getAttribute("aria-current") === "page");
    expect(current.map((a) => a.textContent)).toEqual(["Income"]);
    expect(pills()[0]!.getAttribute("href")).toContain("/reports?scope=all");
    expect(screen.getByText("content")).toBeTruthy();
  });

  it("shows the back link and the eyebrow on a report, both phone-only", () => {
    renderFrame("/income", { subtitle: "Dividends" });
    const back = screen.getByRole("link", { name: "Back to Reports" });
    expect(back.getAttribute("href")).toContain("/reports");
    expect(back.className).toContain("tab:hidden");
    const eyebrow = screen.getByText("Reports", { selector: "p" });
    expect(eyebrow.className).toContain("tab:hidden");
    // The tagline subtitle is hidden on phones.
    expect(screen.getByText("Dividends").className).toContain("hidden");
  });

  it("keeps a stating subtitle on phones when asked", () => {
    renderFrame("/tax", { subtitle: "German regime", subtitleOnPhones: true });
    expect(screen.getByText("German regime").className).not.toContain("hidden");
  });

  it("has no back link or eyebrow on the hub, and marks Overview", () => {
    renderFrame("/reports");
    expect(screen.queryByRole("link", { name: "Back to Reports" })).toBeNull();
    expect(screen.queryByText("Reports", { selector: "p" })).toBeNull();
    expect(pills().find((a) => a.getAttribute("aria-current"))?.textContent).toBe("Overview");
  });

  it("names the parent on a sub-page and keeps its pill marked", () => {
    renderFrame("/tax/return");
    expect(screen.getByText("Reports · Tax")).toBeTruthy();
    expect(pills().find((a) => a.getAttribute("aria-current"))?.textContent).toBe("Tax");
    // A sub-page goes back to its report, not to the menu.
    expect(screen.getByRole("link", { name: "Back to Tax" }).getAttribute("href")).toMatch(
      /\/tax(\?|$)/,
    );
    expect(screen.queryByRole("link", { name: "Back to Reports" })).toBeNull();
  });

  it("hides a page whose flag is off, and marks Costs on its route", () => {
    const pages = REPORT_PAGES.map((p) => (p.key === "gold" ? { ...p, enabled: false } : p));
    renderFrame("/reports/costs", { pages });
    expect(pills().map((a) => a.textContent)).not.toContain("Gold");
    expect(pills().find((a) => a.getAttribute("aria-current"))?.textContent).toBe("Costs");
  });

  it("puts controls and actions in the header", () => {
    renderFrame("/trades", {
      controls: <button type="button">Average cost</button>,
      actions: <button type="button">Export</button>,
    });
    expect(screen.getByRole("button", { name: "Average cost" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Export" })).toBeTruthy();
  });

  it("on the hub, hides the title and puts the actions beside the pills, not among them", () => {
    renderFrame("/reports", {
      title: "Reports",
      subtitle: "A tagline",
      actions: <button type="button">Export</button>,
    });
    expect(screen.getByRole("heading", { level: 1, name: "Reports" })).toHaveClass("sr-only");
    expect(screen.queryByText("A tagline")).toBeNull();
    const nav = screen.getByRole("navigation", { name: "Reports" });
    const button = screen.getByRole("button", { name: "Export" });
    expect(nav.contains(button)).toBe(false);
    expect(nav.parentElement!.contains(button)).toBe(true);
    // The row is the pill row's: phones draw neither (the page places its own copy there).
    expect(nav.parentElement).toHaveClass("hidden", "tab:flex");
  });

  it("keeps a visible title on every other report", () => {
    renderFrame("/income");
    expect(screen.getByRole("heading", { level: 1, name: "Income" })).not.toHaveClass("sr-only");
  });

  it("is translated in Indonesian", () => {
    renderFrame("/tax/return", {}, "id");
    expect(screen.getByRole("navigation", { name: "Laporan" })).toBeTruthy();
    expect(screen.getByText("Laporan · Pajak")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Kembali ke Pajak" })).toBeTruthy();
  });
});
