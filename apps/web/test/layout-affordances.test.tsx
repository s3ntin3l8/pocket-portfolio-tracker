import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../messages/en.json";
import { ResponsiveMoney } from "../src/components/ui/responsive-money";
import {
  Table,
  TableHeader,
  TableHead,
  TableRow,
  TABLE_VALUE,
  TABLE_VALUE_STRONG,
} from "../src/components/ui/table";
import { DesktopTable } from "../src/components/transactions-table/desktop";
import { MobileView } from "../src/components/transactions-table/mobile";
import type { TxRow } from "../src/components/transactions-table/types";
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

  it("the app shell's <main> reserves enough bottom padding to clear the bottom bar", () => {
    // The phone bottom bar is 4rem tall (0.25rem + a 3.5rem cell + 0.25rem) plus
    // --nav-safe-bottom; <main> reserves 5.5rem plus the same, so no list needs its own inset.
    // The add button lives in the bar (no floating button above it).
    const shell = src("src/components/app-shell.tsx");
    expect(shell).toContain("pb-[calc(var(--nav-safe-bottom)+5.5rem)]");
    const bar = src("src/components/bottom-nav.tsx");
    expect(bar).toContain("pt-1 pb-[calc(0.25rem+var(--nav-safe-bottom))]");
    expect(bar).toContain("min-h-14");
    expect(src("src/components/add-transaction-menu.tsx")).not.toContain("fixed bottom-");
  });
});

