"use client";

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import { useApiClient } from "@/lib/api";
import { useRouter } from "@/i18n/navigation";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { benchmarkLabel } from "@/lib/benchmark-labels";
import { X, Plus } from "lucide-react";
import type { BenchmarkSymbolEntry } from "@portfolio/api-client";

const MAX = 3;

export function BenchmarkSettingsForm({
  symbols,
  rate,
}: {
  symbols: BenchmarkSymbolEntry[];
  rate: number | null;
}) {
  const t = useTranslations("Settings");
  const api = useApiClient();
  const router = useRouter();
  const [list, setList] = useState<BenchmarkSymbolEntry[]>(symbols);
  const [draft, setDraft] = useState("");
  const [riskFreeRate, setRiskFreeRate] = useState(rate != null ? String(rate) : "");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  const dirty =
    JSON.stringify(list) !== JSON.stringify(symbols) ||
    (riskFreeRate !== "" ? Number(riskFreeRate) : null) !== rate;

  const addDraft = () => {
    const v = draft.trim();
    if (!v) return;
    if (list.some((s) => s.symbol === v)) {
      setDraft("");
      return;
    }
    if (list.length >= MAX) return;
    setList([...list, { symbol: v, displayName: benchmarkLabel(v), displayOrder: list.length }]);
    setDraft("");
  };

  const removeAt = (i: number) => {
    const next = list.filter((_, idx) => idx !== i).map((s, idx) => ({ ...s, displayOrder: idx }));
    setList(next);
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await api.putPreferences({
        benchmarkSymbols: list.map((s) => ({ symbol: s.symbol, displayName: s.displayName })),
        riskFreeRate: riskFreeRate !== "" ? Number(riskFreeRate) : null,
      });
      setSaved(true);
      router.refresh();
    } catch {
      // silently fail
    } finally {
      setSaving(false);
    }
  };

  const symbolId = useId();
  const rateId = useId();
  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <label htmlFor={symbolId} className="text-body-sm text-muted-foreground">
          {t("benchmarkSymbolLabel")}
        </label>
        <p className="text-body-sm text-muted-foreground">{t("benchmarkSymbolHint")}</p>
        <div className="flex flex-wrap gap-2">
          {list.map((s, i) => (
            <span
              key={s.symbol}
              className="inline-flex min-h-hit items-center rounded-pill pl-3.5 text-body-sm font-medium shadow-[inset_0_0_0_1px_var(--line-strong)]"
            >
              {s.displayName}
              <button
                type="button"
                onClick={() => removeAt(i)}
                className="flex size-hit items-center justify-center rounded-pill text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                aria-label={t("removeBenchmark")}
              >
                <X className="size-4" aria-hidden />
              </button>
            </span>
          ))}
        </div>
        {list.length < MAX && (
          <div className="flex gap-2">
            <Input
              id={symbolId}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addDraft();
                }
              }}
              placeholder="^GSPC"
            />
            <Button type="button" variant="outline" onClick={addDraft} disabled={!draft.trim()}>
              <Plus aria-hidden />
              {t("addBenchmark")}
            </Button>
          </div>
        )}
      </div>
      <div className="space-y-2">
        <label htmlFor={rateId} className="text-body-sm text-muted-foreground">
          {t("riskFreeRateLabel")}
        </label>
        <Input
          id={rateId}
          type="number"
          step="0.001"
          min="0"
          max="1"
          value={riskFreeRate}
          onChange={(e) => {
            setRiskFreeRate(e.target.value);
            setSaved(false);
          }}
          placeholder="0.03"
        />
        <p className="text-body-sm text-muted-foreground">{t("riskFreeRateHint")}</p>
      </div>
      <Button disabled={!dirty || saving} onClick={handleSave}>
        {saving ? t("saving") : saved ? t("saved") : t("save")}
      </Button>
    </div>
  );
}
