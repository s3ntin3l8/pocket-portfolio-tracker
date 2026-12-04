"use client";

import { useTranslations } from "next-intl";
import {
  SEGMENTED,
  SEGMENT_ITEM,
  ToggleGroup,
  ToggleGroupItem,
} from "@/components/ui/toggle-group";
import { cn } from "@/lib/utils";
import { useThemeMode } from "@/lib/use-theme-mode";

const THEMES = ["light", "dark", "system"] as const;
type ThemeChoice = (typeof THEMES)[number];

function isThemeChoice(v: string | undefined): v is ThemeChoice {
  return THEMES.some((th) => th === v);
}

export function ThemeSwitcher() {
  const { theme, setTheme, mounted } = useThemeMode();
  const t = useTranslations("Settings");

  if (!mounted) {
    return (
      <div role="group" aria-label={t("appearance")} className={cn(SEGMENTED, "w-full")}>
        {THEMES.map((th) => (
          <div key={th} className={cn(SEGMENT_ITEM, "flex-1 px-2 select-none")}>
            {t.has(`appearanceOptions.${th}`) ? t(`appearanceOptions.${th}`) : t("appearance")}
          </div>
        ))}
      </div>
    );
  }

  return (
    <ToggleGroup<ThemeChoice>
      value={isThemeChoice(theme) ? theme : "system"}
      onValueChange={setTheme}
      aria-label={t("appearance")}
      className="w-full"
    >
      {THEMES.map((th) => (
        <ToggleGroupItem key={th} value={th} className="flex-1 px-2">
          {t.has(`appearanceOptions.${th}`) ? t(`appearanceOptions.${th}`) : t("appearance")}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