describe("bottom bar safe-area share (#1559)", () => {
  it("defines the token as the inset less 0.75rem, never negative", () => {
    expect(src("src/app/globals.css")).toContain(
      "--nav-safe-bottom: max(0px, calc(env(safe-area-inset-bottom) - 0.75rem));",
    );
  });

  it("the bar and everything sitting on it use the same token", () => {
    const uses: [string, string][] = [
      ["src/components/bottom-nav.tsx", "pb-[calc(0.25rem+var(--nav-safe-bottom))]"],
      ["src/components/app-shell.tsx", "pb-[calc(var(--nav-safe-bottom)+5.5rem)]"],
      ["src/components/import-review.tsx", "bottom-[calc(4.0625rem+var(--nav-safe-bottom))]"],
      ["src/app/globals.css", "--toast-offset-bottom: calc(var(--nav-safe-bottom) + 4.75rem);"],
      [
        "src/app/[locale]/(app)/layout.tsx",
        'mobileOffset={{ bottom: "calc(var(--nav-safe-bottom) + 4.75rem)" }}',
      ],
    ];
    for (const [file, expected] of uses) expect(src(file), file).toContain(expected);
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

  it("keeps toasts clear of the phone bottom bar up to 760px, not just sonner's 600px", () => {
    const css = src("src/app/globals.css");
    expect(css).toMatch(/--toast-offset-bottom:\s*24px/);
    expect(css).toMatch(
      /@media \(width < 47\.5rem\)\s*\{\s*:root\s*\{\s*--toast-offset-bottom:\s*calc\(var\(--nav-safe-bottom\) \+ 4\.75rem\)/,
    );
    expect(src("src/app/[locale]/(app)/layout.tsx")).toContain(
      'offset={{ bottom: "var(--toast-offset-bottom)" }}',
    );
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
    "src/components/reports/documents/documents-ledger.tsx",
    "src/app/[locale]/(app)/reports/documents/loading.tsx",
  ];
  it("tables and their mobile lists switch at lg, not md", () => {
    for (const f of files) {
      const code = src(f);
      // The back-button skeletons legitimately use md:hidden; only the table/list switch matters.
      expect(code, f).not.toMatch(/md:block|(?:space-y-[\d.]+|divide-line) md:hidden/);
    }
  });
  it("the tax tables restack on a phone instead of scrolling sideways", () => {
    for (const f of [
      "dividends-table",
      "id-income-table",
      "disposals-table-de",
      "sales-table-id",
      "year-table",
    ]) {
      const code = src(`src/components/tax/${f}.tsx`);
      expect(code, f).toContain("<TaxTable");
      expect(code, f).not.toMatch(/min-w-\[\d+px\]/);
    }
  });
});

describe("a long instrument symbol in Activity's phone rows (#1575)", () => {
  function row(symbol: string) {
    const tx = {
      id: "t1",
      portfolioId: "p1",
      instrumentId: "i1",
      type: "savings_plan",
      quantity: "1",
      price: "1500",
      currency: "IDR",
      fees: "0",
      executedAt: "2026-09-01T10:00:00Z",
      instrument: { symbol, name: symbol, displayName: symbol },
    } as unknown as TxRow;
    const { container } = wrap(
      <MobileView
        rows={[tx]}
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
    const part = (name: string) => container.querySelector(`[data-part="${name}"]`)!;
    return { type: part("type"), symbol: part("symbol"), amount: part("amount") };
  }

  it.each([11, 30])("truncates a %i-character symbol and keeps the type label whole", (length) => {
    const long = "X".repeat(length);
    const parts = row(long);
    expect(parts.symbol).toHaveClass("min-w-0", "truncate");
    expect(parts.symbol).not.toHaveClass("shrink-0");
    expect(parts.symbol).toHaveAttribute("title", long);
    expect(parts.symbol).toHaveTextContent(long);
    expect(parts.type).toHaveClass("shrink-0");
    // Capped at the row: a label wider than the space left must not reach the amount.
    expect(parts.type).toHaveClass("max-w-full");
    expect(parts.amount).toHaveClass("shrink-0", "whitespace-nowrap");
  });

  it.each(["VWCE", "X".repeat(10)])("shows %s whole and lets the type label give way", (short) => {
    const parts = row(short);
    expect(parts.symbol).toHaveClass("shrink-0", "whitespace-nowrap");
    expect(parts.symbol).not.toHaveClass("truncate");
    expect(parts.symbol).not.toHaveAttribute("title");
    expect(parts.type).toHaveClass("min-w-0", "truncate");
    expect(parts.type).not.toHaveClass("shrink-0");
  });
});

describe("a long instrument symbol in Activity's desktop table (#1575)", () => {
  function row(symbol: string) {
    const tx = {
      id: "t1",
      portfolioId: "p1",
      instrumentId: "i1",
      type: "savings_plan",
      quantity: "1",
      price: "1500",
      fees: "0",
      currency: "IDR",
      executedAt: "2026-09-01T10:00:00Z",
      instrument: { symbol, name: "A fund", displayName: "A fund" },
    } as unknown as TxRow;
    const noop = () => {};
    const { getByRole } = wrap(
      <DesktopTable
        rows={[tx]}
        monthFmt={new Intl.DateTimeFormat("en", { month: "long", year: "numeric" })}
        groupByMonth={false}
        colSpan={8}
        showPortfolio={false}
        selectionMode={false}
        selected={new Set()}
        anomalyByTxId={new Map()}
        sortKey={null}
        sortDir="desc"
        onToggleSort={noop}
        longPressHandlers={() => ({
          onPointerDown: noop,
          onPointerUp: noop,
          onPointerLeave: noop,
          onPointerMove: noop,
        })}
        onRowActivate={noop}
        onToggle={noop}
        onToggleAll={noop}
        selectState={false}
        hasActiveFilter={false}
        showEmpty={false}
      />,
    );
    const label = getByRole("link", { name: symbol }).parentElement!;
    return { label, column: label.parentElement!.parentElement!.parentElement! };
  }

  it("keeps a long symbol from setting the column width", () => {
    const long = "X".repeat(40);
    const { label, column } = row(long);
    expect(label).toHaveClass("truncate");
    expect(label).toHaveAttribute("title", long);
    expect(column).toHaveClass("min-w-48", "flex-1");
    expect(column.firstElementChild).toHaveClass("w-0", "min-w-full");
  });

  it("leaves a ticker row as it was", () => {
    const { label, column } = row("VWCE");
    expect(label).not.toHaveAttribute("title");
    expect(column).toHaveClass("min-w-0");
    expect(column).not.toHaveClass("flex-1");
  });
});
