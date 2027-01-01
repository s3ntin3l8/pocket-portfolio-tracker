"use client";

import { useState, useCallback } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Pencil } from "lucide-react";
import { Spinner } from "@/components/ui/spinner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { BentoBox } from "@/components/holdings/bento-box";
import { BoxNote } from "@/components/insights/kv-rows";
import { NewCashWhatIf } from "@/components/insights/new-cash-what-if";
import { useApiClient } from "@/lib/api";
import { useRouter } from "@/i18n/navigation";
import { cn, formatFixed, formatPercentPoints } from "@/lib/utils";
import { assetClassSchema } from "@portfolio/schema";
import type { DriftRow, TargetWeight } from "@portfolio/api-client";

export interface RebalancingSlice {
  key: string;
  label: string;
  actualPct: number;
}

const ASSET_CLASS_OPTIONS: readonly string[] = [...assetClassSchema.options, "cash"];

/** A target row's input is kept as a string draft; empty or unparsable text counts as 0. */
function parseTargetDraft(draft: string): number {
  const pct = Number.parseFloat(draft);
  return Number.isFinite(pct) ? pct : 0;
}

/**
 * Rebalancing (sketch "Rebalancing"): one row per asset class with its current weight as an ink
 * bar, the saved target as a mark across it, and the drift in points; it flips to an inline
 * edit form on "Edit". Reuses the same
 * target-setting API (`getPortfolioTargets`/`putPortfolioTargets` or the networth-scoped
 * equivalents) as {@link TargetDialog} — this is a new presentation over the same
 * persistence, not a second target-setting implementation.
 */
