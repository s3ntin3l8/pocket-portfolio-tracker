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
import {
  appendTargetRow,
  assetClassLabel,
  availableAssetClasses,
  buildTargetRows,
  catalogueLabel,
  parseTargetRows,
  savableTargets,
  type TargetMessageLookup,
  type TargetRow,
  type TargetRowSlice,
} from "@/components/allocation/target-rows";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** A slice to display in the target form. */
export type TargetSlice = TargetRowSlice;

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
  const tc = useTranslations("AssetClass") as unknown as TargetMessageLookup;
  const tr = useTranslations("Region") as unknown as TargetMessageLookup;
  const locale = useLocale();
  const api = useApiClient();
  const router = useRouter();

  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<TargetRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Saved rows for buckets not in `slices` still need a readable label for their dimension.
  const labelForKey = useCallback(
    (key: string) =>
      dimension === "asset_class"
        ? assetClassLabel(key, tc)
        : dimension === "region"
          ? catalogueLabel(key, tr)
          : key,
    [dimension, tc, tr],
  );

  // Fetch existing targets and pre-fill the form.
  const fetchTargets = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const existing = portfolioId
        ? await api.getPortfolioTargets(portfolioId, dimension)
        : await api.getNetworthTargets(dimension);

      setRows(buildTargetRows(slices, existing, labelForKey));
    } catch {
      setError(t("loadError"));
    } finally {
      setLoading(false);
    }
  }, [api, portfolioId, dimension, slices, t, labelForKey]);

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
    setRows((prev) => appendTargetRow(prev, key, labelForKey(key)));
  }

  const parsedTargets = parseTargetRows(rows, locale);
  const total = parsedTargets.reduce((acc, r) => acc + r.targetPct, 0);
  const sumOk = Math.abs(total - 100) <= 0.5;
  const availableClasses = availableAssetClasses(rows);

  async function handleSave() {
    if (!sumOk) return;
    setSaving(true);
    setError(null);
    try {
      const targets = savableTargets(parsedTargets);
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
                      {labelForKey(key)}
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
