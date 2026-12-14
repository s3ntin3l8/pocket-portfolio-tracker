import type { transactions } from "@portfolio/db";
import { feeParts, type CoreTransaction, type FeeKind } from "@portfolio/core";

type TxRow = typeof transactions.$inferSelect;

export type CoreTxRow = Pick<
  TxRow,
  | "id"
  | "instrumentId"
  | "type"
  | "quantity"
  | "price"
  | "fees"
  | "currency"
  | "executedAt"
  | "loanId"
  | "installmentN"
  | "kind"
  | "tax"
  | "idReinvested"
  | "savingsPlanId"
  | "status"
  | "source"
  | "vorabBase"
>;

/** Map a DB transaction row to the engine's {@link CoreTransaction} shape. */
export function txRowToCore(r: CoreTxRow): CoreTransaction {
  return {
    id: r.id,
    instrumentId: r.instrumentId,
    type: r.type,
    quantity: r.quantity,
    price: r.price,
    fees: r.fees,
    currency: r.currency,
    executedAt: r.executedAt,
    loanId: r.loanId,
    installmentN: r.installmentN,
    kind: r.kind,
    tax: r.tax,
    idReinvested: r.idReinvested,
    savingsPlanId: r.savingsPlanId,
    status: r.status,
    source: r.source,
    vorabBase: r.vorabBase,
  };
}

/**
 * The cost kind a row carries (docs/fees.md), from the fees report's own classifier
 * (`feeParts`): the kind of its first cost part, or null when it carries no cost. Only a loan's
 * `fee` leg that also books a fee of its own has two parts; it is `financing`. Classified as
 * booked, whatever the row's status (a draft shows the kind it will have once confirmed).
 */
export function rowFeeKind(r: TxRow): FeeKind | null {
  return feeParts(txRowToCore(r))[0]?.kind ?? null;
}

/** Every cost kind a row carries (its `feeParts`), from the columns the classifier reads. */
export function rowFeeKinds(
  r: Pick<TxRow, "type" | "price" | "fees" | "status" | "loanId" | "savingsPlanId">,
): FeeKind[] {
  return feeParts(r).map((p) => p.kind);
}

/**
 * Map DB transaction rows to {@link CoreTransaction}, **excluding archived and draft rows
 * by default** — both are ignored in every derivation (cash, holdings, P&L, trades,
 * contributions, net worth, income, tax). This is the single chokepoint every derivation
 * path loads through, so such a row never reaches the engine.
 *
 * `draft` rows are unconfirmed imports/sync rows; they are **always** excluded (even with
 * `includeArchived`) — an unconfirmed row must never feed a derivation until the user
 * confirms it (→ "normal"). `includeArchived` only re-includes archived rows, and is used
 * by the raw transactions list (the UI shows + un-archives them).
 */
export function toCoreTxns(
  rows: CoreTxRow[],
  opts?: { includeArchived?: boolean },
): CoreTransaction[] {
  const src = rows.filter(
    (r) => r.status !== "draft" && (opts?.includeArchived || r.status !== "archived"),
  );
  return src.map(txRowToCore);
}
