"use client";

import { useState } from "react";
import Decimal from "decimal.js";
import { ChevronUp } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { cn, formatDate } from "@/lib/utils";
import { formatMoney, type ReceiptFigures, type ReceiptLine } from "./totals";
import { DepotMark, type DepotOption } from "./depot-field";
import { Collapsible } from "@/components/ui/collapsible";

/** Everything a receipt shows, worked out once by the form. */
export interface ReceiptModel {
  type: string;
  figures: ReceiptFigures;
  currency: string;
  /** The picked instrument's symbol (none for cash types or before one is picked). */
  symbol: string | null;
  depot: DepotOption | null;
  date: string;
  /** "You will hold 56.2673 in this depot" / "Leaves 4 in this depot", when known. */
  after: string | null;
  /** The total in the display currency, when the currencies differ and a rate is known. */
  converted: { amount: Decimal; currency: string; rate: string } | null;
}

/** An amount in its currency; a price keeps every decimal it was typed with. */
function useMoney() {
  const locale = useLocale();
  return (d: Decimal, currency: string, exact = false) => {
    const dp = exact ? Math.min(Math.max(d.decimalPlaces(), 2), 8) : undefined;
    const n = d.toNumber();
    if (!currency) return new Intl.NumberFormat(locale).format(n);
    try {
      return new Intl.NumberFormat(locale, {
        style: "currency",
        currency,
        ...(dp !== undefined && currency !== "IDR"
          ? { minimumFractionDigits: 2, maximumFractionDigits: dp }
          : {}),
        ...(dp !== undefined && currency === "IDR" ? { maximumFractionDigits: dp } : {}),
      }).format(n);
    } catch {
      return formatMoney(n, currency, locale);
    }
  };
}

function useQuantity() {
  const locale = useLocale();
  return (d: Decimal) =>
    new Intl.NumberFormat(locale, { maximumFractionDigits: 8 }).format(d.toNumber());
}

/** The receipt's words, shared by its three sizes. */
function useReceiptText(model: ReceiptModel) {
  const t = useTranslations("ByHand.receipt");
  const tt = useTranslations("TxType");
  const money = useMoney();
  const qty = useQuantity();
  const { figures: f, currency } = model;
  const typeLabel = tt(model.type);
  const heading = model.symbol ? `${typeLabel} · ${model.symbol}` : typeLabel;
  const dash = "—";

  const lineLabel = (line: ReceiptLine) =>
    line.key === "subtotal"
      ? f.quantity && f.price
        ? `${qty(f.quantity)} × ${money(f.price, currency, true)}`
        : t("line.quantityPrice")
      : {
          fees: t("line.fees"),
          tax: t("line.tax"),
          gross: t("line.gross"),
          principal: t("line.principal"),
          margin: t("line.margin"),
          amount: t("line.amount"),
        }[line.key];
  const lineValue = (line: ReceiptLine) =>
    line.amount
      ? `${line.minus && !line.amount.isZero() ? "−" : ""}${money(line.amount, currency)}`
      : dash;
  const total = f.total ? money(f.total, currency) : dash;

  // The first compact line: what is booked, in one sentence.
  let summary: string;
  if (!f.total) summary = `${typeLabel} · ${t("fillsShort")}`;
  else if (f.kind === "trade") {
    const fees = f.lines.find((l) => l.key === "fees")?.amount ?? new Decimal(0);
    summary = `${typeLabel} ${qty(f.quantity!)} × ${money(f.price!, currency, true)} ${
      model.type === "sell" ? "−" : "+"
    } ${t("feesAmount", { amount: money(fees, currency) })}`;
  } else if (f.kind === "transfer")
    summary = `${typeLabel} ${qty(f.quantity!)} × ${money(f.price!, currency, true)}`;
  else if (f.kind === "income") {
    const gross = f.lines.find((l) => l.key === "gross")?.amount ?? f.total;
    const tax = f.lines.find((l) => l.key === "tax")?.amount ?? new Decimal(0);
    summary = t("incomeSummary", {
      type: typeLabel,
      gross: money(gross, currency),
      tax: money(tax, currency),
    });
  } else summary = typeLabel;

  // The phone line: quantity × price = (the total stands beside it).
  const short =
    f.total && (f.kind === "trade" || f.kind === "transfer")
      ? `${typeLabel} ${qty(f.quantity!)} × ${money(f.price!, currency, true)} =`
      : typeLabel;

  const converted = model.converted
    ? {
        amount: `≈ ${money(model.converted.amount, model.converted.currency)}`,
        rate: t("rate", {
          rate: model.converted.rate,
          to: model.converted.currency,
          from: currency,
        }),
      }
    : null;

  return {
    t,
    heading,
    lineLabel,
    lineValue,
    total,
    totalLabel: {
      total: t("total.total"),
      receive: t("total.receive"),
      carried: t("total.carried"),
      received: t("total.received"),
    }[f.totalKey],
    summary,
    short,
    converted,
  };
}

