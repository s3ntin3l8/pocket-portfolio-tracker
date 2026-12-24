"use client";

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import * as ToggleGroupPrimitive from "@radix-ui/react-toggle-group";
import { Plus, X } from "lucide-react";
import type { BenchmarkSymbolEntry, UserPreferences } from "@portfolio/api-client";
import { useApiClient } from "@/lib/api";
import { useRouter } from "@/i18n/navigation";
import { useAutoSave, useAutoSaveField } from "@/lib/use-auto-save";
import { benchmarkLabel } from "@/lib/benchmark-labels";
import { cn } from "@/lib/utils";
import { SettingRow } from "@/components/settings-page/parts";

export interface OptionCard<T extends string> {
  value: T;
  label: string;
  /** The one-line effect, from 760px. */
  short: string;
  /** The fuller effect, on phones (where no side column explains it). */
  long: string;
}

/**
 * A choice drawn as option cards (Tax code, Cost basis): a radio group, saved the moment one is
 * picked (the save rule), with Undo in the toast. Two cards side by side when the group is at
 * least 40rem wide, stacked otherwise.
 */
export function OptionCards<T extends string>({
  label,
  value,
  options,
  save,
}: {
  label: string;
  value: T;
  options: OptionCard<T>[];
  save: (next: T) => Promise<unknown>;
}) {
  const router = useRouter();
  const auto = useAutoSave<T>({ value, save, onSaved: () => router.refresh() });
  return (
    <div className="@container min-w-0">
      <ToggleGroupPrimitive.Root
        type="single"
        value={auto.value}
        aria-label={label}
        onValueChange={(next) => {
          if (next) void auto.commit(next as T);
        }}
        className="grid gap-2.5 @min-[40rem]:grid-cols-2"
      >
        {options.map((o) => {
          const on = o.value === auto.value;
          return (
            <ToggleGroupPrimitive.Item
              key={o.value}
              value={o.value}
              className={cn(
                "grid min-h-hit cursor-pointer grid-cols-[1.25rem_minmax(0,1fr)] items-start gap-x-3 gap-y-1 rounded-box p-3.5 text-left transition-colors hover:bg-muted/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                on
                  ? "shadow-[inset_0_0_0_2px_var(--foreground)]"
                  : "shadow-[inset_0_0_0_1px_var(--line-strong)]",
              )}
            >
              <span
                aria-hidden
                className={cn(
                  "mt-0.5 flex size-5 items-center justify-center rounded-pill shadow-[inset_0_0_0_2px_var(--line-strong)]",
                  on && "shadow-[inset_0_0_0_2px_var(--foreground)]",
                )}
              >
                {on && <span className="size-2.5 rounded-pill bg-foreground" />}
              </span>
              <span className="text-body font-medium">{o.label}</span>
              <span className="col-start-2 text-body-sm text-muted-foreground">
                <span className="hidden tab:inline">{o.short}</span>
                <span className="tab:hidden">{o.long}</span>
              </span>
            </ToggleGroupPrimitive.Item>
          );
        })}
      </ToggleGroupPrimitive.Root>
    </div>
  );
}

export function TaxCodeCards({ value }: { value: UserPreferences["taxRegime"] }) {
  const t = useTranslations("Settings");
  const ts = useTranslations("SettingsPage");
  const api = useApiClient();
  return (
    <OptionCards
      label={t("investingTaxLabel")}
      value={value}
      save={(taxRegime) => api.putPreferences({ taxRegime })}
      options={[
        {
          value: "DE",
          label: t("taxCodeGermany"),
          short: ts("taxGermanyShort"),
          long: t("investingTaxNoteDe"),
        },
        {
          value: "ID",
          label: t("taxCodeIndonesia"),
          short: ts("taxIndonesiaShort"),
          long: t("investingTaxNoteId"),
        },
      ]}
    />
  );
}

export function CostBasisCards({ value }: { value: UserPreferences["costBasisMode"] }) {
  const t = useTranslations("Settings");
  const ts = useTranslations("SettingsPage");
  const api = useApiClient();
  return (
    <OptionCards
      label={t("investingCostBasisLabel")}
      value={value}
      save={(costBasisMode) => api.putPreferences({ costBasisMode })}
      options={[
        {
          value: "purchase_price",
          label: t("costBasisPurchasePrice"),
          short: ts("costPurchaseShort"),
          long: ts("costPurchaseLong"),
        },
        {
          value: "total_paid",
          label: t("costBasisTotalPaid"),
          short: ts("costTotalShort"),
          long: ts("costTotalLong"),
        },
      ]}
    />
  );
}

/** A short number field at the right edge of its row, saved on Enter or blur. */
export const NUMBER_FIELD =
  "h-hit w-24 rounded-tile bg-muted px-3 text-right text-body tabular-nums text-foreground placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring aria-[invalid=true]:shadow-[inset_0_0_0_1px_var(--foreground)]";

/** Parse an optional number field: "" is null (unset), anything else must be a number. */
function optionalNumber(draft: string): number | null {
  return draft.trim() === "" ? null : Number(draft);
}

export function RetirementAgeField({ age }: { age: number | null }) {
  const t = useTranslations("Settings");
  const ts = useTranslations("SettingsPage");
  const api = useApiClient();
  const router = useRouter();
  const id = useId();
  const errorId = useId();
  const field = useAutoSaveField({
    value: age != null ? String(age) : "",
    save: (draft) => api.putPreferences({ retirementAge: optionalNumber(draft) }),
    validate: (draft) => {
      const n = optionalNumber(draft);
      return n === null || (Number.isInteger(n) && n >= 50 && n <= 80)
        ? null
        : ts("retirementAgeInvalid");
    },
    onSaved: () => router.refresh(),
  });
  return (
    <SettingRow label={t("retirementAge")} htmlFor={id} hint={ts("retirementAgeShort")}>
      <div className="grid justify-items-end gap-1">
        <input
          id={id}
          inputMode="numeric"
          placeholder="67"
          aria-describedby={field.error ? errorId : undefined}
          className={NUMBER_FIELD}
          {...field.inputProps}
        />
        {field.error && (
          <p id={errorId} className="text-body-sm text-muted-foreground">
            {field.error}
          </p>
        )}
      </div>
    </SettingRow>
  );
}

