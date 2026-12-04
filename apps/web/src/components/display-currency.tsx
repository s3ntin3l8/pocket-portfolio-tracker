"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useApiClient } from "@/lib/api";
import { useRouter } from "@/i18n/navigation";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

const CURRENCIES = ["IDR", "USD", "EUR", "SGD"];

/**
 * Standalone "Display currency" control — a full-width segmented chip group that persists
 * the choice immediately (like the language and tax-regime toggles), rather than being
 * bundled into the name form's explicit Save. Every total in the app is rendered through
 * this currency, so flipping it re-derives the server data via `router.refresh()`.
 */
export function DisplayCurrency({ current }: { current: string }) {
  const t = useTranslations("Settings");
  const api = useApiClient();
  const router = useRouter();
  const [value, setValue] = useState(current);
  const [pending, setPending] = useState<string | null>(null);

  async function select(ccy: string) {
    if (ccy === value || pending) return;
    setPending(ccy);
    try {
      await api.updateMe({ displayCurrency: ccy });
      setValue(ccy);
      // Mirror the choice into a cookie (1y) so the logged-out landing page can format its
      // demo figure in a returning user's currency — `user_preferences` stays the source of
      // truth for every authed page, this is purely a pre-login cosmetic fallback.
      document.cookie = `display_currency=${ccy}; path=/; max-age=31536000; samesite=lax`;
      router.refresh();
    } finally {
      setPending(null);
    }
  }

  return (
    <div className="space-y-1.5">
      <ToggleGroup
        value={value}
        onValueChange={select}
        disabled={pending !== null}
        aria-label={t("displayCurrency")}
        className="w-full"
      >
        {CURRENCIES.map((c) => (
          <ToggleGroupItem key={c} value={c} className="flex-1 px-2">
            {c}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      <p className="text-body-sm text-muted-foreground">{t("displayCurrencyHint")}</p>
    </div>
  );
}
