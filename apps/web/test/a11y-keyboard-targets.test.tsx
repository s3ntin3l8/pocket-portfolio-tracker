import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../messages/en.json";
import { DisposalTable } from "../src/components/tax/disposal-table";
import { TaxByYear } from "../src/components/reports/tax/tax-by-year";
import { Field } from "../src/components/import-review/edit-dialog";
import { Field as StorageField } from "../src/components/admin-storage/field";
import { Input } from "../src/components/ui/input";
import { Spinner } from "../src/components/ui/spinner";
import { AssistantMarkdown } from "../src/components/assistant/assistant-markdown";
import { InstrumentLotsTable } from "../src/components/instrument-lots-table";
import { MobileIntro, type MobileSlideCopy } from "../src/components/onboarding/mobile-intro";
import { BenchmarksField } from "../src/components/settings-page/investing";
import { GlobalSearch } from "../src/components/global-search";
import { ConnectedCompactRow } from "../src/components/broker/connected-compact-row";
import { TrConnectFlow, type TrConnectClient } from "../src/components/tr-connect-flow";
import { IbkrConnectFlow, type IbkrConnectClient } from "../src/components/ibkr-connect-flow";
import {
  RecordCorporateActionForm,
  type RecordCorpActionClient,
} from "../src/components/record-corporate-action-form";
import { InstrumentPicker } from "../src/components/record-corporate-action/instrument-picker";
import { Switch } from "../src/components/ui/switch";
import type { Instrument } from "@portfolio/api-client";
import { onActivateKey, TEXT_HIT_AREA } from "../src/lib/a11y";
import { signToneClass as signTone } from "../src/lib/tone";
import type { TaxDisposalRow } from "../src/lib/server-api";

// The command palette and the benchmark form reach for the router and the API client;
// neither is available outside the app shell.
vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/",
  Link: ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));

// The disposal rows are links to the details overlay (`?lots=`), driven by the search params.
vi.mock("next/navigation", async (orig) => ({
  ...(await orig<typeof import("next/navigation")>()),
  ...(await import("./url-search-params-utils")).navigationHooks,
}));

vi.mock("@/lib/api", () => ({
  useApiClient: () => ({
    globalSearch: vi.fn().mockResolvedValue({ instruments: [], transactions: [] }),
  }),
}));

const lot = (gain: string) => ({
  acqDate: "2021-01-15",
  quantity: "1",
  buyPrice: "10",
  sellPrice: "20",
  proceeds: "20",
  gain,
  holdingDays: 100,
  longTerm: true,
});

const row = (symbol: string, gain: string): TaxDisposalRow => ({
  symbol,
  when: "2026-04-01",
  proceeds: "40",
  gain,
  tfRate: "0",
  gainAdjusted: gain,
  quantity: "2",
  cost: "20",
  avgBuyPrice: "10",
  sellPrice: "20",
  lots: [lot(gain), lot(gain)],
});

function renderTable(rows: TaxDisposalRow[], totalGain: string) {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <DisposalTable
        rows={rows}
        totalProceeds="40"
        totalGain={totalGain}
        currency="EUR"
        locale="en"
        year={2026}
        holderKey="h1"
      />
    </NextIntlClientProvider>,
  );
}

describe("onActivateKey", () => {
  it("fires on Enter and Space for the element itself, not for bubbled child keys", () => {
    const fn = vi.fn();
    render(
      <div tabIndex={0} data-testid="host" onKeyDown={onActivateKey(fn)}>
        <button>inner</button>
      </div>,
    );
    fireEvent.keyDown(screen.getByTestId("host"), { key: "Enter" });
    fireEvent.keyDown(screen.getByTestId("host"), { key: " " });
    fireEvent.keyDown(screen.getByTestId("host"), { key: "a" });
    fireEvent.keyDown(screen.getByText("inner"), { key: "Enter" });
    expect(fn).toHaveBeenCalledTimes(2);
  });
});

