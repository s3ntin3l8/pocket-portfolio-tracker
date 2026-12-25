"use client";

import * as React from "react";
import { useLocale, useTranslations } from "next-intl";
import type { Transaction, UpcomingPayment } from "@portfolio/api-client";
import { KvRows, type KvRow } from "@/components/insights/kv-rows";
import {
  ReportDetailOverlay,
  useReportDetail,
  refreshFromDetail,
} from "@/components/reports/frame/report-detail";
import { PAY_PARAM, type IncomeEventRow } from "@/components/income/timeline-shared";
import { DepotName } from "@/components/transactions-table/row-parts";
import { txAmount, txNetAmount, type TxRow } from "@/components/transactions-table";
import { showSaveToast } from "@/components/ui/save-toast";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Link, useRouter } from "@/i18n/navigation";
import { useApiClient } from "@/lib/api";
import {
  STATE_BASIS_KEY,
  STATE_LABEL_KEY,
  findUpcoming,
  isUpcomingKey,
  paymentState,
} from "@/lib/reports/income";
import type { DepotCode as DepotCodeValue } from "@/lib/holdings-map/depot-code";
import { formatMoney } from "@/lib/utils";

export interface PaymentDepot {
  name: string;
  code?: DepotCodeValue;
}

/** A received payment as the overlay knows it: the page's event row, the fetched transaction
 *  (gross, tax, source), or both. */
/** Transaction types the Income report counts as a payment. */
const INCOME_TYPES = new Set(["dividend", "coupon", "interest", "bonus_cash"]);

type Fetched = { status: "ok"; tx: TxRow } | { status: "missing" };

