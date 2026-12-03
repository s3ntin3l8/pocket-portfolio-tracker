import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../messages/en.json";

let mockPathname = "/holdings";
vi.mock("@/i18n/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/i18n/navigation")>()),
  usePathname: () => mockPathname,
}));
const signOut = vi.fn();
vi.mock("@/components/sign-out-button", () => ({ signOutAndClearCaches: () => signOut() }));

import { TopNav } from "../src/components/frame-nav";
import { barTier } from "../src/components/nav-items";

function renderTopNav(props?: { isAdmin?: boolean; anomalyCount?: number }) {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <TopNav {...props} />
    </NextIntlClientProvider>,
  );
}

const nav = () => screen.getByRole("navigation", { name: messages.A11y.primaryNav });
const more = () => within(nav()).getByRole("button", { name: messages.Nav.more });
function openMore() {
  fireEvent.keyDown(more(), { key: "Enter" });
  return screen.getByRole("menu");
}

/** Hides the bar items carrying these tier classes, as the bar's container queries would. */
let style: HTMLStyleElement | null = null;
function narrowBar(tiers: string[]) {
  style = document.createElement("style");
  style.textContent = tiers.map((c) => `.${CSS.escape(c)} { display: none; }`).join("\n");
  document.head.append(style);
}

describe("TopNav", () => {
  beforeEach(() => {
    mockPathname = "/holdings";
    signOut.mockClear();
  });
  afterEach(() => {
    style?.remove();
    style = null;
  });

  it("lists every destination as a link, in order, with More last", () => {
    renderTopNav({ isAdmin: true });
    const links = within(nav()).getAllByRole("link");
    expect(links.map((l) => l.textContent)).toEqual([
      "Holdings",
      "Activity",
      "Reports",
      "Insights",
      "Settings",
      "Admin",
    ]);
    const items = within(nav()).getAllByRole("listitem");
    expect(within(items.at(-1)!).getByRole("button", { name: "More" })).toBeInTheDocument();
  });

  it("hides each later destination from the bar on its own tier", () => {
    renderTopNav({ isAdmin: true });
    const items = within(nav()).getAllByRole("listitem");
    for (let i = 0; i < 6; i++) {
      const tier = barTier(i).link;
      if (tier) expect(items[i].className).toContain(tier);
      else expect(items[i].className).not.toMatch(/hidden/);
    }
  });

  it("lists no destination in More while the bar shows them all", () => {
    renderTopNav({ isAdmin: true });
    const menu = openMore();
    expect(within(menu).queryByRole("link", { name: "Reports" })).toBeNull();
    expect(within(menu).queryByRole("separator")).toBeNull();
    // Only the account rows.
    expect(within(menu).getByRole("menuitem", { name: "Sign out" })).toBeInTheDocument();
  });

  it("lists exactly the destinations the bar is hiding, in order, keeping scope", () => {
    // jsdom has no layout: stand in for a narrow bar by hiding the last three tiers.
    narrowBar(["@max-[58.25rem]:hidden", "@max-[65.75rem]:hidden", "@max-[72rem]:hidden"]);
    renderTopNav({ isAdmin: true });
    const menu = openMore();
    const links = within(menu)
      .getAllByRole("menuitem")
      .filter((r) => r.tagName === "A" && !r.getAttribute("target"));
    expect(links.map((l) => l.textContent)).toEqual(["Insights", "Settings", "Admin"]);
    expect(links[0]).toHaveAttribute("href", "/insights");
    expect(within(menu).getByRole("separator")).toBeInTheDocument();
  });

  it("marks More as current where the current destination has moved into it", () => {
    mockPathname = "/insights";
    narrowBar(["@max-[58.25rem]:hidden"]);
    renderTopNav();
    expect(more().className).toContain(barTier(3).trigger);
    expect(more()).toHaveAttribute("aria-current", "page");
    // The bar link (hidden at this width) still carries the current marker.
    expect(within(nav()).getByRole("link", { name: "Insights", hidden: true })).toHaveAttribute(
      "aria-current",
      "page",
    );
    // The open menu makes the rest of the page inert, so read the bar link first.
    const menu = openMore();
    expect(within(menu).getByRole("menuitem", { name: "Insights" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it("does not mark More for a destination that never overflows", () => {
    mockPathname = "/transactions";
    narrowBar(["@max-[50.75rem]:hidden", "@max-[58.25rem]:hidden"]);
    renderTopNav();
    // No tier-prefixed current fill on the trigger, and no semantic marker either.
    expect(more().className).not.toMatch(/@max-\[[\d.]+rem\]:bg-accent/);
    expect(more()).not.toHaveAttribute("aria-current");
  });

  it("puts aria-current on More exactly while the current destination is folded into it", () => {
    mockPathname = "/admin/ai";
    const { unmount } = renderTopNav({ isAdmin: true });
    // Wide bar: Admin is in the bar, so the bar link is the current entry, not More.
    expect(more()).not.toHaveAttribute("aria-current");
    expect(within(nav()).getByRole("link", { name: "Admin" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    unmount();
    // Narrow bar: Admin is folded, so More is the bar's current entry.
    narrowBar(["@max-[72rem]:hidden"]);
    renderTopNav({ isAdmin: true });
    expect(more()).toHaveAttribute("aria-current", "page");
  });

  it("carries sign-out and the version at every width", () => {
    renderTopNav();
    const menu = openMore();
    expect(within(menu).getByText(/^v/)).toBeInTheDocument();
    fireEvent.click(within(menu).getByRole("menuitem", { name: "Sign out" }));
    expect(signOut).toHaveBeenCalledTimes(1);
  });

  it("puts the Activity badge in the bar with accessible text", () => {
    renderTopNav({ anomalyCount: 4 });
    const activity = within(nav()).getByRole("link", { name: /Activity/ });
    expect(within(activity).getByText("4")).toBeInTheDocument();
  });
});
