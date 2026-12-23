import { describe, expect, it } from "vitest";
import type {
  AccountHolder,
  IbkrConnection,
  Portfolio,
  TrConnection,
  TxSource,
} from "@portfolio/api-client";
import {
  accountsOrigin,
  buildAccountsModel,
  classifyManualSources,
  depotUpdateState,
  fsaAllocation,
  isValidBirthYear,
  isFsaEligible,
  withOrigin,
} from "../src/lib/accounts/model";

const sources = (over: Partial<Record<TxSource, number>> = {}): Record<TxSource, number> => ({
  screenshot: 0,
  csv: 0,
  manual: 0,
  pytr: 0,
  pdf: 0,
  ibkr: 0,
  ...over,
});

const holder = (id: string, over: Partial<AccountHolder> = {}): AccountHolder => ({
  id,
  userId: "u",
  name: id.toUpperCase(),
  type: "self",
  birthYear: null,
  taxAllowanceAnnual: null,
  capitalGainsTaxRate: null,
  churchTax: null,
  taxResidence: null,
  sortOrder: 0,
  createdAt: "2026-01-01T00:00:00Z",
  ...over,
});

const pf = (id: string, over: Partial<Portfolio> = {}): Portfolio => ({
  id,
  userId: "u",
  name: id,
  baseCurrency: "EUR",
  accountHolderId: null,
  sortOrder: 0,
  portfolioType: "standard",
  birthYear: null,
  brokerage: null,
  accountHolder: null,
  accountNumber: null,
  iban: null,
  cashCounted: false,
  allowNegativeCash: false,
  documentRetention: false,
  taxAllowanceAnnual: null,
  cashInterestRatePct: null,
  country: "DE",
  cryptoTaxVenue: null,
  ...over,
});

const tr = (over: Partial<TrConnection> = {}): TrConnection => ({
  status: "connected",
  portfolioId: "a",
  lastSyncAt: "2026-11-28T08:00:00Z",
  lastError: null,
  lastReconciliation: null,
  syncing: false,
  autoBookSynced: false,
  pairingMethod: null,
  ...over,
});

const ibkr = (over: Partial<IbkrConnection> = {}): IbkrConnection => ({
  status: "connected",
  portfolioId: "b",
  flexAccountId: null,
  lastSyncAt: null,
  lastError: null,
  lastReconciliation: null,
  syncing: false,
  autoBookSynced: false,
  ...over,
});

describe("fsaAllocation", () => {
  it("sums decimal allocations against the cap and reports what is over", () => {
    const a = fsaAllocation({ taxAllowanceAnnual: "1000" }, [
      { id: "a", taxAllowanceAnnual: "600" },
      { id: "b", taxAllowanceAnnual: "500.5" },
      { id: "c", taxAllowanceAnnual: null },
    ]);
    expect(a).toMatchObject({
      cap: "1000",
      allocated: "1100.5",
      over: "100.5",
      left: "0",
      overAllocated: true,
    });
    expect(a.depots.map((d) => d.allocated)).toEqual(["600", "500.5", "0"]);
  });

  it("assumes the single filer's cap when the holder has none, and reports what is left", () => {
    const a = fsaAllocation({ taxAllowanceAnnual: null }, [{ id: "a", taxAllowanceAnnual: "250" }]);
    expect(a).toMatchObject({ cap: "1000", left: "750", over: "0", overAllocated: false });
  });
});

describe("isFsaEligible", () => {
  it("is German depots, depots without a country, and any depot with an allocation", () => {
    expect(isFsaEligible({ country: "DE", taxAllowanceAnnual: null })).toBe(true);
    expect(isFsaEligible({ country: null, taxAllowanceAnnual: null })).toBe(true);
    expect(isFsaEligible({ country: "ID", taxAllowanceAnnual: null })).toBe(false);
    expect(isFsaEligible({ country: "ID", taxAllowanceAnnual: "100" })).toBe(true);
  });
});

describe("depotUpdateState", () => {
  it("reads the bound broker connection", () => {
    expect(depotUpdateState(pf("a"), tr(), null)).toMatchObject({
      broker: "tr",
      state: "connected",
    });
    expect(depotUpdateState(pf("a"), tr({ status: "expired" }), null).state).toBe("expired");
    expect(depotUpdateState(pf("a"), tr({ status: "error" }), null).state).toBe("expired");
    expect(
      depotUpdateState(pf("a"), tr({ status: "awaiting_2fa", pairingMethod: "push" }), null).state,
    ).toBe("awaiting");
    expect(depotUpdateState(pf("b"), null, ibkr({ status: "error" }))).toMatchObject({
      broker: "ibkr",
      state: "expired",
    });
  });

  it("ignores a disconnected or elsewhere-bound connection", () => {
    expect(depotUpdateState(pf("a"), tr({ status: "disconnected" }), null).state).toBe(
      "manualOnly",
    );
    expect(depotUpdateState(pf("z"), tr(), ibkr()).state).toBe("manualOnly");
  });

  it("classifies depots without a connection by their transaction sources", () => {
    expect(classifyManualSources(undefined)).toBe("manualOnly");
    expect(classifyManualSources(sources())).toBe("manualOnly");
    expect(classifyManualSources(sources({ manual: 4 }))).toBe("manualOnly");
    expect(classifyManualSources(sources({ csv: 2, pdf: 1 }))).toBe("importOnly");
    expect(classifyManualSources(sources({ manual: 1, screenshot: 2 }))).toBe("mixed");
    expect(classifyManualSources(sources({ ibkr: 3 }))).toBe("notConnected");
    expect(classifyManualSources(sources({ pytr: 2 }))).toBe("notConnected");

    expect(depotUpdateState(pf("z", { sourceCounts: sources({ pdf: 3 }) }), null, null).state).toBe(
      "importOnly",
    );
    expect(
      depotUpdateState(pf("z", { sourceCounts: sources({ manual: 1, csv: 2 }) }), null, null).state,
    ).toBe("mixed");
    expect(
      depotUpdateState(pf("z", { sourceCounts: sources({ manual: 1, ibkr: 2 }) }), null, null)
        .state,
    ).toBe("notConnected");
  });

  it("marks a Trade Republic child depot as not syncable", () => {
    const child = pf("k", { brokerage: "Trade Republic", portfolioType: "child" });
    expect(depotUpdateState(child, null, null).state).toBe("childUnsupported");
  });
});

