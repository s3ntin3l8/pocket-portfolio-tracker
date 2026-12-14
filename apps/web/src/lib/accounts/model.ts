import Decimal from "decimal.js";
import type {
  AccountHolder,
  IbkrConnection,
  Portfolio,
  TrConnection,
  TxSource,
} from "@portfolio/api-client";
import { depotCode, type DepotCode } from "@/lib/holdings-map/depot-code";
import { resolveBrokerage } from "@/lib/brokerages";
import { trRenewState } from "@/lib/tr-renew";

/**
 * The Accounts page's model (people and their depots): pure, so the pages only lay it out.
 *
 * Values come from one unscoped `/networth` (`byPortfolio`, already in the display currency), so
 * a person's total and share are sums of figures the API derived; nothing is valued here. A
 * depot without a row (the valuation failed) has `value: null` and is left out of every total,
 * never counted as 0. Holdings without an FX rate are already left out of a depot's value by the
 * API; the pages say so with `FxMissingBanner` (`fxMissingCurrencies`).
 *
 * FSA has two levels (AGENTS.md): the holder's cap (`accountHolders.taxAllowanceAnnual`, €1,000
 * when unset, as the portfolio form assumed) and each depot's allocation
 * (`portfolios.taxAllowanceAnnual`). Allocating more than the cap is a warning, never a block.
 */

/** The cap assumed for a holder without one (the single filer's Sparerpauschbetrag). */
export const DEFAULT_FSA_CAP = "1000";

export type BrokerKind = "tr" | "ibkr";

/**
 * How a depot gets its transactions:
 * - `connected`, `expired` (login expired or the last sync failed), `awaiting` (pairing);
 * - `childUnsupported`: a Trade Republic child depot (no child sync yet);
 * - `importOnly` / `manualOnly` / `mixed` / `notConnected`: no live broker connection, classified
 *   from `sourceCounts`.
 */
export type ManualUpdateState = "importOnly" | "manualOnly" | "mixed" | "notConnected";

export type DepotUpdateState =
  "connected" | "expired" | "awaiting" | "childUnsupported" | ManualUpdateState;

export interface DepotRow {
  portfolio: Portfolio;
  code: DepotCode;
  /** Net worth in the display currency, or null when `/networth` has no row for it. */
  value: string | null;
  broker: BrokerKind | null;
  state: DepotUpdateState;
  lastSyncAt: string | null;
  /** Whether a Freistellungsauftrag can apply to this depot. */
  fsaEligible: boolean;
}

export interface FsaAllocation {
  cap: string;
  allocated: string;
  /** Allocated beyond the cap ("0" when within it). */
  over: string;
  /** Cap left to allocate ("0" when at or over it). */
  left: string;
  overAllocated: boolean;
  /** Each FSA depot's allocation, in the depot order. */
  depots: { portfolioId: string; allocated: string }[];
}

export interface PersonGroup {
  holder: AccountHolder;
  depots: DepotRow[];
  /** Sum of the depots' values that have one; null when none has. */
  total: string | null;
  /** Share of the household total (0..1), or null. */
  share: number | null;
  /** Null when no depot of theirs can carry an FSA (or the tax regime is Indonesian). */
  fsa: FsaAllocation | null;
}

export type AttentionItem =
  | {
      kind: "broker";
      broker: BrokerKind;
      portfolioId: string;
      holderName: string | null;
      lastSyncAt: string | null;
    }
  | { kind: "fsa"; holderId: string; holderName: string; allocation: FsaAllocation }
  | { kind: "unassigned"; portfolioId: string; portfolioName: string };

export interface UpdateCounts {
  connected: number;
  expired: number;
  awaiting: number;
  importOnly: number;
  manualOnly: number;
  mixed: number;
  notConnected: number;
}

export interface AccountsModel {
  people: PersonGroup[];
  /** Depots without a person (allowed, but listed under Needs attention). */
  unassigned: DepotRow[];
  attention: AttentionItem[];
  updates: UpdateCounts;
  householdTotal: string | null;
}

export interface AccountsInput {
  portfolios: readonly Portfolio[];
  holders: readonly AccountHolder[];
  /** `/networth` `byPortfolio` values by portfolio id (display currency). */
  values: ReadonlyMap<string, string>;
  /** `/networth`'s own total, or null when it failed. */
  householdTotal: string | null;
  tr: TrConnection | null;
  ibkr: IbkrConnection | null;
  /** The FSA applies under the German regime only; null (unknown) hides it too. */
  taxRegime?: "DE" | "ID" | null;
}