const longDate = (iso: string, locale: string) =>
  new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${iso.slice(0, 10)}T00:00:00Z`));

function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <h3 className="text-micro font-semibold uppercase tracking-label text-muted-foreground">
      {children}
    </h3>
  );
}

function Hero({ label, value, sub }: { label: string; value: string; sub?: React.ReactNode }) {
  return (
    <div className="grid gap-1">
      <span className="text-body-sm text-muted-foreground">{label}</span>
      <span className="tabular text-hero font-light">{value}</span>
      {sub && <span className="text-body-sm text-muted-foreground">{sub}</span>}
    </div>
  );
}

/**
 * The Income report's payment overlay (`?pay=`, STRUCTURE-reports rounds 5 and 8). One param,
 * two kinds of payment:
 * - a received payment (`?pay=<transaction id>`): what came in, the gross/tax/fee breakdown of
 *   its transaction (fetched by id when the overlay opens), the depot and source, and Edit /
 *   Delete as on Activity;
 * - an upcoming payment (`?pay=c-<instrument>-<date>`, `upcomingKey`): the expected amount,
 *   whether the issuer announced it or it is projected, and that it is not received yet.
 * An id the page cannot resolve leaves the overlay closed.
 */
export function IncomePaymentOverlay({
  upcoming,
  events,
  depots,
}: {
  upcoming: UpcomingPayment[];
  /** The received rows the page holds (a deep link to an older one is fetched by id). */
  events: IncomeEventRow[];
  depots: Map<string, PaymentDepot>;
}) {
  const t = useTranslations("Income");
  const tt = useTranslations("TxType");
  const locale = useLocale();
  const api = useApiClient();
  const { value, close } = useReportDetail(PAY_PARAM);
  const [fetched, setFetched] = React.useState<Map<string, Fetched>>(new Map());

  const received = value !== null && !isUpcomingKey(value) ? value : null;
  // One request per payment id: not yet in `fetched` means loading.
  const inFlight = React.useRef(new Set<string>());
  React.useEffect(() => {
    if (!received || fetched.has(received) || inFlight.current.has(received)) return;
    inFlight.current.add(received);
    const settle = (result: Fetched) => {
      inFlight.current.delete(received);
      setFetched((prev) => new Map(prev).set(received, result));
    };
    api
      .listNetworthTransactionsByIds([received])
      .then((rows: Transaction[]) => {
        // Only an income row is a payment: any other transaction id stays closed.
        const tx = rows.find((r) => r.id === received && INCOME_TYPES.has(r.type));
        settle(tx ? { status: "ok", tx: tx as unknown as TxRow } : { status: "missing" });
      })
      .catch(() => settle({ status: "missing" }));
  }, [received, fetched, api]);

  const eventOf = (id: string) => events.find((e) => !e.status && e.transactionId === id) ?? null;
  const txOf = (id: string) => {
    const f = fetched.get(id);
    return f?.status === "ok" ? f.tx : null;
  };
  const typeLabel = (type: string) => (tt.has(type) ? tt(type) : type);

  const title = (key: string) => {
    const up = findUpcoming(upcoming, key);
    if (up) return `${typeLabel(up.kind)} · ${up.symbol}`;
    const ev = eventOf(key);
    const tx = txOf(key);
    const type = ev?.type ?? tx?.type ?? "";
    const symbol = ev?.symbol ?? tx?.instrument?.symbol ?? null;
    if (!type) return t("pay.title");
    return symbol ? `${typeLabel(type)} · ${symbol}` : typeLabel(type);
  };

  const description = (key: string) => {
    const up = findUpcoming(upcoming, key);
    if (up)
      return [up.displayName ?? up.name, longDate(up.date, locale)].filter(Boolean).join(" · ");
    const ev = eventOf(key);
    const tx = txOf(key);
    const name = ev?.displayName ?? ev?.name ?? tx?.instrument?.displayName ?? tx?.instrument?.name;
    const date = ev?.date ?? tx?.executedAt;
    return [name, date ? longDate(date, locale) : null].filter(Boolean).join(" · ") || null;
  };

  return (
    <ReportDetailOverlay
      param={PAY_PARAM}
      title={title}
      description={description}
      footer={(key) => {
        if (isUpcomingKey(key)) {
          return (
            <Button variant="outline" onClick={close}>
              {t("pay.done")}
            </Button>
          );
        }
        const tx = txOf(key);
        return tx ? (
          <ReceivedActions
            tx={tx}
            onDeleted={() => {
              // Forward must not bring a deleted payment back from this cache.
              setFetched((prev) => new Map(prev).set(key, { status: "missing" }));
              close();
            }}
          />
        ) : null;
      }}
    >
      {(key) => {
        const up = findUpcoming(upcoming, key);
        if (up) return <UpcomingDetail payment={up} depots={depots} />;
        if (isUpcomingKey(key)) return null;
        const ev = eventOf(key);
        const f = fetched.get(key);
        // Closed only once the id is known not to be a payment; while a deep-linked payment
        // the page does not hold is loading, the panel opens with its skeleton.
        if (!ev && f?.status === "missing") return null;
        return (
          <ReceivedDetail
            event={ev}
            tx={f?.status === "ok" ? f.tx : null}
            loading={!f}
            depots={depots}
          />
        );
      }}
    </ReportDetailOverlay>
  );
}

function UpcomingDetail({
  payment,
  depots,
}: {
  payment: UpcomingPayment;
  depots: Map<string, PaymentDepot>;
}) {
  const t = useTranslations("Income");
  const locale = useLocale();
  const m = (n: number | string) => formatMoney(Number(n), payment.currency, locale);
  const state = paymentState(payment.status);
  const paidInto = (payment.portfolioIds ?? [])
    .map((id) => ({ id, depot: depots.get(id) }))
    .filter((entry): entry is { id: string; depot: PaymentDepot } => Boolean(entry.depot));
  const rows: KvRow[] = [
    {
      key: "status",
      label: t("pay.status"),
      value: t(STATE_LABEL_KEY[state]),
      sub: t("pay.notReceived"),
    },
    ...(paidInto.length > 0
      ? [
          {
            key: "paidInto",
            label: t("pay.paidInto"),
            value:
              paidInto.length === 1 ? (
                <DepotName name={paidInto[0].depot.name} code={paidInto[0].depot.code} />
              ) : (
                <span className="flex flex-col items-end gap-1">
                  {paidInto.map(({ id, depot }) => (
                    <DepotName key={id} name={depot.name} code={depot.code} />
                  ))}
                </span>
              ),
          },
        ]
      : []),
    ...(payment.perShare && payment.quantity
      ? [
          {
            key: "perShare",
            label: t("pay.perShare"),
            value: m(payment.perShare),
            sub: t("pay.shares", {
              shares: new Intl.NumberFormat(locale, { maximumFractionDigits: 4 }).format(
                Number(payment.quantity),
              ),
            }),
          },
        ]
      : []),
    { key: "counts", label: t("pay.countsAs"), value: t("pay.countsAsIncome") },
  ];
  return (
    <div className="grid gap-4" data-testid="upcoming-payment">
      <Hero label={t("pay.expected")} value={m(payment.amount)} sub={t(STATE_BASIS_KEY[state])} />
      <KvRows rows={rows} />
      <p className="text-body-sm text-muted-foreground">{t("pay.movesWhenPaid")}</p>
    </div>
  );
}

function ReceivedDetail({
  event,
  tx,
  loading,
  depots,
}: {
  event: IncomeEventRow | null;
  tx: TxRow | null;
  loading: boolean;
  depots: Map<string, PaymentDepot>;
}) {
  const t = useTranslations("Income");
  const tx_ = useTranslations("Transactions");
  const locale = useLocale();
  // A deep link to a payment the page does not hold: nothing to show until it loads.
  if (!event && !tx) {
    return (
      <div className="grid gap-3" data-testid="received-payment-loading" aria-busy="true">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-10 w-40" />
        <Skeleton className="h-5 w-full" />
        <Skeleton className="h-5 w-full" />
      </div>
    );
  }
  const currency = (event?.currency ?? tx?.currency)!;
  const m = (n: number | string) => formatMoney(Number(n), currency, locale);
  // The net figure is the API's own (`/income` events are net of fees and withholding); only a
  // deep link to a payment the page does not hold falls back to the transaction's cash flow.
  const net = event ? Number(event.amount) : tx ? txNetAmount(tx) : 0;
  const portfolioId = event?.portfolioId ?? tx?.portfolioId ?? null;
  const depot = portfolioId ? depots.get(portfolioId) : undefined;
  const tax = tx?.tax ? Number(tx.tax) : 0;
  const fees = tx ? Number(tx.fees) : 0;
  const qty = tx ? Number(tx.quantity) : 0;
  const sourceLabel = (source: string) =>
    tx_.has(`sources.${source}`) ? tx_(`sources.${source}`) : tx_("sourcesOther");

  return (
    <div className="grid gap-4" data-testid="received-payment">
      <Hero label={t("pay.netReceived")} value={m(net)} />
      <section className="grid gap-1">
        <SectionTitle>{t("pay.breakdown")}</SectionTitle>
        {tx ? (
          <KvRows
            rows={[
              {
                key: "gross",
                label: t("pay.gross"),
                value: m(txAmount(tx)),
                sub:
                  qty > 0
                    ? `${new Intl.NumberFormat(locale, { maximumFractionDigits: 4 }).format(qty)} × ${m(tx.price)}`
                    : undefined,
              },
              ...(tax !== 0 ? [{ key: "tax", label: t("pay.withholding"), value: m(-tax) }] : []),
              ...(fees !== 0 ? [{ key: "fees", label: t("pay.fees"), value: m(-fees) }] : []),
              { key: "net", label: t("pay.net"), value: m(net) },
            ]}
          />
        ) : loading ? (
          <div className="grid gap-2" aria-hidden>
            <Skeleton className="h-5 w-full" />
            <Skeleton className="h-5 w-full" />
          </div>
        ) : (
          <p className="text-body-sm text-muted-foreground">{t("pay.breakdownUnavailable")}</p>
        )}
      </section>
      <section className="grid gap-1">
        <SectionTitle>{t("pay.details")}</SectionTitle>
        <KvRows
          rows={[
            {
              key: "depot",
              label: t("pay.depot"),
              value: depot ? <DepotName name={depot.name} code={depot.code} /> : "—",
            },
            ...(tx
              ? [{ key: "source", label: t("pay.source"), value: sourceLabel(tx.source) }]
              : []),
            { key: "counts", label: t("pay.countsAs"), value: t("pay.countsAsIncome") },
          ]}
        />
      </section>
    </div>
  );
}

/** Edit and Delete, as the Activity sheet offers them. Delete asks once more before it acts. */
function ReceivedActions({ tx, onDeleted }: { tx: TxRow; onDeleted: () => void }) {
  const t = useTranslations("Income");
  const api = useApiClient();
  const router = useRouter();
  const [confirming, setConfirming] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  const remove = async () => {
    setBusy(true);
    try {
      await api.deleteTransaction(tx.portfolioId, tx.id);
      onDeleted();
      refreshFromDetail(router);
      showSaveToast({ message: t("pay.deleted") });
    } catch {
      showSaveToast({ message: t("pay.deleteFailed"), tone: "failure" });
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  };

  return (
    <div className="flex flex-wrap justify-end gap-2.5">
      {confirming ? (
        <>
          <Button variant="outline" onClick={() => setConfirming(false)} disabled={busy}>
            {t("pay.cancel")}
          </Button>
          <Button variant="destructive" onClick={() => void remove()} disabled={busy}>
            {t("pay.confirmDelete")}
          </Button>
        </>
      ) : (
        <>
          <Button variant="outline" onClick={() => setConfirming(true)}>
            {t("pay.delete")}
          </Button>
          <Button asChild>
            <Link href={`/transactions/${tx.id}/edit`}>{t("pay.edit")}</Link>
          </Button>
        </>
      )}
    </div>
  );
}
