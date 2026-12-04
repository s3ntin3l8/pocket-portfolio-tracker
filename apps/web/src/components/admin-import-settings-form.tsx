"use client";

import { Card } from "@/components/ui/card";
import { ErrorBanner } from "@/components/ui/error-banner";
import { useState } from "react";
import { useTranslations } from "next-intl";

import { Spinner } from "@/components/ui/spinner";
import type { ApiClient, ImportStrategy } from "@portfolio/api-client";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

/** The slice of the API client this form needs (injectable for tests). */
export type AdminImportSettingsClient = Pick<ApiClient, "updateAdminImportSettings">;

const STRATEGIES: ImportStrategy[] = ["parser_first", "vision_only"];

/**
 * Picks the first-choice extraction strategy for the unstructured import path
 * (screenshots + PDFs). "parser_first" runs the deterministic broker parser before the
 * vision-LLM; "vision_only" always uses the vision-LLM. CSV imports are unaffected.
 *
 * One box holding both options as
 * radio rows — selecting a row saves immediately (no separate Save button). Optimistic:
 * the selection flips right away and rolls back on a failed save, rather than waiting on
 * the request before reflecting the choice.
 */
export function AdminImportSettingsForm({
  client,
  initialStrategy,
  onSuccess,
}: {
  client: AdminImportSettingsClient;
  initialStrategy: ImportStrategy;
  onSuccess?: () => void;
}) {
  const t = useTranslations("Admin");
  const [strategy, setStrategy] = useState<ImportStrategy>(initialStrategy);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  async function select(next: ImportStrategy) {
    if (next === strategy || busy) return;
    const previous = strategy;
    setStrategy(next);
    setBusy(true);
    setError(false);
    try {
      const { strategy: saved } = await client.updateAdminImportSettings({ strategy: next });
      setStrategy(saved);
      onSuccess?.();
    } catch {
      setStrategy(previous);
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2">
      {error && <ErrorBanner>{t("importStrategyError")}</ErrorBanner>}

      <Label
        id="import-strategy-label"
        className="block px-0.5 text-body-sm font-semibold uppercase tracking-label text-muted-foreground"
      >
        {t("importStrategyLabel")}
      </Label>
      <Card role="radiogroup" aria-labelledby="import-strategy-label" className="overflow-hidden">
        {STRATEGIES.map((s, i) => {
          const active = strategy === s;
          return (
            <button
              key={s}
              type="button"
              role="radio"
              aria-checked={active}
              disabled={busy}
              onClick={() => select(s)}
              className={cn(
                "flex min-h-hit w-full items-start gap-3 px-3.5 py-3.5 text-left transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring disabled:cursor-default tab:px-[1.125rem]",
                i > 0 && "border-t border-line",
                !busy && "hover:bg-muted/50",
              )}
            >
              <span
                aria-hidden
                className={cn(
                  "flex size-5 shrink-0 items-center justify-center rounded-pill transition-colors",
                  active
                    ? "shadow-[inset_0_0_0_2px_var(--foreground)]"
                    : "shadow-[inset_0_0_0_1px_var(--line-strong)]",
                )}
              >
                {active && <span className="size-2.5 rounded-pill bg-foreground" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-body font-medium">
                  {t.has(`importStrategyOption_${s}`)
                    ? t(`importStrategyOption_${s}`)
                    : t("importStrategy")}
                </span>
                <span className="mt-0.5 block text-body-sm text-muted-foreground">
                  {t.has(`importStrategyHint_${s}`)
                    ? t(`importStrategyHint_${s}`)
                    : t("importStrategyHint")}
                </span>
              </span>
              {busy && active && <Spinner size="sm" className="mt-0.5 shrink-0" />}
            </button>
          );
        })}
      </Card>
    </div>
  );
}