const dec = (v: string | null | undefined) => {
  try {
    return new Decimal(v ?? 0);
  } catch {
    return new Decimal(0);
  }
};

/**
 * How a depot without a live broker connection gets its transactions:
 * - `"notConnected"` when it has broker-synced rows (`pytr` or `ibkr`) and no live connection
 *   (e.g. after disconnecting the broker — its history came from the broker, not imports),
 * - `"importOnly"` when every transaction comes from an import source (`csv`, `pdf`, `screenshot`),
 * - `"mixed"` when it has both import sources (`csv`, `pdf`, `screenshot`) and `manual` entries,
 * - `"manualOnly"` when all are `manual` (or the depot has no transactions yet).
 */
export function classifyManualSources(
  sourceCounts?: Readonly<Record<TxSource, number>>,
): ManualUpdateState {
  if (!sourceCounts) return "manualOnly";
  const brokerSynced = (sourceCounts.pytr ?? 0) + (sourceCounts.ibkr ?? 0);
  if (brokerSynced > 0) return "notConnected";
  const manual = sourceCounts.manual ?? 0;
  const imports =
    (sourceCounts.csv ?? 0) + (sourceCounts.pdf ?? 0) + (sourceCounts.screenshot ?? 0);
  if (imports > 0 && manual > 0) return "mixed";
  if (imports > 0) return "importOnly";
  return "manualOnly";
}

/** Which broker connection (if any) is bound to this depot, and its state. */
export function depotUpdateState(
  portfolio: Pick<Portfolio, "id" | "brokerage" | "portfolioType" | "sourceCounts">,
  tr: TrConnection | null,
  ibkr: IbkrConnection | null,
): { broker: BrokerKind | null; state: DepotUpdateState; lastSyncAt: string | null } {
  if (tr && tr.status !== "disconnected" && tr.portfolioId === portfolio.id) {
    const renew = trRenewState(tr);
    const state: DepotUpdateState = renew
      ? "expired"
      : tr.status === "awaiting_2fa"
        ? "awaiting"
        : tr.status === "connected"
          ? "connected"
          : "expired";
    return { broker: "tr", state, lastSyncAt: tr.lastSyncAt };
  }
  if (ibkr && ibkr.status !== "disconnected" && ibkr.portfolioId === portfolio.id) {
    return {
      broker: "ibkr",
      state: ibkr.status === "connected" ? "connected" : "expired",
      lastSyncAt: ibkr.lastSyncAt,
    };
  }
  const key = resolveBrokerage(portfolio.brokerage ?? "")?.key;
  if (key === "trade-republic" && portfolio.portfolioType === "child") {
    return { broker: null, state: "childUnsupported", lastSyncAt: null };
  }
  return { broker: null, state: classifyManualSources(portfolio.sourceCounts), lastSyncAt: null };
}

/**
 * A depot can carry a Freistellungsauftrag when it is held in Germany, when its country is not
 * set yet, or when it already has an allocation (never hide an allocation that counts).
 */
export function isFsaEligible(p: Pick<Portfolio, "country" | "taxAllowanceAnnual">): boolean {
  return p.country == null || p.country === "DE" || dec(p.taxAllowanceAnnual).gt(0);
}

/** A holder's cap against the allocations of the given depots. */
export function fsaAllocation(
  holder: Pick<AccountHolder, "taxAllowanceAnnual">,
  depots: readonly Pick<Portfolio, "id" | "taxAllowanceAnnual">[],
): FsaAllocation {
  const cap = dec(holder.taxAllowanceAnnual ?? DEFAULT_FSA_CAP);
  const allocated = depots.reduce((sum, p) => sum.plus(dec(p.taxAllowanceAnnual)), new Decimal(0));
  const diff = allocated.minus(cap);
  return {
    cap: cap.toString(),
    allocated: allocated.toString(),
    over: diff.gt(0) ? diff.toString() : "0",
    left: diff.lt(0) ? diff.neg().toString() : "0",
    overAllocated: diff.gt(0),
    depots: depots.map((p) => ({
      portfolioId: p.id,
      allocated: dec(p.taxAllowanceAnnual).toString(),
    })),
  };
}

const sumValues = (rows: readonly DepotRow[]): string | null => {
  const valued = rows.filter((r) => r.value !== null);
  if (valued.length === 0) return null;
  return valued.reduce((s, r) => s.plus(dec(r.value)), new Decimal(0)).toString();
};