describe("tax disposal rows", () => {
  it("open their lots through a real link, so the keyboard reaches each sale", () => {
    renderTable([row("IWDA", "100")], "100");
    const link = screen.getByRole("link", { name: /IWDA/ });
    expect(link.closest("tr")).toContainElement(link);
    expect(link.getAttribute("href")).toMatch(/[?&]lots=h1%7EIWDA%3A2026-04-01/);
  });

  it("tones a loss red and a gain green instead of always green", () => {
    renderTable([row("GAIN", "100"), row("LOSS", "-50")], "50");
    const tones = (symbol: string) =>
      [
        ...screen.getByText(symbol).closest("tr")!.querySelectorAll("td:not([aria-hidden]) span"),
      ].at(-1)!.className;
    expect(tones("GAIN")).toContain("text-success");
    expect(tones("LOSS")).toContain("text-destructive");
    // Literal class-substring guard only: jsdom does not compile Tailwind, so this cannot see computed colour.
    expect(tones("LOSS")).not.toContain("emerald");
  });
});

describe("signTone", () => {
  it("maps sign to tone", () => {
    expect(signTone(1)).toBe("text-success");
    expect(signTone(-1)).toBe("text-destructive");
    expect(signTone(0)).toBe("");
    expect(signTone(null)).toBe("");
  });
});

describe("import-review Field", () => {
  it("associates its label with the control", () => {
    render(
      <Field label="Quantity">
        <Input defaultValue="3" />
      </Field>,
    );
    expect(screen.getByLabelText("Quantity")).toHaveValue("3");
  });
});

describe("admin storage Field", () => {
  it("ties its label to the input", () => {
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <StorageField label="Bucket" value="b" source="db" onChange={() => {}} />
      </NextIntlClientProvider>,
    );
    expect(screen.getByLabelText("Bucket")).toBeInstanceOf(HTMLInputElement);
  });
});

/**
 * jsdom has no layout engine, so a target's rendered size can only be read from the
 * Tailwind classes it declares. Tailwind's spacing scale is 0.25rem per unit
 * (`size-6` → 24px) and the app's root font size is 16px.
 */
const TAILWIND_UNIT_PX = 4;

/** The px value of one Tailwind spacing token (`6` → 24px, `1.75` → 7px). */
function tokenPx(token: string): number | null {
  // `--hit` (globals.css): the 44px control height, 2.75rem at the 16px root.
  if (token === "hit") return 44;
  const arbitrary = /^\[(\d+(?:\.\d+)?)px\]$/.exec(token);
  if (arbitrary) return Number(arbitrary[1]);
  if (!/^\d+(\.\d+)?$/.test(token)) return null;
  return Number(token) * TAILWIND_UNIT_PX;
}

/**
 * The floor the `touch-target` utility (globals.css) gives a positioned element: its
 * `::before` is `max(100%, Npx)` per axis, read from the CSS so a change to the utility is
 * caught here. The `::before` is absolute, so it only sizes against a positioned element.
 */
const TOUCH_TARGET_FLOOR = (() => {
  const css = readFileSync(path.resolve(__dirname, "../src/app/globals.css"), "utf8");
  const body = /@utility touch-target \{([\s\S]*?)\n\}/.exec(css)?.[1] ?? "";
  const floor = (prop: "width" | "height") =>
    Number(new RegExp(`\\b${prop}:\\s*max\\(100%,\\s*(\\d+)px\\)`).exec(body)?.[1] ?? 0);
  return { width: floor("width"), height: floor("height") };
})();

/** The box the element's classes give it, per axis (null when it declares none). */
function declaredBoxPx(el: Element): { width: number | null; height: number | null } {
  const classes = [...el.classList];
  const touch =
    classes.includes("touch-target") &&
    classes.some((c) => c === "relative" || c === "absolute" || c === "fixed");
  const size = classes.find((c) => c.startsWith("size-"));
  const axis = (a: "h" | "w"): number | null => {
    const exact = classes.find((c) => c.startsWith(`${a}-`));
    const min = classes.find((c) => c.startsWith(`min-${a}-`));
    const exactPx = size
      ? tokenPx(size.slice("size-".length))
      : exact
        ? tokenPx(exact.slice(a.length + 1))
        : null;
    const minPx = min ? tokenPx(min.slice(`min-${a}-`.length)) : null;
    const floorPx = touch ? TOUCH_TARGET_FLOOR[a === "h" ? "height" : "width"] : 0;
    const px = Math.max(exactPx ?? 0, minPx ?? 0, floorPx);
    return px > 0 ? px : null;
  };
  return { width: axis("w"), height: axis("h") };
}

