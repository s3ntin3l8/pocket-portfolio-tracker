"use client";

import * as React from "react";
import { ChevronDown, Search, TriangleAlert, X } from "lucide-react";
import { useTranslations } from "next-intl";
import type { GoldSource, Instrument, InstrumentSearchResult } from "@portfolio/api-client";
import { Input } from "@/components/ui/input";
import { InstrumentLogo } from "@/components/instrument-logo";
import { Select } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { FormField, useFieldError, useIsFocusTarget } from "@/components/ui/form-field";
import { CONTEXT_LINE, PICKER_ROW } from "./add-field";
import { unitForClass } from "./constants";
import { BondRateScheduleEditor } from "./bond-rate-schedule-editor";
import { DepotMark, type DepotOption } from "./depot-field";
import { groupSearchRows, type HeldIn, type HoldingDepot, type SearchRow } from "./search-results";
import type { RateScheduleDraft } from "@/lib/bond-rate";

const ASSET_CLASSES = ["equity", "gold", "bond", "mutual_fund", "etf", "crypto"] as const;
const UNITS = ["shares", "grams", "units"] as const;
const COUPON_SCHEDULES = ["monthly", "quarterly", "semiannual", "annual"] as const;

interface InstrumentFieldProps {
  /** The depots that hold each saved instrument (the "In your depots" group). */
  heldIn?: HeldIn;
  /** The depot being added to: its holdings and its name come first. */
  portfolioId?: string;
  /** The user's depots, to name a holding depot with its code. */
  depots?: readonly DepotOption[];
  /** The quiet line under the picked instrument ("You hold 46 in this depot · …"). */
  contextLine?: string | null;
  hasInstrument: boolean;
  selected: Instrument | null;
  setSelected: (i: Instrument | null) => void;
  assetClass: string;
  setAssetClass: (v: string) => void;
  unit: string;
  setUnit: (v: string) => void;
  query: string;
  runSearch: (q: string) => void;
  results: Instrument[];
  discovered: InstrumentSearchResult[];
  onSelectSaved: (instrument: Instrument) => void;
  prefillFrom: (match: InstrumentSearchResult) => void;
  symbol: string;
  setSymbol: (v: string) => void;
  name: string;
  setName: (v: string) => void;
  setIsin: (v: string | null) => void;
  setDiscoveredMarket: (v: string | null) => void;
  goldSourceList: GoldSource[];
  goldMarket: string;
  setGoldMarket: (v: string) => void;
  faceValue: string;
  setFaceValue: (v: string) => void;
  couponRatePercent: string;
  setCouponRatePercent: (v: string) => void;
  couponSchedule: string;
  setCouponSchedule: (v: string) => void;
  maturityDate: string;
  setMaturityDate: (v: string) => void;
  /** Floating-rate bond (SBR/ST): the coupon rate resets, the payments don't. */
  floatingRate: boolean;
  setFloatingRate: (v: boolean) => void;
  rateSchedule: RateScheduleDraft;
  setRateSchedule: (v: RateScheduleDraft) => void;
  customOpen: boolean;
  onToggleCustom: () => void;
  /** The `Manage.tx` translator. `has` (next-intl's translator has it) lets an unknown unit
   *  fall back to a catalogue key instead of rendering the key path. */
  t: ((key: string) => string) & { has?: (key: string) => boolean };
  tc: (key: string) => string;
  /** Translator for the `BondTerms` namespace (the floating-rate schedule strings). */
  tb: ((key: string) => string) & { has: (key: string) => boolean };
}

/** The instrument (STRUCTURE-add §B4): a 3.5rem search row; results grouped "In your
 *  depots", then "From market data", then "Can't find it? Add a custom instrument" (the
 *  custom panel: kind, gold source, symbol, name, unit, bond terms). Picked, it is one row
 *  with a change ×, and the context line under it. */
