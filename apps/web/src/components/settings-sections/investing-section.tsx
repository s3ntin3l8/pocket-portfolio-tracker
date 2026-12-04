import { BentoBox } from "@/components/holdings/bento-box";
import { SettingRow } from "@/components/settings-sections/setting-row";
import { getTranslations } from "next-intl/server";
import { PreferenceChips } from "@/components/preference-chips";
import { BenchmarkSettingsForm } from "@/components/settings-sections/benchmark-settings-form";
import { AssistantHistoryToggle } from "@/components/settings-sections/assistant-history-toggle";
import { AssistantAttachmentsToggle } from "@/components/settings-sections/assistant-attachments-toggle";
import { RetirementAgeForm } from "@/components/settings-sections/retirement-age-form";
import type { UserPreferences } from "@portfolio/api-client";

/**
 * The Settings "Investing" section — real chip controls backed by the global
 * `user_preferences.taxRegime`/`costBasisMode` columns. Tax regime and cost basis
 * are grouped into one box; retirement, benchmarks and the assistant are boxes of their own.
 */
export async function InvestingSection({ prefs }: { prefs: UserPreferences | null }) {
  const t = await getTranslations("Settings");
  const taxRegime = prefs?.taxRegime ?? "DE";
  const costBasisMode = prefs?.costBasisMode ?? "purchase_price";

  return (
    <div className="grid gap-3">
      <BentoBox title={t("investingTaxLabel")}>
        <div className="divide-y divide-line">
          <div className="grid gap-2 pb-3">
            <PreferenceChips
              variant="wide"
              prefKey="taxRegime"
              aria-label={t("investingTaxLabel")}
              current={taxRegime}
              options={[
                { value: "DE", label: t("taxCodeGermany") },
                { value: "ID", label: t("taxCodeIndonesia") },
              ]}
            />
            <p className="text-body-sm text-muted-foreground">
              {taxRegime === "ID" ? t("investingTaxNoteId") : t("investingTaxNoteDe")}
            </p>
          </div>
          <SettingRow label={t("investingCostBasisLabel")} className="pb-0">
            <PreferenceChips
              variant="wide"
              prefKey="costBasisMode"
              aria-label={t("investingCostBasisLabel")}
              current={costBasisMode}
              options={[
                { value: "purchase_price", label: t("costBasisPurchasePrice") },
                { value: "total_paid", label: t("costBasisTotalPaid") },
              ]}
            />
            <p className="text-body-sm text-muted-foreground">{t("investingCostBasisNote")}</p>
          </SettingRow>
        </div>
      </BentoBox>

      <BentoBox title={t("retirementLabel")}>
        <RetirementAgeForm age={prefs?.retirementAge ?? null} />
      </BentoBox>

      <BentoBox title={t("benchmarkLabel")}>
        <BenchmarkSettingsForm
          symbols={prefs?.benchmarkSymbols ?? []}
          rate={prefs?.riskFreeRate ?? null}
        />
      </BentoBox>

      <BentoBox title={t("assistantLabel")}>
        <div className="divide-y divide-line">
          <div className="pb-3">
            <AssistantHistoryToggle enabled={prefs?.assistantSaveHistory ?? false} />
          </div>
          <div className="pt-3">
            <AssistantAttachmentsToggle enabled={prefs?.assistantAttachments ?? false} />
          </div>
        </div>
      </BentoBox>
    </div>
  );
}