/** Every rendered table must carry an accessible name (audit R4-D5). */
function expectTablesNamed(container: HTMLElement) {
  const tables = [...container.querySelectorAll("table")];
  expect(tables.length).toBeGreaterThan(0);
  for (const table of tables) {
    const name = table.getAttribute("aria-label") ?? table.querySelector("caption")?.textContent;
    expect((name ?? "").trim()).not.toBe("");
  }
}

describe("target size (WCAG 2.5.8)", () => {
  it("gives every onboarding slide dot a 44x44 hit area", () => {
    const slides: MobileSlideCopy[] = [
      { h: "Net worth", s: "One number", kind: "card", bullets: [] },
      { h: "Holders", s: "Everyone", kind: "glyph", bullets: [] },
      { h: "Tax", s: "German and Indonesian", kind: "glyph", bullets: [] },
      { h: "Data", s: "Screenshots, CSV, PDF", kind: "glyph", bullets: [] },
    ];
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <MobileIntro
          copy={{
            skip: "Skip",
            getStarted: "Get started",
            haveAccount: "I already have an account",
            netWorthLabel: "Net worth",
            netWorthValue: "EUR 1,234",
            netWorthPill: "Live",
            slides,
          }}
          slide={0}
          onGoToSlide={() => {}}
          onEnter={() => {}}
        />
      </NextIntlClientProvider>,
    );
    const dots = screen.getAllByRole("button", { name: /go to slide/i });
    expect(dots).toHaveLength(slides.length);
    for (const dot of dots) expectHit(dot);
  });

  it("gives the on/off switch a 44x44 hit area around its 20x36 track (#1471)", () => {
    expect(TOUCH_TARGET_FLOOR).toEqual({ width: 44, height: 44 });
    render(<Switch aria-label="On" className="focus-visible:outline-none" />);
    const sw = screen.getByRole("switch", { name: "On" });
    expect(sw).toHaveClass("h-5", "w-9");
    expectHit(sw);
  });

  it("does not count touch-target on an unpositioned element", () => {
    const el = document.createElement("button");
    el.className = "touch-target h-5 w-9";
    expect(declaredBoxPx(el)).toEqual({ width: 36, height: 20 });
  });

  it("gives the remove-benchmark button a 24x24 hit area", () => {
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <BenchmarksField symbols={[{ symbol: "^GSPC", displayName: "S&P 500", displayOrder: 0 }]} />
      </NextIntlClientProvider>,
    );
    const remove = screen.getByRole("button", {
      name: `${messages.Settings.removeBenchmark} S&P 500`,
    });
    const box = declaredBoxPx(remove);
    expect(box.width).toBeGreaterThanOrEqual(24);
    expect(box.height).toBeGreaterThanOrEqual(24);
  });
});

/** DESIGN.md: every interactive control is at least 44px tall, on desktop too (#1379). */
/**
 * A one-line `text-body-sm` (19px line) control whose hit area is an invisible `::before`
 * extending `before:-inset-y-[Npx]` above and below it (`TEXT_HIT_AREA`): 19 + 2N px tall.
 */
function expectTextHit(el: Element) {
  for (const c of TEXT_HIT_AREA.split(" ")) expect(el).toHaveClass(c);
  expect(el).toHaveClass("text-body-sm");
  const inset = /before:-inset-y-\[(\d+)px\]/.exec(TEXT_HIT_AREA);
  expect(19 + 2 * Number(inset?.[1] ?? 0)).toBeGreaterThanOrEqual(44);
}

function expectHit(el: Element, axes: ("height" | "width")[] = ["height", "width"]) {
  const box = declaredBoxPx(el);
  for (const axis of axes) expect(box[axis] ?? 0).toBeGreaterThanOrEqual(44);
}

const SEARCH_HIT: Instrument = {
  id: "i1",
  isin: null,
  wkn: null,
  symbol: "ACME",
  market: "XETRA",
  assetClass: "etf",
  unit: "shares",
  currency: "EUR",
  name: "Acme World",
};

