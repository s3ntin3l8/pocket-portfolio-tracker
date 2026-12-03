import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../messages/en.json";
import { ResponsiveMoney } from "../src/components/ui/responsive-money";
import { TwoStatFooter } from "../src/components/reports/two-stat-footer";
import {
  Table,
  TableHeader,
  TableHead,
  TableRow,
  TABLE_VALUE,
  TABLE_VALUE_STRONG,
} from "../src/components/ui/table";
import { MobileView } from "../src/components/transactions-table/mobile";
import { HoldingsTable } from "../src/components/holdings-table";
import { TOOLBAR_FILTERS } from "../src/components/table-toolbar";
import { authViaKey } from "../src/lib/auth-label";

vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));

const src = (rel: string) => readFileSync(resolve(__dirname, "..", rel), "utf8");

function wrap(ui: React.ReactNode) {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      {ui}
    </NextIntlClientProvider>,
  );
}

describe("money never truncates (audit G5)", () => {
  it("ResponsiveMoney shows the compact form below sm and the full form from sm up", () => {
    const { container } = render(<ResponsiveMoney full="€1,234,567.89" compact="€1.2M" />);
    const compact = container.querySelector('[data-money="compact"]')!;
    const full = container.querySelector('[data-money="full"]')!;
    expect(compact).toHaveTextContent("€1.2M");
    expect(compact.className).toContain("sm:hidden");
    expect(full).toHaveTextContent("€1,234,567.89");
    expect(full.className).toContain("hidden");
    expect(full.className).toContain("sm:inline");
    // Screen readers get the full-precision figure exactly once.
    expect(container.querySelector(".sr-only")).toHaveTextContent("€1,234,567.89");
    expect(container.firstElementChild!.className).toContain("whitespace-nowrap");
    expect(container.innerHTML).not.toContain("truncate");
  });

  it("ResponsiveMoney renders a single nowrap span when there is no distinct compact form", () => {
    const { container } = render(<ResponsiveMoney full="€12.00" />);
    expect(container.querySelectorAll("span")).toHaveLength(1);
    expect(container.firstElementChild!.className).toContain("whitespace-nowrap");
  });

  it("the report footer never ellipsizes a value and lets its label wrap", () => {
    const { getByText } = wrap(
      <TwoStatFooter
        metrics={[{ label: "Realized all-time", value: "€570.4K" }]}
        openLabel="Open"
      />,
    );
    const value = getByText("€570.4K");
    expect(value.className).toContain("whitespace-nowrap");
    expect(value.className).not.toContain("truncate");
    expect(getByText("Realized all-time").className).not.toContain("truncate");
  });

  it("table money cells are nowrap", () => {
    expect(TABLE_VALUE).toContain("whitespace-nowrap");
    expect(TABLE_VALUE_STRONG).toContain("whitespace-nowrap");
  });
});

describe("tables never clip silently (audit G5)", () => {
  it("edgeAffordance opts a table into the scroll-shadow wrapper and pinned first column", () => {
    const { container } = render(
      <Table caption="Test table" edgeAffordance>
        <tbody />
      </Table>,
    );
    expect(container.firstElementChild!.className).toContain("scroll-shadow-x");
    expect(container.querySelector("table")!.className).toContain("sticky-first-col");
  });

  it("defines the shadow, sticky-column utilities in globals.css", () => {
    const css = src("src/app/globals.css");
    expect(css).toMatch(/@utility scroll-shadow-x/);
    expect(css).toMatch(/@utility sticky-first-col/);
  });

  it("the Holdings filter chips take the remaining row width instead of running under search", () => {
    expect(TOOLBAR_FILTERS).toContain("md:flex-1");
    expect(TOOLBAR_FILTERS).toContain("md:flex-wrap");
    expect(TOOLBAR_FILTERS).toContain("scroll-shadow-x");
  });
});

