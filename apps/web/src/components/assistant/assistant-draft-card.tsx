"use client";

import { useLocale, useTranslations } from "next-intl";
import type {
  AssistantDraftItem,
  AssistantDraftSummary,
  AssistantStoredDraft,
} from "@portfolio/api-client";
import { Button } from "@/components/ui/button";
import { DepotName } from "@/components/transactions-table/row-parts";
import { formatDay } from "@/components/import-review/parts";
import { useOpenShellFlow } from "@/components/shell-add";
import { useRouter } from "@/i18n/navigation";
import { suppressNextHistoryBack } from "@/lib/back-to-close-stack";
import {
  clearAssistantReturn,
  currentAssistantReturnPath,
  setAssistantReturn,
} from "@/lib/assistant-return";
import { formatMoney } from "@/lib/utils";
import { formatDepotLabel, type DepotLabel } from "@/components/assistant/use-depot-directory";

/** More than one draft: this many rows in the compact list, then "+N more". */
const COMPACT_ROWS = 3;

const STATUS = {
  draft: "draftCard.notAdded",
  confirmed: "draftCard.added",
  discarded: "draftCard.discarded",
  deleted: "draftCard.gone",
} as const;

const isSummary = (d: AssistantStoredDraft): d is AssistantDraftSummary => d.status !== "deleted";

/**
 * The assistant's draft card (STRUCTURE-add §E "Draft", docs/assistant.md › "Draft card"): what
 * `propose_transactions` saved, read from the stored import, never from the model's text. A
 * draft still waiting shows its first item(s), the depot, the duplicate check and two ways on:
 * **Review draft** (`reviewPath`: Activity's drafts, or the import's review page) and, for one
 * draft, **Edit by hand** (not in the ledger yet: the "+" overlay's By hand flow with
 * `?draft=<importId>`, which By hand prefills from) or **Edit** (already written as a draft row:
 * that transaction's edit page, never By hand, which would add it twice). Once booked, discarded or gone it only says so.
 *
 * Amounts are the stored decimal strings, formatted, never recomputed (a missing total stays
 * missing). `name` and `symbol` come from the model's proposal and render as text only.
 */
export function DraftCard({
  draft,
  depots,
  docked,
  onLeave,
}: {
  draft: AssistantStoredDraft;
  depots?: Map<string, DepotLabel> | null;
  /** The desktop dock: the page stays beside it, so navigating leaves the dock open. */
  docked?: boolean;
  /** Close the phone page before navigating away from it. */
  onLeave?: () => void;
}) {
  const t = useTranslations("Assistant");
  const router = useRouter();
  const openFlow = useOpenShellFlow();
  const summary = isSummary(draft) ? draft : null;
  const status = draft.status;

  // The phone page is a dialog with a history entry of its own: leave it before going on, without
  // the Back its close would otherwise take (that Back would cancel a push, or stack two dialogs).
  const leave = () => {
    if (docked) return;
    suppressNextHistoryBack();
    onLeave?.();
  };
  const go = (path: string) => {
    leave();
    router.push(path);
  };

  const count = summary?.draftCount ?? 0;
  const single = summary && count === 1 ? summary.items[0] : undefined;
  const depot =
    summary && summary.portfolioId !== null ? depots?.get(summary.portfolioId) : undefined;

  return (
    <div
      role="group"
      aria-label={t("draftCard.label")}
      className="grid grid-cols-[minmax(0,1fr)] gap-2.5 rounded-box px-3.5 py-3 shadow-[inset_0_0_0_1px_var(--line-strong)]"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-body-sm">
        <span className="text-muted-foreground">
          {summary ? t("draftCard.title", { count }) : t("draftCard.titleGone")}
        </span>
        <span className={status === "draft" ? "text-muted-foreground" : "font-medium"}>
          {t(STATUS[status])}
        </span>
      </div>

      {summary && status === "draft" && (
        <>
          {single ? (
            <DraftItemFull item={single} />
          ) : (
            <ul className="grid grid-cols-[minmax(0,1fr)] gap-1.5">
              {summary.items.slice(0, COMPACT_ROWS).map((item, i) => (
                <li key={i}>
                  <DraftItemRow item={item} />
                </li>
              ))}
              {count > Math.min(summary.items.length, COMPACT_ROWS) && (
                <li className="text-body-sm text-muted-foreground">
                  {t("draftCard.more", {
                    count: count - Math.min(summary.items.length, COMPACT_ROWS),
                  })}
                </li>
              )}
            </ul>
          )}

          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-body-sm">
            {summary.portfolioId === null ? (
              <span className="text-muted-foreground">{t("draftCard.depotInReview")}</span>
            ) : depot ? (
              <DepotName name={formatDepotLabel(depot)} code={depot.code} className="font-medium" />
            ) : null}
            {(summary.portfolioId === null || depot) && (
              <span aria-hidden className="text-muted-foreground">
                ·
              </span>
            )}
            <span
              className={summary.likelyDuplicates > 0 ? "font-medium" : "text-muted-foreground"}
            >
              {summary.likelyDuplicates > 0
                ? t("draftCard.duplicates", { count: summary.likelyDuplicates })
                : t("draftCard.noDuplicates")}
            </span>
          </div>

          <div className="flex flex-wrap gap-2 pt-0.5">
            <Button
              type="button"
              className="flex-[1_1_9rem]"
              onClick={() => {
                // The import review page and Activity's drafts (a materialized draft) both hand
                // the user back to the chat once nothing is left to review.
                if (
                  summary.reviewPath.startsWith("/transactions/import/") ||
                  summary.materialized
                ) {
                  setAssistantReturn(summary.importId, currentAssistantReturnPath());
                } else {
                  clearAssistantReturn();
                }
                go(summary.reviewPath);
              }}
            >
              {t("draftCard.review")}
            </Button>
            {/* A draft already in the ledger is edited where it is: By hand would add it twice. */}
            {count === 1 && summary.materialized && summary.transactionId && (
              <Button
                type="button"
                variant="outline"
                className="flex-[1_1_9rem]"
                onClick={() => {
                  clearAssistantReturn();
                  go(`/transactions/${summary.transactionId}/edit`);
                }}
              >
                {t("draftCard.editDraft")}
              </Button>
            )}
            {count === 1 && !summary.materialized && (
              <Button
                type="button"
                variant="outline"
                className="flex-[1_1_9rem]"
                onClick={() => {
                  leave();
                  openFlow("manual", { draft: summary.importId });
                }}
              >
                {t("draftCard.editByHand")}
              </Button>
            )}
          </div>
        </>
      )}

      {status === "confirmed" && (
        <Button
          type="button"
          variant="link"
          className="h-auto justify-self-start p-0"
          onClick={() => go("/transactions")}
        >
          {t("draftCard.seeActivity")}
        </Button>
      )}
    </div>
  );
}

