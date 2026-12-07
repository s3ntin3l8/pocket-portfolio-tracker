"use client";

import { useTranslations } from "next-intl";
import type { FeeKind, FeesReport } from "@portfolio/api-client";

type NotIncluded = FeesReport["notIncluded"][number];

/**
 * The Costs report's labels per kind as closed maps (not template-literal keys), so every
 * label is checked at build time and a kind the API adds later fails `tsc` here.
 */
export function useCostsLabels() {
  const t = useTranslations("CostsReport");
  const kind: Record<FeeKind, string> = {
    order: t("kinds.order"),
    savingsPlan: t("kinds.savingsPlan"),
    account: t("kinds.account"),
    financing: t("kinds.financing"),
    other: t("kinds.other"),
  };
  const kindDef: Record<FeeKind, string> = {
    order: t("kindDefs.order"),
    savingsPlan: t("kindDefs.savingsPlan"),
    account: t("kindDefs.account"),
    financing: t("kindDefs.financing"),
    other: t("kindDefs.other"),
  };
  const countedAs: Record<FeeKind | "none", string> = {
    order: t("countedAs.order"),
    savingsPlan: t("countedAs.savingsPlan"),
    account: t("countedAs.account"),
    financing: t("countedAs.financing"),
    other: t("countedAs.other"),
    none: t("countedAs.none"),
  };
  const notIncluded: Record<NotIncluded, string> = {
    fund_ongoing_charges: t("notIncluded.fund_ongoing_charges"),
    bid_ask_spread: t("notIncluded.bid_ask_spread"),
    fx_conversion_markup: t("notIncluded.fx_conversion_markup"),
    costs_inside_the_price: t("notIncluded.costs_inside_the_price"),
  };
  return { kind, kindDef, countedAs, notIncluded };
}
