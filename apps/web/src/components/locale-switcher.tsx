"use client";

import { useLocale, useTranslations } from "next-intl";
import { usePathname, useRouter } from "@/i18n/navigation";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

const LOCALES = ["en", "id"] as const;

/** Two-option pill pair — same visual pattern as `PreferenceChips` (Tax regime/cost-basis
 *  toggles), showing both languages at once rather than a single "tap to flip" button. */
export function LocaleSwitcher() {
  const locale = useLocale();
  const pathname = usePathname();
  const router = useRouter();
  const t = useTranslations("Settings");

  return (
    <ToggleGroup
      value={locale}
      onValueChange={(l) => router.replace(pathname, { locale: l })}
      aria-label={t("language")}
      className="w-full"
    >
      {LOCALES.map((l) => (
        <ToggleGroupItem key={l} value={l} className="flex-1 px-2">
          {t.has(`languageOptions.${l}`) ? t(`languageOptions.${l}`) : t("language")}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
