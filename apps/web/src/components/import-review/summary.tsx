"use client";

import { useTranslations } from "next-intl";
import { LOW_CONFIDENCE_THRESHOLD } from "@portfolio/api-client";
import { cn } from "@/lib/utils";
import { LABEL, type confirmOutcome } from "./parts";

export type ConfirmOutcome = ReturnType<typeof confirmOutcome>;

interface OutcomeRow {
  key: string;
  count: number;
  label: string;
  note?: string;
}

/** The rows of "What happens on Confirm". Added is always shown; the rest only when they apply. */
export function useOutcomeRows(outcome: ConfirmOutcome, mappingCount: number): OutcomeRow[] {
  const t = useTranslations("Import.review.summary");
  const pct = Math.round(LOW_CONFIDENCE_THRESHOLD * 100);
  const attentionParts = [
    outcome.costBasis > 0 ? t("costBasisCount", { count: outcome.costBasis }) : null,
    outcome.lowConfidence > 0 ? t("lowCount", { count: outcome.lowConfidence, pct }) : null,
  ].filter(Boolean);
  const rows: OutcomeRow[] = [
    {
      key: "added",
      count: outcome.added,
      label: t("added", { count: outcome.added }),
      note:
        outcome.addedAnyway > 0 ? t("addedAnywayNote", { count: outcome.addedAnyway }) : undefined,
    },
    {
      key: "skipped",
      count: outcome.duplicates,
      label: t("skipped", { count: outcome.duplicates }),
      // "Add anyway" is not offered on the very same record, so don't point at it when
      // every skipped draft is one.
      note: outcome.duplicates > outcome.sameRecords ? t("skippedNote") : undefined,
    },
    {
      key: "enrich",
      count: outcome.enrichments,
      label: t("enrich", { count: outcome.enrichments }),
      note: t("enrichNote"),
    },
    {
      key: "attention",
      count: outcome.attention,
      label: t("attention", { count: outcome.attention }),
      note: attentionParts.join(" · "),
    },
    {
      key: "mapping",
      count: mappingCount,
      label: t("mapping", { count: mappingCount }),
      note: t("mappingNote"),
    },
  ];
  return rows.filter((r) => r.key === "added" || r.count > 0);
}

/**
 * The review's first box (issue #1357): how many drafts there are, what Confirm will do with
 * them, and where they go. Three columns from a 1152px content width; two below that, with the
 * target and the buttons on their own row; on phones one column whose outcome rows are compact
 * pills and whose buttons move to the bar at the bottom of the screen.
 */
export function ReviewSummary({
  draftCount,
  outcome,
  mappingCount,
  target,
  actions,
}: {
  draftCount: number;
  outcome: ConfirmOutcome;
  mappingCount: number;
  /** The "Import into" picker, when there is more than one portfolio to choose from. */
  target?: React.ReactNode;
  /** Discard and Confirm. */
  actions: React.ReactNode;
}) {
  const t = useTranslations("Import");
  const ts = useTranslations("Import.review.summary");
  const rows = useOutcomeRows(outcome, mappingCount);

  return (
    <section
      aria-labelledby="import-review-drafts"
      data-testid="import-review-summary"
      className="grid grid-cols-1 gap-3 rounded-box bg-card p-3.5 @2xl:grid-cols-2 @2xl:gap-x-8 @2xl:gap-y-4 @2xl:p-[1.15rem] @6xl:grid-cols-[minmax(0,1.1fr)_minmax(0,1.6fr)_minmax(0,1.2fr)]"
    >
      <div className="min-w-0">
        <h2 id="import-review-drafts" className={LABEL}>
          {ts("drafts")}
        </h2>
        <p className="tabular mt-1 text-display font-light @2xl:text-hero">
          {t("draftCount", { count: draftCount })}
        </p>
        <p className="mt-1 hidden text-body-sm text-muted-foreground @2xl:block">
          {t("reviewHint")}
        </p>
      </div>

      <div className="min-w-0">
        <h3 className={cn(LABEL, "hidden @2xl:block")}>{ts("onConfirm")}</h3>
        {/* Phones: compact pills. */}
        <ul aria-label={ts("onConfirm")} className="flex flex-wrap gap-1.5 @2xl:hidden">
          {rows.map((r) => (
            <li
              key={r.key}
              className="inline-flex items-baseline gap-1 rounded-pill bg-card-2 px-2.5 py-0.5 text-body-sm"
            >
              <b className="tabular font-semibold">{r.count}</b>
              {r.label}
            </li>
          ))}
        </ul>
        {/* From 672px: two columns of count, label and note. */}
        <ul className="mt-2 hidden grid-cols-2 gap-x-6 @2xl:grid">
          {rows.map((r) => (
            <li
              key={r.key}
              className="grid grid-cols-[2rem_minmax(0,1fr)] items-baseline gap-x-2.5 border-t border-line py-2"
            >
              <span className="tabular text-right text-heading font-light">{r.count}</span>
              <span className="text-body-sm">{r.label}</span>
              {r.note ? (
                <span className="col-start-2 text-body-sm text-muted-foreground">{r.note}</span>
              ) : null}
            </li>
          ))}
        </ul>
      </div>

      {target || actions ? (
        <div
          className={cn(
            target ? "flex" : "hidden tab:flex",
            "min-w-0 flex-col gap-2.5 @2xl:col-span-2 @2xl:flex-row @2xl:items-end @6xl:col-span-1 @6xl:flex-col @6xl:items-stretch",
          )}
        >
          {target ? (
            <div className="flex min-w-0 items-center gap-3 @2xl:flex-1 @2xl:flex-col @2xl:items-stretch @2xl:gap-1.5 @6xl:flex-none">
              <span className="shrink-0 text-body-sm text-muted-foreground">
                {t("targetPortfolio")}
              </span>
              <div className="min-w-0 flex-1">{target}</div>
            </div>
          ) : null}
          {actions}
        </div>
      ) : null}
    </section>
  );
}
