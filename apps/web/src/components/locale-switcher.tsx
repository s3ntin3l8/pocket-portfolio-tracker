"use client";

import { useEffect } from "react";
import { useLocale, useTranslations } from "next-intl";
import { usePathname, useRouter } from "@/i18n/navigation";
import { useSaveToast } from "@/components/ui/save-toast";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

const LOCALES = ["en", "id"] as const;
type AppLocale = (typeof LOCALES)[number];

/** Set before a language switch: the page in the new language confirms it with the toast. */
export const LOCALE_SAVED_KEY = "pocket:locale-saved-from";

const isLocale = (v: string | null): v is AppLocale => LOCALES.some((l) => l === v);

/**
 * The language choice: a segmented pair, saved by switching the route's locale. That is a
 * navigation, so the save toast is drawn on arrival (the previous language is kept in session
 * storage for Undo). The section hash (`#preferences`) is kept across the switch.
 */
export function LocaleSwitcher() {
  const locale = useLocale();
  const pathname = usePathname();
  const router = useRouter();
  const t = useTranslations("Settings");
  const toast = useSaveToast();

  const go = (next: AppLocale, from: AppLocale | null) => {
    if (from) sessionStorage.setItem(LOCALE_SAVED_KEY, from);
    else sessionStorage.removeItem(LOCALE_SAVED_KEY);
    router.replace(`${pathname}${window.location.search}${window.location.hash}`, {
      locale: next,
    });
  };

  // Arrived from a switch: confirm it, with Undo back to the previous language.
  useEffect(() => {
    const from = sessionStorage.getItem(LOCALE_SAVED_KEY);
    if (!isLocale(from)) return;
    sessionStorage.removeItem(LOCALE_SAVED_KEY);
    if (from === locale) return;
    toast.saved(() => go(from, null));
    // Arrival only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <ToggleGroup
      value={locale}
      onValueChange={(next) => {
        if (isLocale(next) && next !== locale && isLocale(locale)) go(next, locale);
      }}
      aria-label={t("language")}
      className="w-full tab:w-auto"
    >
      {LOCALES.map((l) => (
        <ToggleGroupItem key={l} value={l} className="flex-1 px-2 tab:flex-none tab:px-[0.9rem]">
          {t.has(`languageOptions.${l}`) ? t(`languageOptions.${l}`) : t("language")}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