export function RebalancingCard({
  portfolioId,
  slices,
  drift,
  className,
}: {
  /** Undefined = aggregate ("all portfolios") scope; set = single-portfolio scope. */
  portfolioId?: string;
  /** Asset-class allocation slices (same order/colors as the Holdings donut). */
  slices: RebalancingSlice[];
  /** Saved-target drift rows for the `asset_class` dimension, when the user has any. */
  drift?: DriftRow[];
  className?: string;
}) {
  const t = useTranslations("Insights.rebalancingCard");
  const td = useTranslations("TargetDialog");
  const tc = useTranslations("AssetClass");
  const locale = useLocale();
  const api = useApiClient();
  const router = useRouter();

  const [editing, setEditing] = useState(false);
  const [rows, setRows] = useState<{ key: string; label: string; draft: string }[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const driftByKey = new Map((drift ?? []).map((d) => [d.key, d]));
  const hasTargets = (drift ?? []).length > 0;
  const maxAbsDrift = (drift ?? []).reduce((m, d) => Math.max(m, Math.abs(d.driftPct)), 0);
  const onTarget = hasTargets && (drift ?? []).every((d) => d.status === "on_target");

  const assetClassLabel = useCallback(
    (key: string) => (ASSET_CLASS_OPTIONS.includes(key) ? (tc as (k: string) => string)(key) : key),
    [tc],
  );

  const fetchTargets = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const existing = portfolioId
        ? await api.getPortfolioTargets(portfolioId, "asset_class")
        : await api.getNetworthTargets("asset_class");
      const targetByKey = new Map(existing.map((tw) => [tw.key, tw.targetPct]));
      const heldKeys = new Set(slices.map((s) => s.key));
      const nextRows = slices.map((s) => ({
        key: s.key,
        label: s.label,
        draft: String(targetByKey.get(s.key) ?? Math.round(s.actualPct)),
      }));
      // A saved target for a bucket the user no longer holds still belongs in the form, so an
      // untouched save keeps it instead of dropping it.
      for (const tw of existing) {
        if (heldKeys.has(tw.key)) continue;
        nextRows.push({
          key: tw.key,
          label: assetClassLabel(tw.key),
          draft: String(tw.targetPct),
        });
      }
      setRows(nextRows);
    } catch {
      setError(td("loadError"));
    } finally {
      setLoading(false);
    }
  }, [api, portfolioId, slices, td, assetClassLabel]);

  function startEdit() {
    setEditing(true);
    void fetchTargets();
  }

  function resetToDefault() {
    const actualByKey = new Map(slices.map((s) => [s.key, Math.round(s.actualPct)]));
    setRows((prev) => prev.map((r) => ({ ...r, draft: String(actualByKey.get(r.key) ?? 0) })));
  }

  function updateRow(key: string, value: string) {
    setRows((prev) => prev.map((r) => (r.key === key ? { ...r, draft: value } : r)));
  }

  function addRow(key: string) {
    if (!key) return;
    setRows((prev) =>
      prev.some((r) => r.key === key)
        ? prev
        : [...prev, { key, label: assetClassLabel(key), draft: "0" }],
    );
  }

  const parsedTargets = rows.map((r) => ({ key: r.key, targetPct: parseTargetDraft(r.draft) }));
  const total = parsedTargets.reduce((acc, r) => acc + r.targetPct, 0);
  const sumOk = Math.abs(total - 100) <= 0.5;
  const availableClasses = ASSET_CLASS_OPTIONS.filter((key) => !rows.some((r) => r.key === key));

  async function handleSave() {
    if (!sumOk) return;
    setSaving(true);
    setError(null);
    try {
      const targets: TargetWeight[] = parsedTargets.filter((r) => r.targetPct !== 0);
      if (portfolioId) {
        await api.putPortfolioTargets(portfolioId, "asset_class", targets);
      } else {
        await api.putNetworthTargets("asset_class", targets);
      }
      setEditing(false);
      router.refresh();
    } catch {
      setError(td("saveError"));
    } finally {
      setSaving(false);
    }
  }

  const editButton = (
    <div className="flex shrink-0 items-center gap-2">
      {hasTargets && (
        <span className="whitespace-nowrap rounded-pill px-2.5 text-body-sm text-muted-foreground shadow-[inset_0_0_0_1px_var(--line-strong)]">
          {t("drift", { pct: formatPercentPoints(maxAbsDrift, locale, 1) })}
        </span>
      )}
      <Button
        variant="outline"
        size="sm"
        className="-my-2.5"
        onClick={startEdit}
        disabled={editing}
      >
        <Pencil />
        {t("edit")}
      </Button>
    </div>
  );

  return (
    <BentoBox title={t("title")} aside={editButton} className={className}>
      <p className="-mt-2 text-body-sm text-muted-foreground">
        {editing
          ? t("editSubtitle")
          : t("subtitle", { status: onTarget ? t("statusOnTarget") : t("statusDrifting") })}
      </p>

      {error && (
        <p role="alert" className="text-body-sm text-destructive">
          {error}
        </p>
      )}

      {editing ? (
        loading ? (
          <div className="flex justify-center py-6">
            <Spinner size="md" className="text-muted-foreground" />
          </div>
        ) : (
          <div className="grid gap-2">
            {rows.map((row) => (
              <label
                key={row.key}
                className="flex items-center gap-3 border-t border-line pt-2 text-body"
              >
                <span className="min-w-0 flex-1 truncate">{row.label}</span>
                <span className="flex w-28 items-center gap-1.5">
                  <Input
                    type="text"
                    inputMode="decimal"
                    value={row.draft}
                    placeholder="0"
                    className="px-3 text-right tabular"
                    onChange={(e) => updateRow(row.key, e.target.value)}
                  />
                  <span className="shrink-0 text-body-sm text-muted-foreground">%</span>
                </span>
              </label>
            ))}

            {availableClasses.length > 0 && (
              <Select
                aria-label={td("addAssetClass")}
                value=""
                onChange={(e) => addRow(e.target.value)}
              >
                <option value="">{td("addAssetClass")}</option>
                {availableClasses.map((key) => (
                  <option key={key} value={key}>
                    {assetClassLabel(key)}
                  </option>
                ))}
              </Select>
            )}

            <div className="grid gap-2 border-t border-line pt-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-body-sm">
                <Button variant="ghost" size="sm" className="-ml-3.5" onClick={resetToDefault}>
                  {t("reset")}
                </Button>
                <span
                  className={cn(
                    "tabular",
                    sumOk ? "text-muted-foreground" : "font-medium text-destructive",
                  )}
                >
                  {td("total")}: {formatPercentPoints(total, locale, 1)}{" "}
                  {!sumOk && td("mustEqual100")}
                </span>
              </div>
              <div className="flex justify-end gap-2">
                <Button variant="outline" size="sm" onClick={() => setEditing(false)}>
                  {td("cancel")}
                </Button>
                <Button size="sm" onClick={handleSave} disabled={!sumOk || saving}>
                  {saving ? <Spinner size="sm" /> : null}
                  {td("save")}
                </Button>
              </div>
            </div>
          </div>
        )
      ) : (
        <>
          <ul className="grid">
            {slices.map((s) => {
              const d = driftByKey.get(s.key);
              return (
                <li
                  key={s.key}
                  className="grid min-h-hit grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1.5 border-t border-line py-2 tab:grid-cols-[minmax(0,7rem)_minmax(0,1fr)_10rem]"
                >
                  <span className="truncate text-body">{s.label}</span>
                  <span className="tabular text-right max-tab:col-start-2 max-tab:row-start-1 tab:col-start-3">
                    {/* Same server `pct` + formatter the Composition legend prints, so the two
                        boxes can't disagree on a class's weight (audit G2). */}
                    <span className="block whitespace-nowrap text-body">
                      <span>{formatPercentPoints(s.actualPct, locale, 1)}</span>
                      {d && (
                        <>
                          {" → "}
                          <span>{formatPercentPoints(d.targetPct, locale, 1)}</span>
                        </>
                      )}
                    </span>
                    {d && (
                      <span className="block whitespace-nowrap text-body-sm text-muted-foreground">
                        {d.status === "over"
                          ? t("over", { pp: formatFixed(Math.abs(d.driftPct), locale, 1) })
                          : d.status === "under"
                            ? t("under", { pp: formatFixed(Math.abs(d.driftPct), locale, 1) })
                            : `${formatPercentPoints(d.driftPct, locale, 1, "pp")} · ${t("statusOnTarget")}`}
                      </span>
                    )}
                  </span>
                  <WeightTrack
                    actualPct={s.actualPct}
                    targetPct={d?.targetPct}
                    className="col-span-2 tab:col-span-1 tab:col-start-2 tab:row-start-1"
                  />
                </li>
              );
            })}
          </ul>

          {!hasTargets && <p className="text-body-sm text-muted-foreground">{t("noTargets")}</p>}

          {hasTargets && (
            <ul aria-hidden className="flex gap-4 text-body-sm text-muted-foreground">
              <li className="flex items-center gap-1.5">
                <i className="h-2 w-4 rounded-pill bg-foreground" />
                {t("legendCurrent")}
              </li>
              <li className="flex items-center gap-1.5">
                <i className="h-3 w-0.5 bg-foreground" />
                {t("legendTarget")}
              </li>
            </ul>
          )}

          {hasTargets && (
            <NewCashWhatIf
              // A scope switch starts over: the split belongs to one scope.
              key={portfolioId ?? "all"}
              portfolioId={portfolioId}
              slices={slices}
              onError={setError}
            />
          )}

          <BoxNote>{t("note")}</BoxNote>
        </>
      )}
    </BentoBox>
  );
}

/**
 * The current weight as an ink bar on a raised track, the target as a thin ink mark across it.
 * Decorative: the row prints both figures.
 */
function WeightTrack({
  actualPct,
  targetPct,
  className,
}: {
  actualPct: number;
  targetPct?: number;
  className?: string;
}) {
  const clamp = (n: number) => Math.max(0, Math.min(100, n));
  return (
    <span aria-hidden className={cn("relative block h-2 rounded-pill bg-card-2", className)}>
      <i
        className="absolute inset-y-0 left-0 block rounded-pill bg-foreground"
        style={{ width: `${clamp(actualPct)}%` }}
      />
      {targetPct !== undefined && (
        <u
          className="absolute -inset-y-1 block w-0.5 bg-foreground shadow-[0_0_0_2px_var(--card)]"
          style={{ left: `calc(${clamp(targetPct)}% - 1px)` }}
        />
      )}
    </span>
  );
}
