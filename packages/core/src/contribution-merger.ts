// Pairs the two legs of a fund merger for the cash-outside contribution walk
// (`walkOutsideDays` in contributions.ts): the new fund takes over the contribution cost the old
// one gave up, not the merger buy leg's price (a taxable merger prices it at market value).

import type { Decimal } from "decimal.js";
import { D } from "./decimal.js";
import type { CoreTransaction, CorporateAction } from "./types.js";

type Cost = { cost: Decimal; costCurrency: string };

const isLeg = (tx: CoreTransaction, type: "buy" | "sell"): boolean =>
  tx.kind === "merger" && tx.type === type && tx.instrumentId != null;

const gross = (tx: CoreTransaction): Decimal =>
  D(tx.quantity).abs().mul(D(tx.price)).add(D(tx.fees));

/**
 * The old instruments feeding each merger buy leg: those with a merger sell leg at the same
 * `executedAt`. Several mergers can share an instant, so a merger corporate action's
 * instrument → target decides which belong together. Without one, legs pair only when the
 * instant holds a single old and a single new instrument. A buy leg left out has no pair.
 */
function mergerSources(
  txns: CoreTransaction[],
  corporateActions: CorporateAction[],
): Map<CoreTransaction, string[]> {
  const instants = new Map<number, { sold: Set<string>; buys: CoreTransaction[] }>();
  for (const tx of txns) {
    if (!isLeg(tx, "buy") && !isLeg(tx, "sell")) continue;
    const time = tx.executedAt.getTime();
    const at = instants.get(time) ?? { sold: new Set<string>(), buys: [] };
    if (tx.type === "buy") at.buys.push(tx);
    else at.sold.add(tx.instrumentId!);
    instants.set(time, at);
  }

  const sources = new Map<CoreTransaction, string[]>();
  for (const { sold, buys } of instants.values()) {
    const oneTarget = new Set(buys.map((b) => b.instrumentId)).size === 1;
    for (const buy of buys) {
      const linked = corporateActions
        .filter((ca) => ca.type === "merger" && ca.targetInstrumentId === buy.instrumentId)
        .map((ca) => ca.instrumentId)
        .filter((id) => sold.has(id));
      if (linked.length > 0) sources.set(buy, [...new Set(linked)]);
      else if (sold.size === 1 && oneTarget) sources.set(buy, [...sold]);
    }
  }
  return sources;
}

/**
 * Tracks the contribution cost each merger sell leg draws and hands it to the paired buy leg.
 * `ordered` is `sorted` with every paired buy leg moved behind its sell legs (they share an
 * instant, so their input order says nothing).
 */
export function mergerCarry(sorted: CoreTransaction[], corporateActions: CorporateAction[]) {
  const sources = mergerSources(sorted, corporateActions);
  const ordered = [...sorted];
  const key = (tx: CoreTransaction, from: string) => `${tx.executedAt.getTime()}|${from}`;
  // Value bought per (instant, old instrument): splits one old position over several new ones.
  const bought = new Map<string, { value: Decimal; legs: number }>();
  for (const [buy, from] of sources) {
    for (const id of from) {
      const total = bought.get(key(buy, id)) ?? { value: D(0), legs: 0 };
      bought.set(key(buy, id), { value: total.value.add(gross(buy)), legs: total.legs + 1 });
    }
    const at = ordered.indexOf(buy);
    const lastSell = ordered.findLastIndex(
      (t) =>
        isLeg(t, "sell") &&
        t.executedAt.getTime() === buy.executedAt.getTime() &&
        from.includes(t.instrumentId!),
    );
    if (lastSell > at) {
      ordered.splice(at, 1);
      ordered.splice(lastSell, 0, buy);
    }
  }

  const drawn = new Map<string, Cost>();
  return {
    ordered,
    /** Record what a sell leg drew from the old instrument (no-op for any other row). */
    draw(tx: CoreTransaction, removed: { contributed: Decimal; costCurrency: string }): void {
      if (!isLeg(tx, "sell")) return;
      const k = key(tx, tx.instrumentId!);
      const before = drawn.get(k)?.cost ?? D(0);
      drawn.set(k, { cost: before.add(removed.contributed), costCurrency: removed.costCurrency });
    },
    /**
     * The contribution cost a merger buy leg takes over, in the leg's currency; null when it has
     * no matching sell leg (or that leg drew nothing), so the leg keeps its own gross cost.
     */
    carried(buy: CoreTransaction): Decimal | null {
      const from = sources.get(buy);
      if (!from) return null;
      let sum = D(0);
      for (const id of from) {
        const taken = drawn.get(key(buy, id));
        if (!taken || taken.costCurrency !== buy.currency) return null;
        const { value, legs } = bought.get(key(buy, id))!;
        const own = gross(buy);
        if (own.eq(value)) sum = sum.add(taken.cost);
        else if (value.isZero()) sum = sum.add(taken.cost.div(legs));
        else sum = sum.add(taken.cost.mul(own).div(value));
      }
      return sum;
    },
  };
}
