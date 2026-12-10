import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../messages/en.json";
import idMessages from "../messages/id.json";

let mockPathname = "/holdings";
vi.mock("@/i18n/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/i18n/navigation")>()),
  usePathname: () => mockPathname,
}));

import { BottomNav } from "../src/components/bottom-nav";
import { ShellAddProvider, useRegisterShellAdd } from "../src/components/shell-add";

function Opener({ onOpen }: { onOpen: () => void }) {
  useRegisterShellAdd(onOpen);
  return null;
}

function renderNav(
  props?: { anomalyCount?: number },
  { locale = "en", onOpen }: { locale?: "en" | "id"; onOpen?: () => void } = {},
) {
  return render(
    <NextIntlClientProvider locale={locale} messages={locale === "en" ? messages : idMessages}>
      <ShellAddProvider>
        {onOpen && <Opener onOpen={onOpen} />}
        <BottomNav {...props} />
      </ShellAddProvider>
    </NextIntlClientProvider>,
  );
}

const nav = () => screen.getByRole("navigation", { name: messages.A11y.primaryNav });
const settingsTab = () => within(nav()).getByRole("link", { name: messages.Nav.settings });

describe("BottomNav", () => {
  beforeEach(() => {
    mockPathname = "/holdings";
  });

  it("shows the five destinations as links around a centre add button", () => {
    renderNav();
    const cells = within(nav())
      .getAllByRole("listitem")
      .map((li) => li.textContent || li.querySelector("[aria-label]")?.getAttribute("aria-label"));
    expect(cells).toEqual([
      "Holdings",
      "Activity",
      messages.Manage.addTransaction,
      "Reports",
      "Insights",
      "Settings",
    ]);
  });

  it("marks the current destination with aria-current", () => {
    mockPathname = "/income";
    renderNav();
    expect(within(nav()).getByRole("link", { name: "Reports" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(within(nav()).getByRole("link", { name: "Holdings" })).not.toHaveAttribute(
      "aria-current",
    );
  });

  it("opens the shell's add dialog from the centre button", () => {
    const onOpen = vi.fn();
    renderNav(undefined, { onOpen });
    fireEvent.click(screen.getByRole("button", { name: messages.Manage.addTransaction }));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it("links Settings straight to its page, with no menu", () => {
    renderNav();
    expect(settingsTab()).toHaveAttribute("href", expect.stringContaining("/settings"));
    expect(settingsTab()).not.toHaveAttribute("aria-current");
    expect(settingsTab()).not.toHaveAttribute("aria-haspopup");
  });

  it.each(["/settings", "/settings/preferences", "/admin", "/admin/ai"])(
    "marks Settings current on %s",
    (pathname) => {
      mockPathname = pathname;
      renderNav();
      expect(settingsTab()).toHaveAttribute("aria-current", "page");
    },
  );

  it("uses the Indonesian labels", () => {
    renderNav(undefined, { locale: "id" });
    const idNav = screen.getByRole("navigation", { name: idMessages.A11y.primaryNav });
    for (const label of ["Kepemilikan", "Aktivitas", "Laporan", "Wawasan", "Pengaturan"]) {
      expect(within(idNav).getByText(label)).toBeInTheDocument();
    }
  });

  it("shows the anomaly badge on Activity when there is work to review", () => {
    renderNav({ anomalyCount: 3 });
    expect(screen.getByText("3")).toBeInTheDocument();
  });

  it("hides the anomaly badge when the count is zero", () => {
    renderNav({ anomalyCount: 0 });
    expect(screen.queryByText("0")).not.toBeInTheDocument();
  });

  it("caps the badge at 99+", () => {
    renderNav({ anomalyCount: 250 });
    expect(screen.getByText("99+")).toBeInTheDocument();
  });

  it("is a phone-only, safe-area aware bar with instant press feedback", () => {
    renderNav();
    expect(nav().className).toContain("tab:hidden");
    expect(nav().className).toContain("env(safe-area-inset-bottom)");
    expect(nav().className).toContain("env(safe-area-inset-left)");
    const tab = screen.getByText("Holdings").closest("a")!;
    expect(tab.className).toContain("active:scale-95");
    expect(tab.className).toContain("motion-reduce:active:scale-100");
    expect(tab.className).toContain("touch-manipulation");
    // No label truncation: cells size to their labels instead.
    expect(tab.className).toContain("whitespace-nowrap");
    expect(tab.className).not.toContain("truncate");
  });
});