describe("buildAccountsModel", () => {
  const holders = [
    holder("kid", { type: "child", birthYear: 2016 }),
    holder("me", { taxAllowanceAnnual: "1000" }),
  ];
  const portfolios = [
    pf("a", { accountHolderId: "me", taxAllowanceAnnual: "600" }),
    pf("b", { accountHolderId: "me", taxAllowanceAnnual: "500" }),
    pf("c", { accountHolderId: "me", country: "ID", sourceCounts: sources({ csv: 2 }) }),
    pf("d", {
      accountHolderId: "kid",
      taxAllowanceAnnual: "1000",
      brokerage: "Trade Republic",
      portfolioType: "child",
      sourceCounts: sources({ manual: 1, pdf: 1 }),
    }),
    pf("e", { accountHolderId: null, name: "Loose" }),
  ];
  const values = new Map([
    ["a", "100"],
    ["b", "300"],
    ["c", "200"],
    ["d", "300"],
    // "e" has no /networth row (no FX rate): no value, out of every total.
  ]);

  const model = buildAccountsModel({
    portfolios,
    holders,
    values,
    householdTotal: "900",
    tr: tr({ status: "expired" }),
    ibkr: ibkr(),
  });

  const me = model.people.find((p) => p.holder.id === "me")!;
  const kid = model.people.find((p) => p.holder.id === "kid")!;

  it("keeps the order the API lists people and depots in (no re-sorting by value or type)", () => {
    expect(model.people.map((p) => p.holder.id)).toEqual(["kid", "me"]);
    expect(me.depots.map((d) => d.portfolio.id)).toEqual(["a", "b", "c"]);
    expect(me.total).toBe("600");
    expect(me.share).toBeCloseTo(600 / 900);
  });

  it("lists depots without a person apart, valued as unknown", () => {
    expect(model.unassigned.map((d) => d.portfolio.id)).toEqual(["e"]);
    expect(model.unassigned[0]!.value).toBeNull();
  });

  it("allocates the FSA over German depots only", () => {
    expect(me.fsa).toMatchObject({ allocated: "1100", over: "100" });
    expect(me.fsa!.depots.map((d) => d.portfolioId)).toEqual(["a", "b"]);
    expect(kid.fsa).toMatchObject({ allocated: "1000", overAllocated: false });
  });

  it("collects what needs attention: an expired login, an over-allocation, no owner", () => {
    expect(model.attention.map((a) => a.kind)).toEqual(["broker", "fsa", "unassigned"]);
    expect(model.attention[0]).toMatchObject({ broker: "tr", portfolioId: "a" });
  });

  it("counts how the depots update", () => {
    expect(model.updates).toEqual({
      connected: 1,
      expired: 1,
      awaiting: 0,
      importOnly: 1,
      manualOnly: 1,
      mixed: 1,
      notConnected: 0,
    });
  });

  it("drops the FSA under the Indonesian tax regime", () => {
    const id = buildAccountsModel({
      portfolios,
      holders,
      values,
      householdTotal: null,
      tr: null,
      ibkr: null,
      taxRegime: "ID",
    });
    expect(id.people.every((p) => p.fsa === null)).toBe(true);
    // Without a /networth total the household is the sum of the valued depots.
    expect(id.householdTotal).toBe("900");
  });
});

describe("isValidBirthYear", () => {
  it("accepts the years the API accepts", () => {
    expect(isValidBirthYear("2016")).toBe(true);
    expect(isValidBirthYear(" 1900 ")).toBe(true);
    expect(isValidBirthYear("1899")).toBe(false);
    expect(isValidBirthYear("2101")).toBe(false);
    expect(isValidBirthYear("20x6")).toBe(false);
  });
});

describe("origin helpers", () => {
  it("accepts only the literal settings origin and carries it through links", () => {
    expect(accountsOrigin("settings")).toBe("settings");
    expect(accountsOrigin("https://evil.example")).toBeNull();
    expect(accountsOrigin(["settings"])).toBeNull();
    expect(withOrigin("/accounts", null)).toBe("/accounts");
    expect(withOrigin("/accounts/depot/a#connection", "settings")).toBe(
      "/accounts/depot/a?from=settings#connection",
    );
    expect(withOrigin("/accounts?sheet=x", "settings")).toBe("/accounts?sheet=x&from=settings");
  });
});
