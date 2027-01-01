"use client";

import { useState, useCallback } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Target } from "lucide-react";
import { Spinner } from "@/components/ui/spinner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { useApiClient } from "@/lib/api";
import { formatPercentPoints } from "@/lib/utils";
import { useRouter } from "@/i18n/navigation";
import { assetClassSchema } from "@portfolio/schema";
import type { TargetWeight } from "@portfolio/api-client";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** A slice to display in the target form. */
export interface TargetSlice {
  key: string;
  /** Human-readable label shown in the form. */
  label: string;
  /** Current actual percentage, 0–100. Used to pre-fill if no target is set. */
  actualPct: number;
}

interface Props {
  /**
   * Whether this dialog scopes to a specific portfolio.
   * When undefined, targets are saved at the aggregate (networth) level.
   */
  portfolioId?: string;
  /** Allocation dimension, e.g. "asset_class". */
  dimension: string;
  /** Human-readable dimension label for the dialog title. */
  dimensionLabel: string;
  /** Slices from the current allocation breakdown. */
  slices: TargetSlice[];
  /** The "open dialog" trigger node. */
  trigger?: React.ReactNode;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const ASSET_CLASS_OPTIONS: readonly string[] = [...assetClassSchema.options, "cash"];

/** A target row's input is kept as a string draft; empty or unparsable text counts as 0. */
function parseTargetDraft(draft: string): number {
  const pct = Number.parseFloat(draft);
  return Number.isFinite(pct) ? pct : 0;
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

/**
 * Modal for setting per-dimension target allocation weights.
 *
 * The user enters a `%` for each slice; the form validates that the sum equals
 * 100 (±0.5). On save, the entire (portfolioId?, dimension) set is replaced
 * atomically. After save, router.refresh() pulls the updated drift into RSC.
 */
export function TargetDialog({ portfolioId, dimension, dimensionLabel, slices, trigger }: Props) {
  const t = useTranslations("TargetDialog");
  const tc = useTranslations("AssetClass");
  const locale = useLocale();
  const api = useApiClient();
  const router = useRouter();

  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<{ key: string; label: string; draft: string }[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const assetClassLabel = useCallback(
    (key: string) => (ASSET_CLASS_OPTIONS.includes(key) ? (tc as (k: string) => string)(key) : key),
    [tc],
  );

  // Fetch existing targets and pre-fill the form.
  const fetchTargets = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const existing = portfolioId
        ? await api.getPortfolioTargets(portfolioId, dimension)
        : await api.getNetworthTargets(dimension);

      const targetByKey = new Map(existing.map((tw) => [tw.key, tw.targetPct]));
      const heldKeys = new Set(slices.map((s) => s.key));
      const nextRows = slices.map((s) => ({
        key: s.key,
        label: s.label,
        // Pre-fill with existing target; fall back to actual pct; fall back to 0.
        draft: String(targetByKey.get(s.key) ?? Math.round(s.actualPct)),
      }));
      // A saved target for a bucket the user no longer holds still belongs in the form, so an
      // untouched save keeps it instead of dropping it.
      for (const tw of existing) {
        if (heldKeys.has(tw.key)) continue;
        nextRows.push({
          key: tw.key,
          label: dimension === "asset_class" ? assetClassLabel(tw.key) : tw.key,
          draft: String(tw.targetPct),
        });
      }
      setRows(nextRows);
    } catch {
      setError(t("loadError"));
    } finally {
      setLoading(false);
    }
  }, [api, portfolioId, dimension, slices, t, assetClassLabel]);

  // Handle dialog open/close — fetch targets on open.
  function handleOpenChange(value: boolean) {
    setOpen(value);
    if (value) {
      void fetchTargets();
    }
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
        await api.putPortfolioTargets(portfolioId, dimension, targets);
      } else {
        await api.putNetworthTargets(dimension, targets);
      }
      setOpen(false);
      router.refresh();
    } catch {
      setError(t("saveError"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        {trigger ?? (
          <Button variant="ghost" size="sm" className="h-7 gap-1 text-xs">
            <Target className="h-3 w-3" />
            {t("trigger")}
          </Button>
        )}
      </DialogTrigger>
      <DialogContent size="sm" mobileHeader={{ title: t("title", { dimension: dimensionLabel }) }}>
        <div className="grid gap-4 p-4 md:p-6">
          <DialogHeader>
            <DialogTitle className="max-md:sr-only">
              {t("title", { dimension: dimensionLabel })}
            </DialogTitle>
            <DialogDescription>{t("description")}</DialogDescription>
          </DialogHeader>

          {loading ? (
            <div className="flex justify-center py-6">
              <Spinner size="md" className="text-muted-foreground" />
            </div>
          ) : (
            <div className="space-y-3 py-2">
              {rows.map((row) => (
                <div key={row.key} className="flex items-center gap-3">
                  <Label className="flex-1 text-sm font-normal">{row.label}</Label>
                  <div className="flex items-center gap-1 w-24">
                    <Input
                      type="text"
                      inputMode="decimal"
                      value={row.draft}
                      placeholder="0"
                      aria-label={row.label}
                      className="h-7 text-right tabular text-sm"
                      onChange={(e) => updateRow(row.key, e.target.value)}
                    />
                    <span className="text-sm text-muted-foreground shrink-0">%</span>
                  </div>
                </div>
              ))}
              {dimension === "asset_class" && availableClasses.length > 0 && (
                <Select
                  aria-label={t("addAssetClass")}
                  value=""
                  onChange={(e) => addRow(e.target.value)}
                >
                  <option value="">{t("addAssetClass")}</option>
                  {availableClasses.map((key) => (
                    <option key={key} value={key}>
                      {assetClassLabel(key)}
                    </option>
                  ))}
                </Select>
              )}
            </div>
          )}

          {/* Sum indicator */}
          {!loading && (
            <div
              className={`text-xs text-right tabular ${
                sumOk ? "text-muted-foreground" : "text-destructive font-medium"
              }`}
            >
              {t("total")}: {formatPercentPoints(total, locale, 1)} {!sumOk && t("mustEqual100")}
            </div>
          )}

          {error && <p className="text-xs text-destructive">{error}</p>}

          <DialogFooter>
            <Button variant="outline" onClick={() => handleOpenChange(false)}>
              {t("cancel")}
            </Button>
            <Button onClick={handleSave} disabled={!sumOk || saving || loading}>
              {saving ? <Spinner size="sm" className="mr-1" /> : null}
              {t("save")}
            </Button>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  );
}
