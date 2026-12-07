"use client";

import { useTranslations } from "next-intl";
import { useTableSort, type ColDef } from "@/lib/table-sort";
import { formatMoney, formatPercentPoints } from "@/lib/utils";
import { ID_INCOME_CATEGORIES, type IdIncomeTax } from "@portfolio/core";
import {
  TaxBody,
  TaxBox,
  TaxCell,
  TaxEmpty,
  TaxFoot,
  TaxHead,
  TaxLeadCell,
  TaxMainCell,
  TaxNote,
  TaxRow,
  TaxTable,
  TaxTh,
} from "./tax-table";
import { TaxSource, taxSourceText } from "./tax-source";
import type { TaxDepotRef } from "@/lib/tax-depot-refs";

type SourceLabel = (r: IdIncomeTax) => string;
type DepotRefs = Readonly<Record<string, TaxDepotRef>>;

/** The paying depot of a cash income row, when the API names one and it is in `refs`. */
function cashDepot(r: IdIncomeTax, refs: DepotRefs | undefined): TaxDepotRef | undefined {
  const id = r.cashSource?.portfolioId;
  return id ? refs?.[id] : undefined;
}

/** The Source cell's label: the instrument symbol, or for cash income (no instrument) its
 *  translated type and own currency ("Cash interest · EUR") — never the API's fallback. */
function useCashLabel(): SourceLabel {
  const t = useTranslations("Tax");
  return (r) => {
    if (!r.cashSource) return r.symbol;
    const key = `cashSource.${r.cashSource.type}`;
    const values = { currency: r.cashSource.currency };
    // The cash-source type is dynamic: an unknown one falls back to a catalogue key, never
    // to the key path.
    return t.has(key) ? t(key, values) : t("cashSourceOther", values);
  };
}

/** The Source cell's full text (the paying depot's name first for cash income), which the
 *  column also sorts by. */
function useSourceLabel(refs: DepotRefs | undefined): SourceLabel {
  const label = useCashLabel();
  return (r) => taxSourceText(label(r), cashDepot(r, refs));
}

// Sorting by Source follows the label the reader sees, so the columns take it as an argument.
const idIncomeCols = (label: SourceLabel): ColDef<IdIncomeTax>[] => [
  { key: "source", get: label, type: "text" },
  { key: "type", get: (r) => r.category, type: "text" },
  { key: "gross", get: (r) => Number(r.gross), type: "numeric" },
  { key: "tax", get: (r) => Number(r.tax ?? 0), type: "numeric" },
  { key: "net", get: (r) => Number(r.net ?? 0), type: "numeric" },
];

const idForeignCols = (label: SourceLabel): ColDef<IdIncomeTax>[] => [
  { key: "source", get: label, type: "text" },
  { key: "gross", get: (r) => Number(r.gross), type: "numeric" },
  { key: "foreignTax", get: (r) => Number(r.foreignTaxWithheld ?? 0), type: "numeric" },
];

/** "10%" for "0.10" — the category's statutory final rate. */
function rateLabel(rate: string | null, locale: string): string | null {
  return rate === null ? null : formatPercentPoints(Number(rate) * 100, locale, 0);
}

/** "Investment income · final tax by type" — the year's Indonesian income, one row per
 *  (instrument, category), each taxed at its own final rate (see `indonesianFinalTax`).
 *  Withheld-at-source tax is labelled as such so it doesn't read as tax still to pay;
 *  foreign income is not in this table (see {@link IdForeignIncomeTable}). */