export function RiskFreeRateField({ rate }: { rate: number | null }) {
  const t = useTranslations("Settings");
  const ts = useTranslations("SettingsPage");
  const api = useApiClient();
  const router = useRouter();
  const id = useId();
  const errorId = useId();
  const field = useAutoSaveField({
    value: rate != null ? String(rate) : "",
    save: (draft) => api.putPreferences({ riskFreeRate: optionalNumber(draft) }),
    validate: (draft) => {
      const n = optionalNumber(draft);
      return n === null || (Number.isFinite(n) && n >= 0 && n <= 1)
        ? null
        : ts("riskFreeRateInvalid");
    },
    onSaved: () => router.refresh(),
  });
  return (
    <SettingRow label={t("riskFreeRateLabel")} htmlFor={id} longHint={t("riskFreeRateHint")}>
      <div className="grid justify-items-end gap-1">
        <input
          id={id}
          inputMode="decimal"
          placeholder="0.03"
          aria-describedby={field.error ? errorId : undefined}
          className={NUMBER_FIELD}
          {...field.inputProps}
        />
        {field.error && (
          <p id={errorId} className="text-body-sm text-muted-foreground">
            {field.error}
          </p>
        )}
      </div>
    </SettingRow>
  );
}

const MAX_BENCHMARKS = 3;
const sameSymbols = (a: BenchmarkSymbolEntry[], b: BenchmarkSymbolEntry[]) =>
  a.map((s) => s.symbol).join("|") === b.map((s) => s.symbol).join("|");

/**
 * Benchmark indices: up to three chips. Adding or removing one saves the list at once (Undo
 * puts the previous list back); duplicates are ignored.
 */
export function BenchmarksField({ symbols }: { symbols: BenchmarkSymbolEntry[] }) {
  const t = useTranslations("Settings");
  const tp = useTranslations("SettingsPage");
  const api = useApiClient();
  const router = useRouter();
  const inputId = useId();
  const [draft, setDraft] = useState("");
  // Shown when the typed symbol is already in the list (nothing is added, the text stays).
  const [duplicate, setDuplicate] = useState(false);
  const duplicateId = useId();
  const auto = useAutoSave<BenchmarkSymbolEntry[]>({
    value: symbols,
    isEqual: sameSymbols,
    save: (list) =>
      api.putPreferences({
        benchmarkSymbols: list.map((s) => ({ symbol: s.symbol, displayName: s.displayName })),
      }),
    onSaved: () => router.refresh(),
  });
  const list = auto.value;

  const add = () => {
    const symbol = draft.trim();
    // A duplicate or a full list keeps what was typed (nothing is added).
    if (!symbol || list.length >= MAX_BENCHMARKS) return;
    if (list.some((s) => s.symbol === symbol)) {
      setDuplicate(true);
      return;
    }
    setDraft("");
    void auto.commit([
      ...list,
      { symbol, displayName: benchmarkLabel(symbol), displayOrder: list.length },
    ]);
  };
  const remove = (symbol: string) =>
    void auto.commit(
      list.filter((s) => s.symbol !== symbol).map((s, i) => ({ ...s, displayOrder: i })),
    );

  return (
    <SettingRow
      label={t("benchmarkSymbolLabel")}
      htmlFor={list.length < MAX_BENCHMARKS ? inputId : undefined}
      longHint={t("benchmarkSymbolHint")}
      stack
    >
      <div className="flex min-w-0 flex-wrap items-center gap-2 tab:justify-end">
        {list.map((s) => (
          <span
            key={s.symbol}
            className="inline-flex min-h-hit items-center rounded-pill pl-3.5 text-body-sm font-semibold shadow-[inset_0_0_0_1px_var(--line-strong)]"
          >
            {s.displayName}
            <button
              type="button"
              onClick={() => remove(s.symbol)}
              className="flex size-hit cursor-pointer items-center justify-center rounded-pill text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              aria-label={`${t("removeBenchmark")} ${s.displayName}`}
            >
              <X className="size-4" aria-hidden />
            </button>
          </span>
        ))}
        {list.length < MAX_BENCHMARKS && (
          <span className="inline-flex min-h-hit items-center rounded-tile bg-muted pl-3 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ring has-[button:focus-visible]:outline-none">
            <input
              id={inputId}
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                setDuplicate(false);
              }}
              aria-describedby={duplicate ? duplicateId : undefined}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  add();
                }
              }}
              placeholder="^GSPC"
              className="h-hit w-24 min-w-0 bg-transparent text-body text-foreground placeholder:text-muted-foreground focus-visible:outline-none"
            />
            <button
              type="button"
              onClick={add}
              disabled={!draft.trim()}
              className="inline-flex min-h-hit cursor-pointer items-center gap-1 rounded-pill px-3 text-body-sm font-semibold uppercase tracking-label transition-colors hover:bg-background/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-default disabled:opacity-50"
            >
              <Plus className="size-4" aria-hidden />
              {t("addBenchmark")}
            </button>
          </span>
        )}
        {duplicate && (
          <p
            id={duplicateId}
            role="status"
            className="basis-full text-body-sm text-muted-foreground tab:text-right"
          >
            {tp("benchmarkDuplicate")}
          </p>
        )}
      </div>
    </SettingRow>
  );
}
