import { describe, it, expect } from "vitest";
import {
  navActiveKey,
  MAIN_NAV,
  ADMIN_NAV,
  PHONE_TABS,
  barTier,
  frameNavItems,
} from "../src/components/nav-items";

describe("navActiveKey", () => {
  it("maps each primary route to its own tab", () => {
    expect(navActiveKey("/holdings")).toBe("holdings");
    expect(navActiveKey("/transactions")).toBe("activity");
    expect(navActiveKey("/reports")).toBe("reports");
    expect(navActiveKey("/insights")).toBe("insights");
    expect(navActiveKey("/settings")).toBe("settings");
  });

  it("maps leaf routes back onto their parent tab", () => {
    expect(navActiveKey("/dashboard")).toBe("holdings");
    expect(navActiveKey("/instruments/abc")).toBe("holdings");
    expect(navActiveKey("/income")).toBe("reports");
    expect(navActiveKey("/tax")).toBe("reports");
    expect(navActiveKey("/savings")).toBe("reports");
    expect(navActiveKey("/trades")).toBe("reports");
    expect(navActiveKey("/portfolios")).toBe("settings");
    expect(navActiveKey("/admin")).toBe("admin");
  });

  it("marks no tab on Accounts (it is not a top-nav destination)", () => {
    expect(navActiveKey("/accounts")).toBe("accounts");
    expect(navActiveKey("/accounts/depot/p1")).toBe("accounts");
    expect(frameNavItems(true).map((n) => n.key)).not.toContain("accounts");
  });

  it("falls back to holdings for unknown routes", () => {
    expect(navActiveKey("/nope")).toBe("holdings");
  });

  it("exposes exactly the five destinations", () => {
    expect(MAIN_NAV.map((n) => n.key)).toEqual([
      "holdings",
      "activity",
      "reports",
      "insights",
      "settings",
    ]);
  });

  it("maps nested routes and leaves look-alike prefixes alone", () => {
    expect(navActiveKey("/transactions/import/abc")).toBe("activity");
    expect(navActiveKey("/reports/gold")).toBe("reports");
    expect(navActiveKey("/settings/tokens")).toBe("settings");
    expect(navActiveKey("/portfolios/p1")).toBe("settings");
    expect(navActiveKey("/admin/ai")).toBe("admin");
    // `/taxes` is not under `/tax`, so it falls back like any unknown route.
    expect(navActiveKey("/taxes")).toBe("holdings");
    expect(navActiveKey("/insightsx")).toBe("holdings");
  });

  it("gives every route's tab a destination in the frame", () => {
    const routes = ["/holdings", "/income", "/trades", "/portfolios", "/admin/users", "/nope"];
    const keys = frameNavItems(true).map((n) => n.key);
    for (const r of routes) expect(keys).toContain(navActiveKey(r));
  });
});

describe("frameNavItems", () => {
  it("adds Admin last, for an admin only", () => {
    expect(frameNavItems(false)).toEqual(MAIN_NAV);
    expect(frameNavItems(true)).toEqual([...MAIN_NAV, ADMIN_NAV]);
  });
});

describe("barTier (top bar overflow into More)", () => {
  /** The bar width (rem) from which the destination at `index` sits in the bar. */
  function fitsFrom(index: number): number {
    const { link } = barTier(index);
    if (link === "") return 0;
    return Number(/^@max-\[([\d.]+)rem\]:hidden$/.exec(link)![1]);
  }

  it("keeps the first two destinations in the bar at every tablet width", () => {
    expect(barTier(0)).toEqual({ link: "", trigger: "" });
    expect(barTier(1)).toEqual({ link: "", trigger: "" });
  });

  it("moves later destinations into More from the end, all back in the bar from 1200px", () => {
    const items = frameNavItems(true);
    const widths = items.map((_, i) => fitsFrom(i));
    // Non-decreasing: a destination never returns to the bar before an earlier one.
    expect([...widths].sort((a, b) => a - b)).toEqual(widths);
    // A 1200px window has a 72rem bar (minus 3rem padding): every destination fits there.
    expect(Math.max(...widths)).toBe(72);
    expect(widths.every((w) => w >= 0 && w <= 72)).toBe(true);
  });

  it("marks More as current exactly where a destination's bar link is hidden", () => {
    for (let i = 2; i < frameNavItems(true).length; i++) {
      const { link, trigger } = barTier(i);
      // Container queries on the bar row, not viewport breakpoints (the dock narrows the bar).
      const bp = link.replace(/^@max-/, "").replace(/:hidden$/, "");
      expect(trigger).toContain(`@max-${bp}:bg-accent`);
    }
  });

  it("clamps an index past the table to the last tier", () => {
    expect(barTier(42)).toEqual(barTier(5));
  });

  it("keeps four tabs on the phone, the rest under More", () => {
    expect(PHONE_TABS).toBe(4);
    expect(
      frameNavItems(false)
        .slice(PHONE_TABS)
        .map((n) => n.key),
    ).toEqual(["settings"]);
  });
});
