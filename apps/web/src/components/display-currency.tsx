"use client";

import { useTranslations } from "next-intl";
import { useApiClient } from "@/lib/api";
import { useRouter } from "@/i18n/navigation";
import { useAutoSave } from "@/lib/use-auto-save";
import { Select } from "@/components/ui/select";
import { CurrencyOptions } from "@/components/ui/currency-options";

/** Mirror the choice into a cookie (1y) so the logged-out landing page can format its demo
 *  figure in a returning user's currency; `user_preferences` stays the source of truth. */
function writeCurrencyCookie(ccy: string) {
  document.cookie = `display_currency=${ccy}; path=/; max-age=31536000; samesite=lax`;
}

/**
 * "Display currency": a select saved the moment it is picked (the save rule), with Undo in
 * the save toast. Every total in the app is rendered through this currency, so a save
 * re-derives the server data via `router.refresh()`. The cookie is written inside the save, so
 * Undo and Retry set it too.
 */
export function DisplayCurrency({ current }: { current: string }) {
  const t = useTranslations("Settings");
  const api = useApiClient();
  const router = useRouter();
  const auto = useAutoSave({
    value: current,
    save: async (ccy: string) => {
      await api.updateMe({ displayCurrency: ccy });
      writeCurrencyCookie(ccy);
    },
    onSaved: () => router.refresh(),
  });

  return (
    <Select
      value={auto.value}
      onChange={(e) => void auto.commit(e.target.value)}
      aria-label={t("displayCurrency")}
      className="w-full tab:w-auto"
    >
      <CurrencyOptions current={auto.value} />
    </Select>
  );
}
