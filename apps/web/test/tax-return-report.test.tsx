import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { YearLedger } from "@portfolio/api-client";
import messages from "../messages/en.json";
import idMessages from "../messages/id.json";
import { followHistory } from "./url-search-params-utils";
import { taxEntry } from "./tax-return-fixtures";

vi.mock("next/navigation", async (orig) => ({
  ...(await orig<typeof import("next/navigation")>()),
  ...(await import("./url-search-params-utils")).navigationHooks,
}));
vi.mock("@/i18n/navigation", async () => ({
  usePathname: () => window.location.pathname.replace(/^\/(en|id)/, "") || "/",
  Link: ({
    href,
    children,
    scroll: _scroll,
    ...rest
  }: { href: string; children: React.ReactNode; scroll?: boolean } & Record<string, unknown>) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
const copyToClipboard = vi.fn(async (_text: string) => true);
vi.mock("@/lib/copy", () => ({ copyToClipboard: (t: string) => copyToClipboard(t) }));

import {
  CopyFigureButton,
  COPIED_MS,
} from "../src/components/reports/tax-return/copy-figure-button";
import { KapLead } from "../src/components/reports/tax-return/kap-lead";
import {
  EstimateVsWithheld,
  IncomeByKind,
  TaxReturnSide,
  signedTaxMoney,
} from "../src/components/reports/tax-return/tax-return-boxes";
import { TaxReturnPrintSheets } from "../src/components/reports/tax-return/tax-return-print";
import {
  PrintPreviewBar,
  TaxReturnActions,
} from "../src/components/reports/tax-return/tax-return-actions";
import {
  TaxHolderPane,
  TaxHolderSwitch,
  TaxHolderTabs,
} from "../src/components/tax/tax-holder-tabs";
import { TaxByYear } from "../src/components/reports/tax/tax-by-year";

const tr = messages.TaxReturn;

function wrap(ui: React.ReactNode, locale: "en" | "id" = "en") {
  return render(
    <NextIntlClientProvider locale={locale} messages={locale === "en" ? messages : idMessages}>
      {ui}
    </NextIntlClientProvider>,
  );
}

let stop: () => void;
beforeEach(() => {
  stop = followHistory("/en/tax/return?scope=all&year=2025");
  copyToClipboard.mockClear();
});
afterEach(() => stop());

const instruments = { "fund-1": { symbol: "FND1", name: "Fund one" } };

describe("KapLead", () => {
  it("lists the form's lines in its groups, with the form label and the API amount", () => {
    wrap(
      <KapLead
        entry={taxEntry()}
        name="Person A"
        holderKey="h1"
        showName={false}
        instruments={instruments}
      />,
    );
    expect(screen.getByText("For Anlage KAP · 2025")).toBeInTheDocument();
    expect(screen.getByText(/Person A · every depot · in EUR/)).toBeInTheDocument();
    for (const g of Object.values(tr.groups)) expect(screen.getByText(g)).toBeInTheDocument();
    const row = document.querySelector('[data-kap-line="capitalIncome"]')!;
    expect(within(row as HTMLElement).getByText("Capital income")).toBeInTheDocument();
    expect(within(row as HTMLElement).getByText("Kapitalerträge")).toBeInTheDocument();
    expect(within(row as HTMLElement).getByText("€940.22")).toBeInTheDocument();
    // A line whose meaning is the form's own label says so instead of repeating it.
    const kest = document.querySelector('[data-kap-line="kapitalertragsteuer"]') as HTMLElement;
    expect(within(kest).getByText(tr.sameOnForm)).toBeInTheDocument();
    expect(document.querySelectorAll("[data-kap-line]")).toHaveLength(9);
  });

  it("keeps the bank-credited foreign tax as Not known, with the reason", () => {
    wrap(<KapLead entry={taxEntry()} name="" holderKey="h1" showName={false} instruments={{}} />);
    const row = screen.getByTestId("kap-bank-credited");
    expect(row).toHaveTextContent(messages.Tax.drill.bankCredited);
    expect(row).toHaveTextContent("Not known");
    expect(row).toHaveTextContent(tr.bankCreditedWhy);
    expect(screen.getByText(/This person · every depot/)).toBeInTheDocument();
  });

  it("opens how a line is built in the overlay, from the summary's own parts", async () => {
    wrap(
      <KapLead
        entry={taxEntry()}
        name="Person A"
        holderKey="h1"
        showName
        instruments={instruments}
      />,
    );
    fireEvent.click(screen.getByRole("link", { name: "How this is built: Capital income" }));
    expect(new URLSearchParams(window.location.search).get("how")).toBe("h1~capitalIncome");
    const dialog = await screen.findByRole("dialog", { name: "Capital income" });
    expect(dialog).toHaveTextContent("Person A · 2025 · Kapitalerträge");
    // The figure can be copied from the overlay too.
    expect(within(dialog).getByRole("button", { name: "Copy Capital income" })).toBeInTheDocument();
    expect(within(dialog).getByText(tr.howParts.generalGains)).toBeInTheDocument();
    expect(within(dialog).getByText("€140.00")).toBeInTheDocument();
    expect(within(dialog).getByText("€200.00 before Teilfreistellung")).toBeInTheDocument();
    expect(within(dialog).getByText(tr.howParts.vorabEstimatedSub)).toBeInTheDocument();
    // Teilfreistellung per instrument: the looked-up symbol, or "not found".
    expect(within(dialog).getByText("FND1 · 30%")).toBeInTheDocument();
    expect(within(dialog).getByText("sales €60.00 · income €15.00")).toBeInTheDocument();
    expect(within(dialog).getByText(`${tr.howParts.unknownInstrument} · 30%`)).toBeInTheDocument();
    expect(within(dialog).getByText("Teilfreistellung in total: €81.00")).toBeInTheDocument();
  });

  it("lists Teilfreistellung per instrument by symbol, unresolved last, whatever the API order", async () => {
    const entry = taxEntry();
    const base = entry.summary.partialExemption.byInstrument[0]!;
    // API order is by instrument id: the unresolved one and FND1 come before ABC here.
    entry.summary.partialExemption.byInstrument = [
      { ...base, instrumentId: "a-unknown" },
      { ...base, instrumentId: "fund-1" },
      { ...base, instrumentId: "fund-3" },
    ];
    window.history.replaceState(null, "", "/en/tax/return?how=h1~capitalIncome");
    wrap(
      <KapLead
        entry={entry}
        name=""
        holderKey="h1"
        showName={false}
        instruments={{ ...instruments, "fund-3": { symbol: "ABC", name: "Fund three" } }}
      />,
    );
    const dialog = await screen.findByRole("dialog");
    const section = within(dialog).getByRole("region", { name: tr.howParts.peTitle });
    const labels = within(section)
      .getAllByText(/ · 30%$/)
      .map((el) => el.textContent);
    expect(labels).toEqual(["ABC · 30%", "FND1 · 30%", `${tr.howParts.unknownInstrument} · 30%`]);
  });

  it.each([
    ["stockGains", tr.howParts.notes.stockGains],
    ["lossesExcludingStocks", tr.howParts.notes.lossesExcludingStocks],
    ["stockLosses", tr.howParts.notes.stockLosses],
    ["allowanceUsed", "after €12.00 carried forward"],
    ["solidaritaetszuschlag", "3 of 6 transactions have a tax breakdown"],
    ["foreignTaxCreditable", tr.howParts.foreignCreditableSub],
  ])("explains %s", async (line, text) => {
    window.history.replaceState(null, "", `/en/tax/return?how=h1~${line}`);
    wrap(<KapLead entry={taxEntry()} name="" holderKey="h1" showName={false} instruments={{}} />);
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent(text);
  });

  it("keeps another person's line, or an unknown line, closed", () => {
    window.history.replaceState(null, "", "/en/tax/return?how=h2~capitalIncome");
    wrap(<KapLead entry={taxEntry()} name="" holderKey="h1" showName={false} instruments={{}} />);
    expect(screen.queryByRole("dialog")).toBeNull();
    act(() => window.history.replaceState(null, "", "/en/tax/return?how=h1~nope"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("CopyFigureButton", () => {
  it("copies the form amount and says Copied for a moment, without a toast", async () => {
    vi.useFakeTimers();
    try {
      wrap(<CopyFigureButton value="940,22" label="Capital income" />);
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Copy Capital income" }));
      });
      expect(copyToClipboard).toHaveBeenCalledWith("940,22");
      expect(screen.getByRole("button", { name: "Copied" })).toBeInTheDocument();
      expect(screen.getByRole("status")).toHaveTextContent("Copied");
      act(() => vi.advanceTimersByTime(COPIED_MS));
      expect(screen.getByRole("button", { name: "Copy Capital income" })).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("stays as it was when the copy fails", async () => {
    copyToClipboard.mockResolvedValueOnce(false);
    wrap(<CopyFigureButton value="1" label="X" />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Copy X" }));
    });
    expect(screen.getByRole("button", { name: "Copy X" })).toBeInTheDocument();
  });
});

describe("EstimateVsWithheld", () => {
  it("splits the estimate, sets it against German tax withheld, and says it may come back", () => {
    wrap(<EstimateVsWithheld entry={taxEntry()} />);
    expect(screen.getByText("€85.06")).toBeInTheDocument();
    expect(screen.getByText(tr.est.noChurch)).toBeInTheDocument();
    expect(screen.getByText("€94.41")).toBeInTheDocument();
    expect(screen.getByText(tr.est.withheldIncludes)).toBeInTheDocument();
    const diff = screen.getByTestId("tax-difference");
    expect(diff).toHaveTextContent("Difference: −€4.68");
    expect(diff).toHaveTextContent("Withheld €4.68 more than the estimate");
    expect(diff).toHaveTextContent("only as good as those 3 transactions");
  });

  it("says to expect to pay when the estimate is higher, and match when equal", () => {
    const owe = taxEntry({
      summary: {
        withheldVsEstimated: {
          germanTaxWithheld: "61.40",
          estimatedTax: "107.44",
          difference: "46.04",
          includesNotItemised: false,
        },
      },
    });
    const { unmount } = wrap(<EstimateVsWithheld entry={owe} />);
    expect(screen.getByTestId("tax-difference")).toHaveTextContent(
      "Difference: +€46.04The estimate is €46.04 more than was withheld",
    );
    expect(screen.getByTestId("tax-difference")).not.toHaveTextContent("only as good");
    unmount();
    const match = taxEntry({
      summary: {
        withheldVsEstimated: {
          germanTaxWithheld: "0",
          estimatedTax: "0",
          difference: "0",
          includesNotItemised: false,
        },
      },
    });
    wrap(<EstimateVsWithheld entry={match} />);
    expect(screen.getByTestId("tax-difference")).toHaveTextContent("Difference: €0.00");
    expect(screen.getByTestId("tax-difference")).toHaveTextContent(tr.est.match);
  });

  it("shows only the total for a custom rate, with why", () => {
    const estimatedTax = {
      total: "115.23",
      abgeltungsteuer: null,
      solidaritaetszuschlag: null,
      kirchensteuer: null,
      split: null,
      splitUnavailable: "custom_rate" as const,
    };
    const { unmount } = wrap(
      <EstimateVsWithheld entry={taxEntry({ rate: "0.2782", summary: { estimatedTax } })} />,
    );
    expect(screen.getByText(/custom 27.82%, so only the total is estimated/)).toBeInTheDocument();
    expect(screen.getByText("€115.23")).toBeInTheDocument();
    expect(screen.queryByText("Abgeltungsteuer")).toBeNull();
    unmount();
    wrap(<EstimateVsWithheld entry={taxEntry({ summary: { estimatedTax } })} />);
    expect(screen.getByText(tr.est.customRateUnknown)).toBeInTheDocument();
  });
});

describe("IncomeByKind and the side column", () => {
  it("lists income by kind, gross, and the total after Teilfreistellung", () => {
    wrap(<IncomeByKind entry={taxEntry()} />);
    expect(screen.getByText("2025, gross")).toBeInTheDocument();
    expect(screen.getByText("€690.00")).toBeInTheDocument();
    expect(screen.getByText("€675.00 after Teilfreistellung")).toBeInTheDocument();
  });

  it("says the caveat, every basis flag, the coverage and the estimated Vorabpauschale", () => {
    wrap(<TaxReturnSide entry={taxEntry()} />);
    expect(screen.getByText(tr.side.aid)).toBeInTheDocument();
    expect(screen.getByText(tr.side.kapInv)).toBeInTheDocument();
    expect(screen.getByText(tr.side.settingsValue)).toBeInTheDocument();
    expect(screen.getByText(tr.side.peValue)).toBeInTheDocument();
    expect(screen.getByText(tr.side.fxValue)).toBeInTheDocument();
    expect(screen.getByText("3 of 6")).toBeInTheDocument();
    expect(screen.getByText("3 transactions have no breakdown")).toBeInTheDocument();
    expect(screen.getByText("€16.03 from year-start and year-end prices")).toBeInTheDocument();
  });

  it("says when the holder settings are the tax year's own, not today's", () => {
    const entry = taxEntry();
    entry.summary.basis.holderSettings = "year";
    wrap(<TaxReturnSide entry={entry} />);
    expect(screen.getByText(tr.side.settingsValueYear)).toBeInTheDocument();
    expect(screen.getByText(tr.side.settingsSubYear)).toBeInTheDocument();
    expect(screen.queryByText(tr.side.settingsValue)).not.toBeInTheDocument();
  });

  it("says when every transaction has a breakdown, or nothing was withheld, and no Vorab estimate", () => {
    const all = taxEntry({
      summary: {
        withheld: {
          ...taxEntry().summary.withheld,
          transactions: { itemised: 2, notItemised: 0 },
        },
        vorabpauschale: { ...taxEntry().summary.vorabpauschale, estimated: "0.00" },
      },
    });
    const { unmount } = wrap(<TaxReturnSide entry={all} />);
    expect(screen.getByText(tr.side.coverageAll)).toBeInTheDocument();
    expect(screen.queryByText(tr.side.vorabValue)).toBeNull();
    unmount();
    const none = taxEntry({
      summary: {
        withheld: { ...taxEntry().summary.withheld, transactions: { itemised: 0, notItemised: 0 } },
      },
    });
    wrap(<TaxReturnSide entry={none} />);
    expect(screen.getByText(tr.side.coverageNone)).toBeInTheDocument();
  });

  it("signs a tax amount with a real minus, never a colour", () => {
    const money = (n: string) => `€${Number(n).toFixed(2)}`;
    expect(signedTaxMoney("-4.68", money)).toBe("−€4.68");
    expect(signedTaxMoney("4.68", money)).toBe("+€4.68");
    expect(signedTaxMoney("0", money)).toBe("€0.00");
  });
});

describe("TaxReturnPrintSheets", () => {
  const people = [
    { entry: taxEntry({ fx: ["CAD"] }), name: "Person A" },
    {
      entry: taxEntry({
        id: "h2",
        summary: {
          foreignTax: { ...taxEntry().summary.foreignTax, byCountry: [] },
          estimatedTax: {
            total: "5.00",
            abgeltungsteuer: null,
            solidaritaetszuschlag: null,
            kirchensteuer: null,
            split: null,
            splitUnavailable: "custom_rate",
          },
          withheldVsEstimated: {
            germanTaxWithheld: "0",
            estimatedTax: "5.00",
            difference: "5.00",
            includesNotItemised: false,
          },
        },
      }),
      name: "",
    },
  ];

  it("draws one sheet per person with every line, the estimate and the footer", () => {
    wrap(<TaxReturnPrintSheets people={people} year={2025} printedOn="2026-01-15" preview />);
    const sheets = document.querySelectorAll("[data-print-sheet]");
    expect(sheets).toHaveLength(2);
    const a = sheets[0] as HTMLElement;
    expect(a).toHaveTextContent("Figures for your 2025 tax return");
    expect(a).toHaveTextContent("Person A · Germany · every depot · EUR");
    expect(a).toHaveTextContent("Pocket · printed Jan 15, 2026");
    expect(within(a).getAllByRole("row").length).toBeGreaterThan(10);
    expect(a).toHaveTextContent("anrechenbare noch nicht angerechnete ausländische Steuern");
    expect(a).toHaveTextContent("not known");
    expect(a).toHaveTextContent("Abgeltungsteuer €85.06, Soli €4.67, church tax €0.00");
    expect(a).toHaveTextContent("−€4.68");
    expect(a).toHaveTextContent("Country unknown");
    expect(a).toHaveTextContent("United States");
    expect(a).toHaveTextContent("3 of 6 transactions have no tax breakdown.");
    expect(a).toHaveTextContent("Vorabpauschale €16.03 estimated from prices.");
    expect(a).toHaveTextContent("Left out: amounts in CAD (no exchange rate).");
    const b = sheets[1] as HTMLElement;
    expect(b).toHaveTextContent("This person · Germany");
    expect(b).toHaveTextContent(tr.print.estUnsplit);
    expect(b).not.toHaveTextContent(tr.print.foreignTitle);
    expect(document.querySelector("[data-print-preview]")).not.toBeNull();
  });

  it("is for print only without the preview", () => {
    wrap(
      <TaxReturnPrintSheets people={people} year={2025} printedOn="2026-01-15" preview={false} />,
    );
    const root = document.querySelector("[data-print-sheets]")!;
    expect(root).toHaveClass("hidden");
    expect(root).not.toHaveAttribute("data-print-preview");
  });
});

describe("TaxReturnActions and the print preview bar", () => {
  it("links to the print layout keeping the page's params", () => {
    wrap(<TaxReturnActions people={[{ entry: taxEntry(), name: "Person A" }]} year={2025} />);
    // Phones get an icon, wider screens the labelled link: the same name and target.
    const links = screen.getAllByRole("link", { name: tr.printAction });
    expect(links).toHaveLength(2);
    expect(links[0]!.getAttribute("href")).toBe(links[1]!.getAttribute("href"));
    const link = links[1]!;
    const url = new URL(link.getAttribute("href")!, "http://x");
    expect(url.pathname).toBe("/tax/return");
    expect(url.searchParams.get("print")).toBe("1");
    expect(url.searchParams.get("year")).toBe("2025");
    expect(url.searchParams.get("scope")).toBe("all");
  });

  it("exports the lines as CSV, with the basis and coverage as trailing comments", async () => {
    let blob: Blob | undefined;
    URL.createObjectURL = vi.fn((b: Blob) => {
      blob = b;
      return "blob:x";
    }) as typeof URL.createObjectURL;
    URL.revokeObjectURL = vi.fn();
    wrap(
      <TaxReturnActions
        people={[{ entry: taxEntry({ fx: ["CAD"] }), name: "Person A" }]}
        year={2025}
      />,
    );
    fireEvent.click(screen.getAllByRole("button", { name: tr.export })[1]!);
    const text = await blob!.text();
    const lines = text.split("\n");
    expect(lines[0]).toBe("Person,Year,Line,Line on Anlage KAP,Amount,Currency");
    expect(lines[1]).toBe("Person A,2025,Capital income,Kapitalerträge,940.22,EUR");
    expect(lines[10]).toBe("Person A,2025,Foreign tax your bank already credited,,not known,EUR");
    expect(lines.slice(11)).toEqual([
      "# Person A 2025: settings as today; Teilfreistellung at today's rates; exchange rates at today's rate",
      "# Person A 2025: 3 of 6 transactions have a tax breakdown",
      "# Person A: Vorabpauschale €16.03 estimated from year-start and year-end prices",
      "# Person A: left out amounts in CAD (no exchange rate)",
    ]);
  });

  it("goes back to the figures from the preview, keeping the params", () => {
    window.history.replaceState(null, "", "/en/tax/return?year=2024&print=1&holder=h2");
    wrap(<PrintPreviewBar />);
    const back = screen.getByRole("link", { name: tr.print.back });
    expect(back.getAttribute("href")).toBe("/tax/return?year=2024&holder=h2");
    expect(screen.getByRole("button", { name: tr.print.button })).toBeInTheDocument();
  });

  it("prints from the preview", () => {
    const print = vi.spyOn(window, "print").mockImplementation(() => {});
    wrap(<PrintPreviewBar />);
    fireEvent.click(screen.getByRole("button", { name: tr.print.button }));
    expect(print).toHaveBeenCalledOnce();
    print.mockRestore();
  });
});

describe("TaxHolderTabs with a URL param", () => {
  const holders = [
    { id: "h1", name: "First" },
    { id: "h2", name: "Second" },
  ];
  const pane = (id: string) => document.querySelector(`[data-holder-pane="${id}"]`)!;

  it("reads the holder from the URL and writes a switch back without a history entry", () => {
    window.history.replaceState(null, "", "/en/tax/return?holder=h2&year=2024");
    const before = window.history.length;
    wrap(
      <TaxHolderTabs holders={holders} param="holder">
        <TaxHolderSwitch holders={holders} label="Account holder" />
        {holders.map((h) => (
          <TaxHolderPane key={h.id} holderId={h.id}>
            {h.name}
          </TaxHolderPane>
        ))}
      </TaxHolderTabs>,
    );
    expect(pane("h2")).not.toHaveAttribute("hidden");
    expect(pane("h1")).toHaveAttribute("hidden");
    fireEvent.click(screen.getByRole("button", { name: "First" }));
    expect(new URLSearchParams(window.location.search).get("holder")).toBe("h1");
    expect(new URLSearchParams(window.location.search).get("year")).toBe("2024");
    expect(window.history.length).toBe(before);
    expect(pane("h1")).not.toHaveAttribute("hidden");
  });

  it("falls back to the first holder for an unknown id", () => {
    window.history.replaceState(null, "", "/en/tax/return?holder=nope");
    wrap(
      <TaxHolderTabs holders={holders} param="holder">
        {holders.map((h) => (
          <TaxHolderPane key={h.id} holderId={h.id}>
            {h.name}
          </TaxHolderPane>
        ))}
      </TaxHolderTabs>,
    );
    expect(pane("h1")).not.toHaveAttribute("hidden");
  });
});

describe("TaxByYear links to the tax-return figures", () => {
  const ledger = {
    currency: "EUR",
    basis: { currentSettings: true },
    fxMissingCurrencies: [],
    years: [
      {
        year: 2026,
        ytd: true,
        realizedGains: "10",
        income: { gross: "5", net: "5", taxWithheld: "0", payments: 1, cashInterest: "0" },
        tax: { estimated: "1", allowanceUsed: "15", unavailable: null, partial: false },
      },
      {
        year: 2025,
        ytd: false,
        realizedGains: "0",
        income: { gross: "0", net: "0", taxWithheld: "0", payments: 0, cashInterest: "0" },
        tax: { estimated: "0", allowanceUsed: "0", unavailable: null, partial: false },
      },
    ],
  } as unknown as YearLedger;

  it("links each finished year for the person, never the current one", () => {
    wrap(<TaxByYear ledger={ledger} returnFor={{ holderId: "h1", currentYear: 2026 }} />);
    const link = screen.getByRole("link", { name: "Open the figures for the 2025 tax return" });
    expect(link.getAttribute("href")).toMatch(/^\/tax\/return\?holder=h1&year=2025/);
    expect(screen.queryByRole("link", { name: /2026/ })).toBeNull();
  });

  it("draws plain years without a person", () => {
    wrap(<TaxByYear ledger={ledger} />);
    expect(screen.queryByRole("link")).toBeNull();
  });
});

describe("Indonesian", () => {
  it("translates the lead and keeps the form's German labels", () => {
    wrap(
      <KapLead
        entry={taxEntry()}
        name="Person A"
        holderKey="h1"
        showName={false}
        instruments={{}}
      />,
      "id",
    );
    expect(screen.getByText("Untuk Anlage KAP · 2025")).toBeInTheDocument();
    expect(screen.getByText("Pendapatan modal")).toBeInTheDocument();
    expect(screen.getByText("Kapitalerträge")).toBeInTheDocument();
  });
});
