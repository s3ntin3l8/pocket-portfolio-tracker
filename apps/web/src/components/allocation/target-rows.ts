import { assetClassSchema } from "@portfolio/schema";
import type { TargetWeight } from "@portfolio/api-client";
import { localeSeparators, sanitizeNumericInput } from "@/lib/number-format";

/**
 * Shared state helpers for the two allocation target editors: the Rebalancing card on Insights
 * and {@link TargetDialog}. Keeping the asset-class list, the draft parser and the row merge in
 * one place stops them drifting apart.
 */

/** The closed list of asset classes a target row can be for, including cash. */
export const ASSET_CLASS_OPTIONS: readonly string[] = [...assetClassSchema.options, "cash"];

/** A next-intl translator plus `has` to guard a dynamic key against a missing message. */
export type TargetMessageLookup = ((key: string) => string) & { has: (key: string) => boolean };

/** A row in a target editor. The input keeps its raw string draft so a typed 0/0./0.5 stays visible. */
export interface TargetRow {
  key: string;
  label: string;
  draft: string;
}

/** A held allocation slice the editor pre-fills a row from. */
export interface TargetRowSlice {
  key: string;
  label: string;
  actualPct: number;
}

/**
 * Build the editor rows from the union of the held slices and the saved target keys. A saved
 * target for a bucket the user no longer holds still belongs in the form, so an untouched save
 * keeps it instead of dropping it.
 */
export function buildTargetRows(
  slices: readonly TargetRowSlice[],
  existing: readonly TargetWeight[],
  labelForKey: (key: string) => string,
): TargetRow[] {
  const targetByKey = new Map(existing.map((tw) => [tw.key, tw.targetPct]));
  const heldKeys = new Set(slices.map((s) => s.key));
  const rows: TargetRow[] = slices.map((s) => ({
    key: s.key,
    label: s.label,
    // Pre-fill with the existing target; fall back to the actual share.
    draft: String(targetByKey.get(s.key) ?? Math.round(s.actualPct)),
  }));
  for (const tw of existing) {
    if (heldKeys.has(tw.key)) continue;
    rows.push({ key: tw.key, label: labelForKey(tw.key), draft: String(tw.targetPct) });
  }
  return rows;
}

/** The asset class's translated label, or the key when it is not a known class or has no message. */
export function assetClassLabel(key: string, t: TargetMessageLookup): string {
  return ASSET_CLASS_OPTIONS.includes(key) && t.has(key) ? t(key) : key;
}

/** A key's label in a message catalogue, falling back to the key when it has no translation. */
export function catalogueLabel(key: string, t: TargetMessageLookup): string {
  return t.has(key) ? t(key) : key;
}

/**
 * Parse a target row's draft into a percentage. The draft is typed in the active locale's
 * number format, so the locale decimal separator is normalised ("0,5" -> 0.5 in `id`/`de`);
 * percentages have no grouping, so either decimal mark counts when only one is present.
 * Empty or unparsable text counts as 0 (never NaN).
 */
export function parseTargetDraft(draft: string, locale: string): number {
  const { decimal } = localeSeparators(locale);
  const altDecimal = decimal === "." ? "," : ".";
  // Percentages have no grouping, so the other decimal mark is read as a decimal too when
  // the locale's own one is absent ("39.5" in `id`, "0,5" in `en`).
  const draftForLocale =
    !draft.includes(decimal) && draft.includes(altDecimal)
      ? draft.split(altDecimal).join(decimal)
      : draft;
  const pct = Number.parseFloat(sanitizeNumericInput(draftForLocale, locale));
  return Number.isFinite(pct) ? pct : 0;
}

/** Parse every row's draft; the sum check and the PUT body both come from this one list. */
export function parseTargetRows(rows: readonly TargetRow[], locale: string): TargetWeight[] {
  return rows.map((r) => ({ key: r.key, targetPct: parseTargetDraft(r.draft, locale) }));
}

/** The PUT body: rows at 0 are left out so they are removed from the saved set. */
export function savableTargets(parsed: readonly TargetWeight[]): TargetWeight[] {
  return parsed.filter((r) => r.targetPct !== 0);
}

/** Append an asset-class row at 0% unless one for that key already exists. */
export function appendTargetRow(rows: TargetRow[], key: string, label: string): TargetRow[] {
  if (!key || rows.some((r) => r.key === key)) return rows;
  return [...rows, { key, label, draft: "0" }];
}

/** Asset classes from the closed list that have no row yet. */
export function availableAssetClasses(rows: readonly TargetRow[]): string[] {
  return ASSET_CLASS_OPTIONS.filter((key) => !rows.some((r) => r.key === key));
}

/** Reset: held rows back to their rounded actual share, unheld rows to 0. */
export function resetTargetRows(
  rows: readonly TargetRow[],
  slices: readonly TargetRowSlice[],
): TargetRow[] {
  const actualByKey = new Map(slices.map((s) => [s.key, Math.round(s.actualPct)]));
  return rows.map((r) => ({ ...r, draft: String(actualByKey.get(r.key) ?? 0) }));
}