export function InstrumentField({
  heldIn,
  portfolioId = "",
  depots,
  contextLine,
  hasInstrument,
  selected,
  setSelected,
  assetClass,
  setAssetClass,
  unit,
  setUnit,
  query,
  runSearch,
  results,
  discovered,
  onSelectSaved,
  prefillFrom,
  symbol,
  setSymbol,
  name,
  setName,
  setIsin,
  setDiscoveredMarket,
  goldSourceList,
  goldMarket,
  setGoldMarket,
  faceValue,
  setFaceValue,
  couponRatePercent,
  setCouponRatePercent,
  couponSchedule,
  setCouponSchedule,
  maturityDate,
  setMaturityDate,
  floatingRate,
  setFloatingRate,
  rateSchedule,
  setRateSchedule,
  customOpen,
  onToggleCustom,
  t,
  tc,
  tb,
}: InstrumentFieldProps) {
  const tx = useTranslations("ByHand");
  const message = useFieldError("tx-instrument");
  const invalid = Boolean(message);
  const describedBy = invalid ? "tx-instrument-error" : undefined;
  const isFocusTarget = useIsFocusTarget("tx-instrument");
  React.useEffect(() => {
    if (invalid && isFocusTarget) document.getElementById("tx-instrument")?.focus();
  }, [invalid, isFocusTarget]);
  if (!hasInstrument) return null;

  const showResults = !selected && query.trim() !== "";
  const { held, market } = showResults
    ? groupSearchRows({ results, discovered, heldIn: heldIn ?? EMPTY_HELD, portfolioId })
    : { held: [], market: [] };
  const renderRow = (row: SearchRow) =>
    row.kind === "discovered" ? (
      <ResultRow
        key={row.key}
        item={row.match}
        isin={row.match.isin}
        onPick={() => prefillFrom(row.match)}
      />
    ) : (
      <ResultRow
        key={row.key}
        item={row.instrument}
        isin={row.instrument.isin}
        depots={row.kind === "held" ? row.depots : undefined}
        depotOptions={depots}
        thisDepot={tx("thisDepot")}
        onPick={() => onSelectSaved(row.instrument)}
      />
    );

  return (
    <div className="grid gap-1.5">
      <label htmlFor="tx-instrument" className="text-body-sm text-muted-foreground">
        {t("instrument")}
      </label>
      <div className="flex flex-col gap-2">
        {selected ? (
          <div className={PICKER_ROW}>
            <InstrumentLogo
              label={selected.symbol}
              symbol={selected.symbol}
              market={selected.market}
              assetClass={selected.assetClass}
              className="size-8 shrink-0 rounded-tile"
            />
            <span className="grid min-w-0 flex-1">
              <span className="truncate text-body font-medium">{selected.symbol}</span>
              <span className="truncate text-xs leading-5 text-muted-foreground">
                {[selected.name, selected.isin].filter(Boolean).join(" · ")}
              </span>
            </span>
            <button
              type="button"
              id="tx-instrument"
              aria-label={tx("changeInstrument", { symbol: selected.symbol })}
              onClick={() => setSelected(null)}
              className="flex size-hit shrink-0 items-center justify-center rounded-pill text-muted-foreground hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring"
            >
              <X aria-hidden className="size-4" />
            </button>
          </div>
        ) : (
          <>
            <span
              className={cn(
                PICKER_ROW,
                "pr-3.5 has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-2 has-[input:focus-visible]:outline-ring",
                invalid && "shadow-[inset_0_0_0_2px_var(--foreground)]",
              )}
            >
              <Search aria-hidden className="size-4 shrink-0 text-muted-foreground" />
              <input
                id="tx-instrument"
                type="search"
                autoComplete="off"
                value={query}
                onChange={(e) => runSearch(e.target.value)}
                placeholder={tx("searchPlaceholder")}
                aria-invalid={invalid || undefined}
                aria-describedby={describedBy}
                className="min-h-hit min-w-0 flex-1 bg-transparent text-base text-foreground placeholder:text-muted-foreground focus-visible:outline-none sm:text-body"
              />
            </span>
            {message && (
              <p
                id="tx-instrument-error"
                role="alert"
                className="flex items-start gap-1.5 text-xs font-medium leading-5 text-foreground"
              >
                <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
                {message}
              </p>
            )}
            {held.length > 0 && (
              <ResultGroup label={tx("inYourDepots")}>{held.map(renderRow)}</ResultGroup>
            )}
            {market.length > 0 && (
              <ResultGroup label={tx("fromMarketData")}>{market.map(renderRow)}</ResultGroup>
            )}
            <button
              type="button"
              onClick={onToggleCustom}
              aria-expanded={customOpen}
              aria-controls="tx-custom-instrument-panel"
              className="flex min-h-hit cursor-pointer items-center gap-1.5 self-start text-body-sm text-muted-foreground underline-offset-4 hover:underline"
            >
              <ChevronDown
                aria-hidden
                className={cn("size-3.5 transition-transform", customOpen && "rotate-180")}
                strokeWidth={2.2}
              />
              {tx("customLink")}
            </button>

            {/* The panel keeps its node (and its id) whether it is open or not, so
                `aria-controls` always points at an element that exists. */}
            <div id="tx-custom-instrument-panel" className={cn(!customOpen && "hidden")}>
              {customOpen && (
                <div className="flex flex-col gap-[13px] border-t border-line pt-[13px]">
                  <FormField label={t("kind")} id="tx-kind">
                    <Select
                      id="tx-kind"
                      value={assetClass}
                      onChange={(e) => {
                        const ac = e.target.value as (typeof ASSET_CLASSES)[number];
                        setAssetClass(ac);
                        setUnit(unitForClass(ac));
                      }}
                    >
                      {ASSET_CLASSES.map((c) => (
                        <option key={c} value={c}>
                          {tc(c)}
                        </option>
                      ))}
                    </Select>
                  </FormField>

                  {assetClass === "gold" ? (
                    <div className="grid grid-cols-2 gap-3">
                      <FormField label={t("goldSource")} id="tx-gold-source">
                        <Select
                          id="tx-gold-source"
                          value={goldMarket}
                          onChange={(e) => setGoldMarket(e.target.value)}
                        >
                          {goldSourceList.map((s) => (
                            <option key={s.market} value={s.market}>
                              {s.label}
                            </option>
                          ))}
                        </Select>
                      </FormField>
                      <FormField label={t("goldLabel")} id="tx-gold-label">
                        <Input
                          id="tx-gold-label"
                          value={name}
                          onChange={(e) => setName(e.target.value)}
                          placeholder={t("goldLabelPlaceholder")}
                        />
                      </FormField>
                      <p className="col-span-2 text-xs text-text-2">{t("goldNote")}</p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-3">
                      <FormField label={t("symbol")} id="tx-symbol">
                        <Input
                          id="tx-symbol"
                          value={symbol}
                          onChange={(e) => {
                            setSymbol(e.target.value.toUpperCase());
                            setIsin(null);
                            setDiscoveredMarket(null);
                          }}
                        />
                      </FormField>
                      <FormField label={t("name")} id="tx-name">
                        <Input
                          id="tx-name"
                          value={name}
                          onChange={(e) => setName(e.target.value)}
                        />
                      </FormField>
                      <div className="col-span-2">
                        <FormField label={t("unit")} id="tx-unit">
                          <Select
                            id="tx-unit"
                            value={unit}
                            onChange={(e) => setUnit(e.target.value as (typeof UNITS)[number])}
                          >
                            {UNITS.map((u) => (
                              <option key={u} value={u}>
                                {t.has && !t.has(`units.${u}`) ? t("unit") : t(`units.${u}`)}
                              </option>
                            ))}
                          </Select>
                        </FormField>
                      </div>

                      {assetClass === "bond" && (
                        <>
                          <FormField label={t("bondFaceValueLabel")} id="tx-bond-face-value">
                            <Input
                              id="tx-bond-face-value"
                              inputMode="decimal"
                              value={faceValue}
                              onChange={(e) => setFaceValue(e.target.value)}
                              placeholder={t("bondFaceValuePlaceholder")}
                            />
                          </FormField>
                          {/* Floating-rate bonds (Indonesian retail SBR/ST) reset their
                            coupon rate every few months while the PAYMENTS stay on the
                            same schedule. The toggle swaps the single rate for a rate
                            schedule — two independent axes, never merged. */}
                          <div className="col-span-2 flex items-start gap-2">
                            <Checkbox
                              id="tx-bond-floating-rate"
                              checked={floatingRate}
                              onCheckedChange={(v) => setFloatingRate(v === true)}
                            />
                            <div className="space-y-0.5">
                              <Label htmlFor="tx-bond-floating-rate" className="text-sm">
                                {tb("floatingRateLabel")}
                              </Label>
                              <p className="text-xs text-text-2">{tb("floatingRateHint")}</p>
                            </div>
                          </div>
                          {!floatingRate && (
                            <FormField label={t("bondCouponRateLabel")} id="tx-bond-coupon-rate">
                              <Input
                                id="tx-bond-coupon-rate"
                                inputMode="decimal"
                                value={couponRatePercent}
                                onChange={(e) => setCouponRatePercent(e.target.value)}
                                placeholder="6.35"
                              />
                            </FormField>
                          )}
                          <FormField label={t("bondCouponSchedule")} id="tx-bond-coupon-schedule">
                            <Select
                              id="tx-bond-coupon-schedule"
                              value={couponSchedule}
                              onChange={(e) => setCouponSchedule(e.target.value)}
                            >
                              {COUPON_SCHEDULES.map((s) => (
                                <option key={s} value={s}>
                                  {t(
                                    `bondSchedule${s.charAt(0).toUpperCase()}${s.slice(1)}` as
                                      | "bondScheduleMonthly"
                                      | "bondScheduleQuarterly"
                                      | "bondScheduleSemiannual"
                                      | "bondScheduleAnnual",
                                  )}
                                </option>
                              ))}
                            </Select>
                          </FormField>
                          <FormField label={t("bondMaturityDate")} id="tx-bond-maturity">
                            <Input
                              id="tx-bond-maturity"
                              type="date"
                              value={maturityDate}
                              onChange={(e) => setMaturityDate(e.target.value)}
                            />
                          </FormField>
                          {floatingRate && (
                            <BondRateScheduleEditor
                              value={rateSchedule}
                              onChange={setRateSchedule}
                              t={tb}
                              idPrefix="tx-bond-rate"
                            />
                          )}
                          <p className="col-span-2 text-xs text-text-2">{t("bondNote")}</p>
                        </>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </>
        )}
        {contextLine && <p className={CONTEXT_LINE}>{contextLine}</p>}
      </div>
    </div>
  );
}

function ResultGroup({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div role="group" aria-label={label} className="grid gap-1">
      <span className="px-0.5 text-xs font-semibold uppercase tracking-label text-muted-foreground">
        {label}
      </span>
      <ul className="divide-y divide-line overflow-hidden rounded-strip shadow-[inset_0_0_0_1px_var(--line)]">
        {children}
      </ul>
    </div>
  );
}

const EMPTY_HELD: HeldIn = new Map();

/**
 * One search result, two lines at the picked row's height (3.5rem). Line 1: symbol and name
 * (the name truncates only once it has the full width). Line 2, quiet: for a held instrument the
 * depots that hold it (code and name, the current depot first), then the market and the ISIN,
 * and the currency at the right. The button's name is its text: symbol, name, depots (with
 * their holder), market, ISIN and currency.
 */
function ResultRow({
  item,
  isin,
  depots,
  depotOptions,
  thisDepot,
  onPick,
}: {
  item: Pick<Instrument, "symbol" | "name" | "market" | "assetClass" | "currency">;
  isin?: string | null;
  depots?: readonly HoldingDepot[];
  depotOptions?: readonly DepotOption[];
  thisDepot?: string;
  onPick: () => void;
}) {
  const detail = [item.market, isin].filter(Boolean).join(" · ");
  return (
    <li>
      <button
        type="button"
        onClick={onPick}
        className="flex min-h-14 w-full items-center gap-2.5 px-3.5 py-1.5 text-left hover:bg-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
      >
        <InstrumentLogo
          label={item.symbol}
          symbol={item.symbol}
          market={item.market}
          assetClass={item.assetClass}
          className="size-8 shrink-0 rounded-tile"
        />
        <span className="grid min-w-0 flex-1">
          <span className="flex min-w-0 items-baseline gap-2 text-body">
            <span className="shrink-0 font-medium">{item.symbol}</span>{" "}
            <span className="min-w-0 truncate text-body-sm text-muted-foreground">{item.name}</span>
          </span>{" "}
          <span className="flex min-w-0 items-center gap-3 text-xs leading-5 text-muted-foreground">
            <span className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden">
              {depots?.map((d) => {
                const option = depotOptions?.find((o) => o.id === d.id);
                return (
                  <span key={d.id} className="flex min-w-0 shrink items-center gap-1.5">
                    {option && <DepotMark depot={option} small />}
                    <span className="truncate">{option?.name || d.name || thisDepot}</span>{" "}
                    {/* Whose depot: the code strip shows it, a screen reader hears it. */}
                    {option?.accountHolder && (
                      <span className="sr-only">{option.accountHolder} </span>
                    )}
                    <span aria-hidden className="shrink-0">
                      ·
                    </span>
                  </span>
                );
              })}{" "}
              <span className="shrink-0">{detail}</span>
            </span>{" "}
            {item.currency && <span className="shrink-0">{item.currency}</span>}
          </span>
        </span>
      </button>
    </li>
  );
}
