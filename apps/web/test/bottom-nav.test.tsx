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
const signOut = vi.fn();
vi.mock("@/components/sign-out-button", () => ({ signOutAndClearCaches: () => signOut() }));

import { BottomNav } from "../src/components/bottom-nav";
import { ShellAddProvider, useRegisterShellAdd } from "../src/components/shell-add";

function Opener({ onOpen }: { onOpen: () => void }) {
  useRegisterShellAdd(onOpen);
  return null;
}

function renderNav(
  props?: { anomalyCount?: number; anomalyError?: boolean; isAdmin?: boolean },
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
const moreTrigger = () => within(nav()).getByRole("button", { name: messages.Nav.more });

describe("BottomNav", () => {
  beforeEach(() => {
    mockPathname = "/holdings";
    signOut.mockClear();
  });

  it("shows four destinations around a centre add button, then More", () => {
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
      "More",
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

  it("puts Settings, sign-out and the version under More", () => {
    mockPathname = "/settings/tokens";
    renderNav();
    expect(moreTrigger().className).toContain("text-foreground");
    // Settings lives only under More on phones, so More is the bar's current entry.
    expect(moreTrigger()).toHaveAttribute("aria-current", "page");
    fireEvent.keyDown(moreTrigger(), { key: "Enter" });
    const menu = screen.getByRole("menu");
    expect(within(menu).getByRole("menuitem", { name: "Settings" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(within(menu).queryByRole("menuitem", { name: "Admin" })).toBeNull();
    expect(within(menu).getByText(/^v/)).toBeInTheDocument();
    fireEvent.click(within(menu).getByRole("menuitem", { name: "Sign out" }));
    expect(signOut).toHaveBeenCalledTimes(1);
  });

  it("leaves More unmarked when the current destination is a tab", () => {
    mockPathname = "/insights";
    renderNav({ isAdmin: true });
    expect(moreTrigger()).not.toHaveAttribute("aria-current");
    expect(within(nav()).getByRole("link", { name: "Insights" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it("marks More current on an admin page", () => {
    mockPathname = "/admin/ai";
    renderNav({ isAdmin: true });
    expect(moreTrigger()).toHaveAttribute("aria-current", "page");
  });

  it("adds Admin under More for an admin", () => {
    renderNav({ isAdmin: true });
    fireEvent.keyDown(moreTrigger(), { key: "Enter" });
    expect(screen.getByRole("menuitem", { name: "Admin" })).toHaveAttribute("href", "/admin");
  });

  it("uses the Indonesian labels", () => {
    renderNav(undefined, { locale: "id" });
    const idNav = screen.getByRole("navigation", { name: idMessages.A11y.primaryNav });
    for (const label of ["Kepemilikan", "Aktivitas", "Laporan", "Wawasan", "Lainnya"]) {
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
