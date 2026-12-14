import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../messages/en.json";
import {
  depotCodesById,
  DepotName,
  depotOptionsFor,
  TxFlags,
} from "../src/components/transactions-table/row-parts";
import { groupRowsByMonth } from "../src/components/transactions-table/mobile";
import { depotCode } from "../src/lib/holdings-map/depot-code";
import type { TxRow } from "../src/components/transactions-table";

const FULL = [
  { id: "p2", accountHolderId: "h2", country: "ID" },
  { id: "p1", accountHolderId: "h1", country: "DE" },
  { id: "p3", accountHolderId: "h1", country: "DE" },
];

describe("depotCodesById", () => {
  it("codes every portfolio over the full list, whatever order it arrives in", () => {
    const codes = depotCodesById(FULL);
    expect(codes.get("p1")).toEqual(depotCode(FULL[1]!, FULL));
    expect(depotCodesById([...FULL].reverse()).get("p3")).toEqual(codes.get("p3"));
    // Same owner and country, so only the depot block tells them apart.
    expect(codes.get("p1")!.owner).toBe(codes.get("p3")!.owner);
    expect(codes.get("p1")!.depot).not.toBe(codes.get("p3")!.depot);
  });

  it("is empty when the list lacks the code fields (an embed with pickable portfolios)", () => {
    expect(depotCodesById([{ id: "p1" }, { id: "p2" }]).size).toBe(0);
    expect(depotCodesById([...FULL, { id: "p9" }]).size).toBe(0);
  });
});

describe("depotOptionsFor", () => {
  it("preserves all portfolio option fields and attaches a depotCode", () => {
    const input = [
      {
        id: "p1",
        name: "Main",
        brokerage: null,
        accountHolder: "Alex",
        accountHolderId: "h1",
        country: "DE",
      },
    ];
    const [option] = depotOptionsFor(input);
    expect(option).toEqual({
      id: "p1",
      name: "Main",
      brokerage: null,
      accountHolder: "Alex",
      accountHolderId: "h1",
      country: "DE",
      depotCode: depotCode(input[0]!, input),
    });
    expect(option!.depotCode).toBeDefined();
  });
});

describe("DepotName", () => {
  it("prints the name beside the decorative code", () => {
    const code = depotCodesById(FULL).get("p1");
    const { container } = render(<DepotName name="Trade Republic" code={code} />);
    expect(screen.getByText("Trade Republic")).toBeInTheDocument();
    expect(container.querySelector("[aria-hidden]")).not.toBeNull();
  });

  it("prints the bare name without a code", () => {
    const { container } = render(<DepotName name="DKB" />);
    expect(container.querySelector("[data-token]")).toBeNull();
  });
});

const tx = (over: Partial<TxRow>): TxRow => ({
  id: "t1",
  portfolioId: "p1",
  type: "buy",
  quantity: "1",
  price: "10",
  fees: "0",
  currency: "EUR",
  executedAt: "2026-11-03T00:00:00.000Z",
  source: "manual",
  instrument: null,
  ...over,
});

describe("TxFlags", () => {
  const wrap = (node: React.ReactNode) =>
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        {node}
      </NextIntlClientProvider>,
    );

  it("tags a draft and marks one that needs review", () => {
    wrap(<TxFlags tx={tx({ status: "draft", needsReview: true })} />);
    expect(screen.getByText(messages.Manage.status.badgeDraft)).toBeInTheDocument();
    expect(screen.getByLabelText(messages.Manage.status.needsReview)).toBeInTheDocument();
  });

  it("marks an anomaly by its severity", () => {
    wrap(
      <TxFlags
        tx={tx({})}
        anomaly={{
          code: "negative_cash",
          severity: "error",
          scope: "transaction",
          transactionId: "t1",
        }}
      />,
    );
    // An error is a circle, a warning a triangle: told apart by shape, both in ink.
    expect(document.querySelector("svg.lucide-circle-alert")).not.toBeNull();
    expect(document.querySelector("svg.lucide-triangle-alert")).toBeNull();
    expect(document.querySelector(".text-destructive")).toBeNull();
  });
});

describe("groupRowsByMonth", () => {
  const fmt = new Intl.DateTimeFormat("en", { month: "long", year: "numeric", timeZone: "UTC" });
  const rows = [
    tx({ id: "a", executedAt: "2026-11-20T00:00:00.000Z" }),
    tx({ id: "b", executedAt: "2026-11-03T00:00:00.000Z" }),
    tx({ id: "c", executedAt: "2026-10-28T00:00:00.000Z" }),
  ];

  it("groups consecutive rows by month with a label", () => {
    const groups = groupRowsByMonth(rows, fmt, true);
    expect(groups.map((g) => [g.label, g.rows.map((r) => r.id)])).toEqual([
      ["November 2026", ["a", "b"]],
      ["October 2026", ["c"]],
    ]);
  });

  it("is one unlabelled group when not sorted by date, and nothing for no rows", () => {
    expect(groupRowsByMonth(rows, fmt, false)).toEqual([{ key: "all", label: null, rows }]);
    expect(groupRowsByMonth([], fmt, false)).toEqual([]);
  });
});
