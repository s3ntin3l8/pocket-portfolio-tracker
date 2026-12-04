import { BentoBox } from "@/components/holdings/bento-box";
import { KvRow } from "@/components/instrument/kv-row";

/** One already-formatted key-value row of the income box. */
export interface IncomeKvRow {
  label: string;
  value: string;
  note?: string | null;
}

/**
 * The instrument page's "Income from this position" box (the agreed sketch): the lifetime
 * dividends or coupons as the box's large figure (ink: income is a fact, not a gain or loss),
 * then key-value rows for yield on cost, the payment rows (last payment, next ex-dividend, see
 * `lib/instrument-income.ts`) and, for a bond, its coupon and maturity. Pure
 * presentation: the section passes already-formatted strings, all in ink (income is not a gain).
 */
export function InstrumentIncomeCard({
  title,
  dividendsReceived,
  receivedCaption,
  emptyMessage,
  yieldOnCost,
  yieldTitle,
  yieldCaption,
  paymentRows = [],
  bondInfo,
  className,
}: {
  title: string;
  /** Formatted lifetime dividends/coupons received for this instrument, or null when the
   *  position has never paid income (renders `emptyMessage` instead). */
  dividendsReceived: string | null;
  receivedCaption: string;
  emptyMessage: string;
  /** Formatted yield-on-cost, or null when it isn't computable (e.g. zero cost basis). */
  yieldOnCost: string | null;
  yieldTitle: string;
  yieldCaption: string;
  /** Last payment and the next announced ex-dividend date. */
  paymentRows?: readonly IncomeKvRow[];
  /** Bond coupon rate + maturity date (already formatted). We surface the *terms*, not a
   *  computed next-payment date: coupon dates are counted back from maturity, not announced,
   *  and drift for month-end maturities (#1383), so a "next coupon" date would be a guess. */
  bondInfo?: { label: string; couponRate: string; maturityDate: string } | null;
  className?: string;
}) {
  return (
    <BentoBox title={title} className={className}>
      {dividendsReceived !== null ? (
        <div className="grid gap-0.5">
          <p className="tabular whitespace-nowrap text-display font-light">{dividendsReceived}</p>
          <p className="text-body-sm text-muted-foreground">{receivedCaption}</p>
        </div>
      ) : (
        <p className="text-body-sm text-muted-foreground">{emptyMessage}</p>
      )}
      {(yieldOnCost !== null && dividendsReceived !== null) ||
      paymentRows.length > 0 ||
      bondInfo ? (
        <dl className="grid">
          {yieldOnCost !== null && dividendsReceived !== null && (
            <KvRow label={yieldTitle} note={yieldCaption}>
              {yieldOnCost}
            </KvRow>
          )}
          {paymentRows.map((row) => (
            <KvRow key={row.label} label={row.label} note={row.note ?? undefined}>
              {row.value}
            </KvRow>
          ))}
          {bondInfo && (
            <KvRow label={bondInfo.label}>
              {bondInfo.couponRate} · {bondInfo.maturityDate}
            </KvRow>
          )}
        </dl>
      ) : null}
    </BentoBox>
  );
}