describe("44px hit areas (#1379)", () => {
  // Full-width rows and text buttons: the height is the hit area; the width is the row or label.
  const tall = ["height"] as ("height" | "width")[];

  it("gives the compact broker row's Details summary a 44px hit area", () => {
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <ConnectedCompactRow
          lastSyncAt={null}
          syncLabel="Sync now"
          onSync={() => {}}
          busy={false}
          menuItems={[]}
          details={<p>details</p>}
        />
      </NextIntlClientProvider>,
    );
    const summary = screen.getByText(messages.BrokerConnection.details);
    expect(summary.tagName).toBe("SUMMARY");
    expectTextHit(summary);
  });

  it("gives the Trade Republic text buttons a 44px hit area", () => {
    const client = {} as TrConnectClient;
    const base = {
      portfolioId: null,
      lastSyncAt: null,
      lastError: null,
      lastReconciliation: null,
      syncing: false,
      autoBookSynced: false,
    };
    const { unmount } = render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <TrConnectFlow
          client={client}
          portfolioId="p1"
          cashCounted={false}
          initial={{ ...base, status: "disconnected" }}
        />
      </NextIntlClientProvider>,
    );
    const advanced = screen.getByRole("button", { name: messages.TradeRepublic.advanced });
    expectTextHit(advanced);
    // On a touch screen the button's own box is 44px tall, not only its hit area.
    expect(advanced).toHaveClass("pointer-coarse:inline-flex", "pointer-coarse:min-h-hit");
    unmount();

    const expired = render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <TrConnectFlow
          client={client}
          portfolioId="p1"
          cashCounted={false}
          initial={{ ...base, portfolioId: "p1", status: "expired" }}
        />
      </NextIntlClientProvider>,
    );
    const otherCredentials = screen.getByRole("button", {
      name: messages.TradeRepublic.useOtherCredentials,
    });
    expectTextHit(otherCredentials);
    expect(otherCredentials).toHaveClass("pointer-coarse:inline-flex", "pointer-coarse:min-h-hit");
    expired.unmount();

    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <TrConnectFlow
          client={client}
          portfolioId="p1"
          cashCounted={false}
          initial={{ ...base, portfolioId: "p1", status: "connected" }}
        />
      </NextIntlClientProvider>,
    );
    expectTextHit(screen.getByRole("button", { name: messages.TradeRepublic.reprocess.action }));
    expectTextHit(screen.getByRole("button", { name: messages.TradeRepublic.reimport.action }));
  });

  it("gives the Interactive Brokers re-import text button a 44px hit area", () => {
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <IbkrConnectFlow
          client={{} as IbkrConnectClient}
          portfolioId="p1"
          initial={{
            status: "connected",
            portfolioId: "p1",
            flexAccountId: null,
            lastSyncAt: null,
            lastError: null,
            lastReconciliation: null,
            syncing: false,
            autoBookSynced: false,
          }}
        />
      </NextIntlClientProvider>,
    );
    expectTextHit(
      screen.getByRole("button", { name: messages.InteractiveBrokers.reimport.action }),
    );
  });

  it("gives the corporate-action search result rows a 44px hit area", async () => {
    const client: RecordCorpActionClient = {
      searchInstruments: vi.fn(async () => [SEARCH_HIT]),
      lookupInstruments: vi.fn(async () => [
        {
          symbol: "NEWCO",
          name: "Newco",
          market: "XETRA",
          assetClass: "equity",
          currency: "EUR",
          source: "test",
        },
      ]),
      createCorporateAction: vi.fn(),
      createMerger: vi.fn(),
    } as unknown as RecordCorpActionClient;
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <RecordCorporateActionForm
          client={client}
          onPortfolioChange={() => {}}
          onSuccess={() => {}}
          isAdmin
        />
      </NextIntlClientProvider>,
    );
    fireEvent.change(screen.getByLabelText(messages.CorpAction.search), {
      target: { value: "acme" },
    });
    expectHit(await screen.findByRole("button", { name: /ACME/ }), tall);
    expectHit(await screen.findByRole("button", { name: /NEWCO/ }, { timeout: 3000 }), tall);
  });

  it("gives the instrument picker's result rows a 44px hit area", async () => {
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <InstrumentPicker
          label="From"
          placeholder="Search"
          selected={null}
          onSelect={() => {}}
          search={async () => [SEARCH_HIT]}
        />
      </NextIntlClientProvider>,
    );
    fireEvent.change(screen.getByLabelText("From"), { target: { value: "acme" } });
    const list = await screen.findByRole("list");
    expectHit(within(list).getByRole("button", { name: /ACME/ }), tall);
  });
});