describe("list/table breakpoint and bottom-bar clearance (audit G5)", () => {
  it("Activity's list switches to the table by its own box width (1104px), not the window", () => {
    const { container } = wrap(
      <MobileView
        rows={[]}
        monthFmt={new Intl.DateTimeFormat("en", { month: "long", year: "numeric" })}
        groupByMonth
        showPortfolio={false}
        selectionMode={false}
        selected={new Set()}
        anomalyByTxId={new Map()}
        longPressHandlers={() => ({
          onPointerDown: () => {},
          onPointerUp: () => {},
          onPointerLeave: () => {},
          onPointerMove: () => {},
        })}
        onRowActivate={() => {}}
        hasActiveFilter={false}
        showEmpty={false}
      />,
    );
    const list = container.firstElementChild!;
    // A container query: the docked assistant narrows the page without changing the window.
    expect(list.className).toContain("@min-[69rem]:hidden");
    expect(src("src/components/transactions-table/desktop.tsx")).toContain(
      "hidden @min-[69rem]:block",
    );
  });

  it("Holdings' list shows below lg; the six-column table only shows from lg", () => {
    const { container } = wrap(<HoldingsTable rows={[]} currency="EUR" cash={{ EUR: "10" }} />);
    expect(container.querySelector(".lg\\:hidden")).not.toBeNull();
    const tableWrap = container.querySelector(".scroll-shadow-x")!.parentElement!;
    expect(tableWrap.className).toContain("hidden");
    expect(tableWrap.className).toContain("lg:block");
  });

  it("the app shell's <main> reserves enough bottom padding to clear the bottom bar", () => {
    // The phone bottom bar is 4rem tall (0.25rem + a 3.5rem cell + 0.25rem) plus the
    // safe-area inset; <main> reserves 5.5rem plus the inset, so no list needs its own inset.
    // The add button lives in the bar (no floating button above it).
    const shell = src("src/components/app-shell.tsx");
    expect(shell).toContain("pb-[calc(env(safe-area-inset-bottom)+5.5rem)]");
    const bar = src("src/components/bottom-nav.tsx");
    expect(bar).toContain("pt-1 pb-[calc(0.25rem+env(safe-area-inset-bottom))]");
    expect(bar).toContain("min-h-14");
    expect(src("src/components/add-transaction-menu.tsx")).not.toContain("fixed bottom-");
  });
});

describe("auth label (audit G8)", () => {
  it("prefers the dev-bypass label, then local, then OIDC", () => {
    expect(authViaKey("oidc|abc", true)).toBe("authViaDev");
    expect(authViaKey("local|abc", true)).toBe("authViaDev");
    expect(authViaKey("local|abc", false)).toBe("authViaLocal");
    expect(authViaKey("abc", false)).toBe("authVia");
    expect(authViaKey(undefined, false)).toBe("authVia");
  });
});

describe("Table stickyHeader", () => {
  const sticky = (
    <Table caption="Test table" stickyHeader>
      <TableHeader>
        <TableRow>
          <TableHead>A</TableHead>
        </TableRow>
      </TableHeader>
    </Table>
  );

  it("clips instead of scrolling while the table fits, so the header can stick under the topbar", () => {
    const { container } = render(sticky);
    const wrapper = container.firstElementChild as HTMLElement;
    expect(wrapper.className).toContain("overflow-x-clip");
    expect(wrapper.className).not.toContain("overflow-x-auto");
    expect(container.querySelector("table")!.className).toContain("top-(--topbar-h)");
  });

  it("falls back to a scrolling wrapper when the table is wider than its column", () => {
    const widths = vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(900);
    const client = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(400);
    try {
      const { container } = render(sticky);
      const wrapper = container.firstElementChild as HTMLElement;
      expect(wrapper.className).toContain("scroll-shadow-x");
      expect(wrapper.className).not.toContain("overflow-x-clip");
    } finally {
      widths.mockRestore();
      client.mockRestore();
    }
  });

  it("reports when the header starts pinning", () => {
    const onStickyChange = vi.fn();
    render(
      <Table caption="Test table" stickyHeader onStickyChange={onStickyChange}>
        <TableHeader>
          <TableRow>
            <TableHead>A</TableHead>
          </TableRow>
        </TableHeader>
      </Table>,
    );
    expect(onStickyChange).toHaveBeenLastCalledWith(true);
  });

  it("keeps the scrolling wrapper by default", () => {
    const { container } = render(<Table caption="Test table" />);
    expect((container.firstElementChild as HTMLElement).className).toContain("overflow-x-auto");
  });

  it("defines the topbar height token", () => {
    expect(src("src/app/globals.css")).toContain("--topbar-h:");
  });

  it("is opted into by the Activity and Trades desktop tables", () => {
    expect(src("src/components/transactions-table/desktop.tsx")).toMatch(/<Table\s+stickyHeader/);
    expect(src("src/components/trades-table.tsx")).toContain("<Table stickyHeader");
  });
});

describe("table layout switch", () => {
  const files = [
    "src/components/instrument-lots-table.tsx",
    "src/components/import-review/table.tsx",
    "src/components/import-review/mobile.tsx",
    "src/components/import-history.tsx",
    "src/components/corporate-actions-manager.tsx",
    "src/components/tax-reports-inbox.tsx",
    "src/app/[locale]/(app)/reports/documents/loading.tsx",
  ];
  it("tables and their mobile lists switch at lg, not md", () => {
    for (const f of files) {
      const code = src(f);
      // The back-button skeletons legitimately use md:hidden; only the table/list switch matters.
      expect(code, f).not.toMatch(/md:block|(?:space-y-[\d.]+|divide-line) md:hidden/);
    }
  });
  it("the tax tables opt into the horizontal-scroll affordance", () => {
    for (const f of [
      "dividends-table",
      "id-income-table",
      "disposals-table-de",
      "sales-table-id",
      "year-table",
    ]) {
      const code = src(`src/components/tax/${f}.tsx`);
      expect(code, f).toContain("edgeAffordance");
    }
  });
});