const byValueDesc = (a: DepotRow, b: DepotRow) => {
  const d = dec(b.value).cmp(dec(a.value));
  return d !== 0 ? d : a.portfolio.name.localeCompare(b.portfolio.name);
};

const TYPE_ORDER = { self: 0, other: 1, child: 2 } as const;

export function buildAccountsModel(input: AccountsInput): AccountsModel {
  const { portfolios, holders, values, tr, ibkr, taxRegime = "DE" } = input;
  const rows: DepotRow[] = portfolios.map((portfolio) => {
    const { broker, state, lastSyncAt } = depotUpdateState(portfolio, tr, ibkr);
    return {
      portfolio,
      code: depotCode(portfolio, portfolios),
      value: values.get(portfolio.id) ?? null,
      broker,
      state,
      lastSyncAt,
      fsaEligible: taxRegime === "DE" && isFsaEligible(portfolio),
    };
  });

  const householdTotal = input.householdTotal ?? sumValues(rows);
  const household = householdTotal === null ? null : dec(householdTotal);
  const shareOf = (total: string | null) =>
    total === null || household === null || household.lte(0)
      ? null
      : dec(total).div(household).toNumber();

  const holderIds = new Set(holders.map((h) => h.id));
  const people: PersonGroup[] = holders.map((holder) => {
    const depots = rows.filter((r) => r.portfolio.accountHolderId === holder.id).sort(byValueDesc);
    const fsaDepots = depots.filter((d) => d.fsaEligible).map((d) => d.portfolio);
    const total = sumValues(depots);
    return {
      holder,
      depots,
      total,
      share: shareOf(total),
      fsa: fsaDepots.length > 0 ? fsaAllocation(holder, fsaDepots) : null,
    };
  });
  people.sort(
    (a, b) =>
      TYPE_ORDER[a.holder.type] - TYPE_ORDER[b.holder.type] ||
      dec(b.total).cmp(dec(a.total)) ||
      a.holder.name.localeCompare(b.holder.name),
  );

  const unassigned = rows
    .filter((r) => !r.portfolio.accountHolderId || !holderIds.has(r.portfolio.accountHolderId))
    .sort(byValueDesc);

  const attention: AttentionItem[] = [];
  for (const r of rows) {
    if (r.broker && r.state === "expired") {
      attention.push({
        kind: "broker",
        broker: r.broker,
        portfolioId: r.portfolio.id,
        holderName: r.portfolio.accountHolder,
        lastSyncAt: r.lastSyncAt,
      });
    }
  }
  for (const p of people) {
    if (p.fsa?.overAllocated) {
      attention.push({
        kind: "fsa",
        holderId: p.holder.id,
        holderName: p.holder.name,
        allocation: p.fsa,
      });
    }
  }
  for (const r of unassigned) {
    attention.push({
      kind: "unassigned",
      portfolioId: r.portfolio.id,
      portfolioName: r.portfolio.name,
    });
  }

  const updates: UpdateCounts = {
    connected: 0,
    expired: 0,
    awaiting: 0,
    importOnly: 0,
    manualOnly: 0,
    mixed: 0,
    notConnected: 0,
  };
  for (const r of rows) {
    if (r.state === "childUnsupported") {
      updates[classifyManualSources(r.portfolio.sourceCounts)] += 1;
    } else {
      updates[r.state] += 1;
    }
  }

  return { people, unassigned, attention, updates, householdTotal };
}

/** A birth year the API accepts (`accountHolderInputSchema`: an integer from 1900 to 2100). */
export function isValidBirthYear(value: string): boolean {
  const s = value.trim();
  if (!/^\d{4}$/.test(s)) return false;
  const n = Number(s);
  return n >= 1900 && n <= 2100;
}

/** `?from=settings` is the only origin Accounts knows; anything else means Holdings. */
export function accountsOrigin(from: string | string[] | undefined | null): "settings" | null {
  return from === "settings" ? "settings" : null;
}

/** Appends `from=settings` to an Accounts-internal href when the user came from Settings. */
export function withOrigin(href: string, origin: "settings" | null): string {
  if (!origin) return href;
  const [path, hash] = href.split("#");
  const sep = path!.includes("?") ? "&" : "?";
  return `${path}${sep}from=${origin}${hash !== undefined ? `#${hash}` : ""}`;
}
