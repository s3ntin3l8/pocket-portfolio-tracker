"use client";

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useApiClient } from "@/lib/api";
import { useRouter } from "@/i18n/navigation";
import { cn, formatPercentPoints } from "@/lib/utils";
import { refreshWithShallowUrlParams } from "@/lib/url-state";
import type { TargetWeight } from "@portfolio/api-client";

export interface TargetSleeve {
  key: string;
  /** Short display name (reference uses the symbol/short name here, not the long name). */
  name: string;
  /** Swatch color, shared with the allocation bar/legend for the same sleeve. */
  color: string;
}

/**
 * Inline expanding "Set targets" editor for the Savings-plans card — a 1:1 recreation of
 * the reference's accordion panel (no modal): a `card-2` panel with a target-% number
 * input per sleeve, a live Total validation line, and Cancel / Save actions. Reads and
 * writes the `instrument`-dimension targets for the portfolio; a successful save refreshes
 * the server component so the drift/allocation view below updates.
 */
export function SparplanTargetEditor({
  portfolioId,
  sleeves,
  onClose,
}: {
  portfolioId: string;
  sleeves: TargetSleeve[];
  onClose: () => void;
}) {
  const t = useTranslations("Savings");
  const locale = useLocale();
  const api = useApiClient();
  const router = useRouter();

  const [values, setValues] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Seed the draft from the saved targets (blank when none) once on mount.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const existing = await api.getPortfolioTargets(portfolioId, "instrument");
        if (cancelled) return;
        const byKey = new Map(existing.map((tw: TargetWeight) => [tw.key, tw.targetPct]));
        const seed: Record<string, string> = {};
        for (const s of sleeves) {
          const v = byKey.get(s.key);
          seed[s.key] = v ? String(v) : "";
        }
        setValues(seed);
      } catch {
        if (!cancelled) setError(t("targetLoadError"));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [api, portfolioId, sleeves, t]);

  const total = sleeves.reduce((sum, s) => sum + (parseFloat(values[s.key]) || 0), 0);
  const sumOk = Math.abs(total - 100) <= 0.5;

  async function handleSave() {
    if (!sumOk || saving) return;
    setSaving(true);
    setError(null);
    try {
      const targets: TargetWeight[] = sleeves.map((s) => ({
        key: s.key,
        targetPct: parseFloat(values[s.key]) || 0,
      }));
      await api.putPortfolioTargets(portfolioId, "instrument", targets);
      refreshWithShallowUrlParams(router);
      onClose();
    } catch {
      setError(t("targetSaveError"));
      setSaving(false);
    }
  }

  return (
    <div className="rounded-tile bg-muted p-3.5">
      <p className="text-body font-medium">{t("targetAllocation")}</p>
      <p className="mb-3 mt-px text-body-sm text-muted-foreground">{t("targetHelper")}</p>

      {loading ? (
        <div className="flex justify-center py-4">
          <Spinner size="sm" className="text-muted-foreground" />
        </div>
      ) : (
        <>
          <div className="flex flex-col gap-2">
            {sleeves.map((s) => (
              <div key={s.key} className="flex items-center gap-2.5">
                <span
                  aria-hidden
                  className="size-2.5 shrink-0 rounded-cell"
                  style={{ backgroundColor: s.color }}
                />
                <span className="min-w-0 flex-1 truncate text-body-sm">{s.name}</span>
                <span className="flex shrink-0 items-center gap-1">
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step={0.1}
                    value={values[s.key] ?? ""}
                    placeholder="0"
                    aria-label={s.name}
                    onChange={(e) => setValues((prev) => ({ ...prev, [s.key]: e.target.value }))}
                    className="tabular min-h-hit w-[76px] rounded-pill bg-card px-3 text-right text-body font-medium text-foreground shadow-[inset_0_0_0_1px_var(--line-strong)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  />
                  <span className="text-body-sm text-muted-foreground">%</span>
                </span>
              </div>
            ))}
          </div>

          <p
            className={cn(
              "tabular mt-2.5 text-right text-body-sm",
              sumOk ? "text-muted-foreground" : "font-medium text-destructive",
            )}
          >
            {t("targetTotal", { pct: formatPercentPoints(total, locale, 1) })}
            {!sumOk && t("targetMustEqual")}
          </p>

          {error && (
            <p role="alert" className="mt-1 text-body-sm text-destructive">
              {error}
            </p>
          )}

          <div className="mt-3 flex gap-2">
            <Button type="button" variant="outline" onClick={onClose} className="flex-1">
              {t("targetCancel")}
            </Button>
            <Button
              type="button"
              onClick={handleSave}
              disabled={!sumOk || saving}
              className="flex-1"
            >
              {saving && <Spinner size="xs" />}
              {t("targetSave")}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