export function IdIncomeTable({
  rows,
  totalIncomeGross,
  totalIncomeTax,
  totalIncomeNet,
  depotRefs,
  currency,
  locale,
  year,
  tone,
  className,
}: {
  /** Indonesian rows only (callers drop `category === "foreign"`). */
  rows: IdIncomeTax[];
  totalIncomeGross: string;
  totalIncomeTax: string;
  totalIncomeNet: string;
  /** Portfolio id → name and code, for a cash row's paying depot. */
  depotRefs?: DepotRefs;
  currency: string;
  locale: string;
  year: number;
  /** `side`: the quiet secondary box (the Evidence tier). */
  tone?: "main" | "side";
  className?: string;
}) {
  const t = useTranslations("Tax");
  const fmt = (n: string | number) => formatMoney(Number(n), currency, locale);
  const cashLabel = useCashLabel();
  const sourceLabel = useSourceLabel(depotRefs);
  const sort = useTableSort<IdIncomeTax>(idIncomeCols(sourceLabel));
  // One note per category present, in the categories' display order.
  const notes = ID_INCOME_CATEGORIES.filter(
    (c) => c !== "foreign" && rows.some((r) => r.category === c),
  );

  const taxNote = (r: IdIncomeTax): string | null => {
    // Exempt bank interest has nothing withheld: don't call its 0 "withheld at source".
    if (r.exemption) return t("id.incomeTable.exempt");
    if (r.withheldAtSource) {
      if (r.taxBasis === "recorded") return t("id.incomeTable.withheldRecorded");
      if (r.taxBasis === "mixed") return t("id.incomeTable.withheldMixed");
      return t("id.incomeTable.withheld");
    }
    if (r.category === "domestic_dividend") return t("id.incomeTable.selfPay");
    if (r.category === "fund_distribution") return t("id.incomeTable.notTaxed");
    return null;
  };

  // The category and the exemption are dynamic keys: an unknown one falls back to a
  // catalogue key, never to the key path.
  const categoryLabel = (r: IdIncomeTax): string => {
    const key = `id.category.${r.category}`;
    return t.has(key) ? t(key) : t("id.categoryOther");
  };
  const exemptionLabel = (r: IdIncomeTax): string | null => {
    if (!r.exemption) return null;
    const key = `id.exemption.${r.exemption}`;
    return t.has(key) ? t(key) : t("id.incomeTable.exempt");
  };

  return (
    <TaxBox title={t("id.incomeTable.title")} className={className} tone={tone}>
      {rows.length === 0 ? (
        <TaxEmpty>{t("id.incomeTable.empty", { year })}</TaxEmpty>
      ) : (
        <>
          <TaxTable
            caption={t("id.incomeTable.title")}
            widths={[undefined, undefined, "9rem", "9rem", "9rem"]}
          >
            <TaxHead>
              <TaxTh colKey="source" sort={sort}>
                {t("id.incomeTable.source")}
              </TaxTh>
              <TaxTh colKey="type" sort={sort}>
                {t("id.incomeTable.type")}
              </TaxTh>
              <TaxTh colKey="gross" sort={sort} align="end">
                {t("id.incomeTable.gross")}
              </TaxTh>
              <TaxTh colKey="tax" sort={sort} align="end">
                {t("id.incomeTable.tax")}
              </TaxTh>
              <TaxTh colKey="net" sort={sort} align="end">
                {t("id.incomeTable.net")}
              </TaxTh>
            </TaxHead>
            <TaxBody>
              {sort.sort(rows).map((r, i) => {
                const note = taxNote(r);
                const exemption = exemptionLabel(r);
                return (
                  // Merged holder payloads can repeat an instrument: the index keeps keys unique.
                  <TaxRow key={`${r.instrumentId ?? sourceLabel(r)}:${r.category}:${i}`}>
                    <TaxLeadCell className="font-semibold">
                      <TaxSource label={cashLabel(r)} depot={cashDepot(r, depotRefs)} />
                    </TaxLeadCell>
                    {/* The type reads as part of the row's name on a phone: ink, on its own line. */}
                    <TaxCell className="max-tab:basis-full max-tab:text-body max-tab:text-foreground">
                      {categoryLabel(r)}
                      {exemption
                        ? ` · ${exemption}`
                        : r.rate !== null && ` · ${rateLabel(r.rate, locale)}`}
                    </TaxCell>
                    <TaxCell numeric label={t("id.incomeTable.gross")}>
                      {fmt(r.gross)}
                    </TaxCell>
                    <TaxCell numeric label={t("id.incomeTable.tax")}>
                      {Number(r.tax ?? 0) !== 0 ? fmt(r.tax ?? 0) : "—"}
                      {note && (
                        <span className="text-muted-foreground max-tab:before:content-['_·_'] tab:block tab:text-body-sm">
                          {note}
                        </span>
                      )}
                    </TaxCell>
                    <TaxMainCell>{fmt(r.net ?? 0)}</TaxMainCell>
                  </TaxRow>
                );
              })}
            </TaxBody>
            <TaxFoot>
              <TaxRow kind="total">
                <TaxLeadCell>{t("id.incomeTable.total")}</TaxLeadCell>
                <TaxCell empty />
                <TaxCell numeric label={t("id.incomeTable.gross")}>
                  {fmt(totalIncomeGross)}
                </TaxCell>
                <TaxCell numeric label={t("id.incomeTable.tax")}>
                  {fmt(totalIncomeTax)}
                </TaxCell>
                <TaxMainCell>{fmt(totalIncomeNet)}</TaxMainCell>
              </TaxRow>
            </TaxFoot>
          </TaxTable>
          <ul className="grid list-disc gap-1 pl-5 text-body-sm text-muted-foreground">
            {notes.map((c) => (
              <li key={c}>{t.has(`id.notes.${c}`) ? t(`id.notes.${c}`) : t("id.notesOther")}</li>
            ))}
          </ul>
        </>
      )}
    </TaxBox>
  );
}