function useItemText(item: AssistantDraftItem) {
  const tt = useTranslations("TxType");
  const locale = useLocale();
  const type = tt.has(item.type) ? tt(item.type) : item.type;
  // Shown to the precision stored (a fund's unit price, a fraction of a coin), never rounded to
  // cents: the line has to read as the draft the review will show.
  const money = (s: string) => {
    const n = Number(s);
    return Number.isFinite(n)
      ? formatMoney(n, item.currency, locale, { maximumFractionDigits: 8 })
      : `${s} ${item.currency}`;
  };
  const quantity = (s: string) => {
    const n = Number(s);
    return Number.isFinite(n)
      ? new Intl.NumberFormat(locale, { maximumFractionDigits: 8 }).format(n)
      : s;
  };
  return { type, money, quantity, locale };
}

/** One draft drawn in full: type · symbol and name, the total, then quantity × price + fees · date. */
function DraftItemFull({ item }: { item: AssistantDraftItem }) {
  const t = useTranslations("Assistant");
  const { type, money, quantity, locale } = useItemText(item);
  const parts: string[] = [];
  if (Number(item.quantity) !== 0) parts.push(`${quantity(item.quantity)} × ${money(item.price)}`);
  else if (Number(item.price) !== 0) parts.push(money(item.price));
  if (Number(item.fees) !== 0) parts.push(`+ ${t("draftCard.fees", { amount: money(item.fees) })}`);
  if (item.tax !== null && Number(item.tax) !== 0)
    parts.push(`· ${t("draftCard.tax", { amount: money(item.tax) })}`);
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-0.5">
      <div className="flex items-start gap-3">
        <span className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)]">
          <span className="truncate text-body font-medium">
            {item.symbol ? `${type} · ${item.symbol}` : type}
          </span>
          {item.name && (
            <span className="truncate text-body-sm text-muted-foreground">{item.name}</span>
          )}
        </span>
        {item.total !== null && (
          <b className="shrink-0 text-body font-medium tabular">{money(item.total)}</b>
        )}
      </div>
      <p className="text-body-sm text-muted-foreground tabular">
        {[parts.join(" "), formatDay(item.date, locale)].filter(Boolean).join(" · ")}
      </p>
      {item.likelyDuplicate && (
        <p className="text-body-sm font-medium">{t("draftCard.itemDuplicate")}</p>
      )}
    </div>
  );
}

/** One draft in the compact list: type · symbol (or name), date, and the total when stated. */
function DraftItemRow({ item }: { item: AssistantDraftItem }) {
  const t = useTranslations("Assistant");
  const { type, money, locale } = useItemText(item);
  return (
    <div className="flex items-baseline gap-3 text-body-sm">
      <span className="min-w-0 flex-1 truncate">
        <span className="font-medium">{`${type} · ${item.symbol ?? item.name ?? "—"}`}</span>
        <span className="text-muted-foreground">{` · ${formatDay(item.date, locale, false)}`}</span>
        {item.likelyDuplicate && (
          <span className="text-muted-foreground">{` · ${t("draftCard.itemDuplicateShort")}`}</span>
        )}
      </span>
      {item.total !== null && <span className="shrink-0 tabular">{money(item.total)}</span>}
    </div>
  );
}