function PlaceLine({ model, className }: { model: ReceiptModel; className?: string }) {
  const locale = useLocale();
  return (
    <span className={cn("flex min-w-0 items-center gap-1.5", className)}>
      {model.depot && <DepotMark depot={model.depot} small />}
      <span className="truncate">
        {[model.depot?.name, model.date ? formatDate(model.date, locale) : null]
          .filter(Boolean)
          .join(" · ")}
      </span>
    </span>
  );
}

/**
 * The full receipt (the side column from 1400px, and the phone's expanded receipt): type and
 * instrument, depot and date, what the depot holds afterwards, each line, the total, and the
 * total in the display currency with the rate it used.
 */
export function Receipt({ model, live = false }: { model: ReceiptModel; live?: boolean }) {
  const r = useReceiptText(model);
  return (
    <section
      aria-label={r.t("title")}
      aria-live={live ? "polite" : undefined}
      className="grid gap-4 text-body-sm"
    >
      <div className="grid gap-0.5">
        <span className="text-xs font-semibold uppercase tracking-label text-muted-foreground">
          {r.t("title")}
        </span>
        <b className="text-body font-medium">{r.heading}</b>
        <PlaceLine model={model} className="text-xs leading-5 text-muted-foreground" />
        {model.after ? (
          <span className="text-xs leading-5">{model.after}</span>
        ) : !model.figures.total ? (
          <span className="text-xs leading-5 text-muted-foreground">{r.t("fills")}</span>
        ) : null}
      </div>
      <dl className="grid">
        {model.figures.lines.map((line) => (
          <div key={line.key} className="flex min-h-7 items-baseline justify-between gap-3">
            <dt className="min-w-0 text-muted-foreground">{r.lineLabel(line)}</dt>
            <dd className="tabular whitespace-nowrap">{r.lineValue(line)}</dd>
          </div>
        ))}
        <div className="mt-2 flex items-baseline justify-between gap-3 border-t border-line pt-3">
          <dt>{r.totalLabel}</dt>
          <dd className="tabular whitespace-nowrap text-display font-light">{r.total}</dd>
        </div>
        {r.converted && (
          <div className="flex items-baseline justify-between gap-3 pt-1">
            <dt className="min-w-0 text-xs leading-5 text-muted-foreground">{r.converted.rate}</dt>
            <dd className="tabular whitespace-nowrap">{r.converted.amount}</dd>
          </div>
        )}
      </dl>
    </section>
  );
}

/**
 * The receipt in two lines (760–1399px, and in place outside the overlay): what is booked and
 * the total, then depot · date · what the depot holds afterwards and the display-currency
 * figure. Under the form, so it never pushes the fields out of view.
 */
export function ReceiptLines({
  model,
  live = false,
  className,
}: {
  model: ReceiptModel;
  live?: boolean;
  className?: string;
}) {
  const r = useReceiptText(model);
  return (
    <section
      aria-label={r.t("title")}
      aria-live={live ? "polite" : undefined}
      className={cn(
        "grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-4 gap-y-0.5",
        className,
      )}
    >
      <span className="truncate text-body-sm">{r.summary}</span>
      <b className="tabular whitespace-nowrap text-right text-lg font-medium">{r.total}</b>
      <span className="flex min-w-0 items-center gap-1.5 text-xs leading-5 text-muted-foreground">
        <PlaceLine model={model} className="shrink-0" />
        {model.after && <span className="truncate">· {model.after}</span>}
      </span>
      <span className="tabular whitespace-nowrap text-right text-xs leading-5 text-muted-foreground">
        {r.converted?.amount}
      </span>
    </section>
  );
}

/**
 * The phone's receipt: one line above the buttons ("Buy 10 × €128.44 = €1,285.40"); a tap
 * opens the full receipt above it.
 */
export function ReceiptPhone({ model }: { model: ReceiptModel }) {
  const r = useReceiptText(model);
  const [open, setOpen] = useState(false);
  return (
    <div>
      <Collapsible open={open}>
        <div className="pb-2">
          <div className="max-h-[55vh] overflow-y-auto overscroll-contain border-b border-border pb-3">
            <Receipt model={model} />
          </div>
        </div>
      </Collapsible>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex min-h-hit w-full items-center gap-2.5 text-left"
      >
        <span className="min-w-0 flex-1 truncate text-body-sm text-muted-foreground">
          {r.short}
          <span className="sr-only"> {open ? r.t("hide") : r.t("show")}</span>
        </span>
        <b className="tabular whitespace-nowrap text-lg font-medium">{r.total}</b>
        <ChevronUp
          aria-hidden
          className={cn("size-4 shrink-0 transition-transform", open && "rotate-180")}
        />
      </button>
    </div>
  );
}