describe("table names", () => {
  it("names the German disposals table", () => {
    const { container } = render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <DisposalTable
          rows={[row("IWDA", "100")]}
          totalProceeds="40"
          totalGain="100"
          currency="EUR"
          locale="en"
          year={2026}
          holderKey="h1"
        />
      </NextIntlClientProvider>,
    );
    expectTablesNamed(container);
    expect(container.querySelector("table")?.getAttribute("aria-label")).toBe(
      messages.Tax.disposals.title,
    );
  });

  it("names the per-year tax table", () => {
    const { container } = render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <TaxByYear
          ledger={{
            currency: "EUR",
            regime: "DE",
            years: [
              {
                year: 2026,
                ytd: true,
                netContributed: "0",
                income: {
                  net: "150",
                  taxWithheld: "18",
                  gross: "168",
                  payments: 2,
                  cashInterest: "0",
                  expectedRestOfYear: null,
                },
                realizedGains: "240",
                fees: {
                  order: "0",
                  savingsPlan: "0",
                  account: "0",
                  financing: "0",
                  other: "0",
                  total: "0",
                },
                tax: {
                  estimated: "0.00",
                  allowanceUsed: "408.00",
                  unavailable: null,
                  partial: false,
                },
                netWorthYearEnd: null,
                netWorthYearStart: null,
                gain: null,
                twr: null,
                xirr: null,
              },
            ],
            basis: {
              costBasisMode: "purchase_price",
              realizedMethod: "average",
              currentSettings: true,
            },
            fxMissingCurrencies: [],
          }}
        />
      </NextIntlClientProvider>,
    );
    expectTablesNamed(container);
    expect(container.querySelector("table")?.getAttribute("aria-label")).toBe(
      messages.Tax.ledger.title,
    );
  });

  it("names the open-lots table", () => {
    const { container } = render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <InstrumentLotsTable
          lots={[{ acqDate: "2024-01-15", qty: "50", unitCost: "9500", cost: "475000" }]}
          currency="IDR"
        />
      </NextIntlClientProvider>,
    );
    // An ARIA table (one DOM for the column and the two-line layouts), named like the rest.
    expect(container.querySelector('[role="table"]')?.getAttribute("aria-label")).toBe(
      messages.Instrument.openLots,
    );
  });

  it("names the table in the assistant's answer", () => {
    const { container } = render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <AssistantMarkdown text={"| A | B |\n|---|---|\n| 1 | 2 |"} />
      </NextIntlClientProvider>,
    );
    expectTablesNamed(container);
    expect(container.querySelector("table")?.getAttribute("aria-label")).toBe(messages.A11y.table);
  });
});

describe("spinner", () => {
  it("announces itself as a status region with an accessible name", () => {
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <Spinner />
      </NextIntlClientProvider>,
    );
    expect(screen.getByRole("status")).toHaveAccessibleName(messages.A11y.loading);
  });

  it("names itself from the catalogue", () => {
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <Spinner />
      </NextIntlClientProvider>,
    );
    expect(screen.getByRole("status")).toHaveAccessibleName(messages.A11y.loading);
  });
});

describe("command palette", () => {
  it("names the input independently of its placeholder", () => {
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <GlobalSearch />
      </NextIntlClientProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: messages.Search.triggerLabel }));
    const input = screen.getByRole("combobox");
    expect(input).toHaveAttribute("aria-label", messages.Search.inputLabel);
    expect(input.getAttribute("aria-label")).not.toBe(input.getAttribute("placeholder"));
  });
});