/** "Foreign income · not in the estimate" — foreign-source income is ordinary income at the
 *  holder's marginal rate with a foreign tax credit, which Pocket can't compute, so it is
 *  listed with the foreign tax withheld and kept out of every final-tax total. Renders
 *  nothing when there is no foreign income. */
export function IdForeignIncomeTable({
  rows,
  foreignIncomeGross,
  foreignTaxWithheld,
  depotRefs,
  currency,
  locale,
  tone,
  className,
}: {
  /** Foreign rows only (`category === "foreign"`). */
  rows: IdIncomeTax[];
  foreignIncomeGross: string;
  foreignTaxWithheld: string;
  /** Portfolio id → name and code, for a cash row's paying depot. */
  depotRefs?: DepotRefs;
  currency: string;
  locale: string;
  /** `side`: the quiet secondary box (the Evidence tier). */
  tone?: "main" | "side";
  className?: string;
}) {
  const t = useTranslations("Tax");
  const fmt = (n: string | number) => formatMoney(Number(n), currency, locale);
  const cashLabel = useCashLabel();
  const sourceLabel = useSourceLabel(depotRefs);
  const sort = useTableSort<IdIncomeTax>(idForeignCols(sourceLabel));
  if (rows.length === 0) return null;

  return (
    <TaxBox title={t("id.foreignTable.title")} className={className} tone={tone}>
      <TaxTable caption={t("id.foreignTable.title")} widths={[undefined, "9rem", "9rem"]}>
        <TaxHead>
          <TaxTh colKey="source" sort={sort}>
            {t("id.foreignTable.source")}
          </TaxTh>
          <TaxTh colKey="gross" sort={sort} align="end">
            {t("id.foreignTable.gross")}
          </TaxTh>
          <TaxTh colKey="foreignTax" sort={sort} align="end">
            {t("id.foreignTable.foreignTax")}
          </TaxTh>
        </TaxHead>
        <TaxBody>
          {sort.sort(rows).map((r, i) => (
            <TaxRow key={`${r.instrumentId ?? sourceLabel(r)}:${i}`}>
              <TaxLeadCell className="font-semibold">
                <TaxSource label={cashLabel(r)} depot={cashDepot(r, depotRefs)} />
              </TaxLeadCell>
              <TaxCell numeric label={t("id.foreignTable.gross")}>
                {fmt(r.gross)}
              </TaxCell>
              <TaxMainCell>
                {Number(r.foreignTaxWithheld ?? 0) !== 0 ? fmt(r.foreignTaxWithheld ?? 0) : "—"}
              </TaxMainCell>
            </TaxRow>
          ))}
        </TaxBody>
        <TaxFoot>
          <TaxRow kind="total">
            <TaxLeadCell>{t("id.foreignTable.total")}</TaxLeadCell>
            <TaxCell numeric label={t("id.foreignTable.gross")}>
              {fmt(foreignIncomeGross)}
            </TaxCell>
            <TaxMainCell>{fmt(foreignTaxWithheld)}</TaxMainCell>
          </TaxRow>
        </TaxFoot>
      </TaxTable>
      <TaxNote>{t("id.foreignTable.note")}</TaxNote>
    </TaxBox>
  );
}
