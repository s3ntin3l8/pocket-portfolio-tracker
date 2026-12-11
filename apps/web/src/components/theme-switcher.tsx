"use client";

import { useTranslations } from "next-intl";
import {
  SEGMENTED,
  SEGMENT_ITEM,
  ToggleGroup,
  ToggleGroupItem,
} from "@/components/ui/toggle-group";
import { cn } from "@/lib/utils";
import { useAutoSave } from "@/lib/use-auto-save";
import { useThemeMode } from "@/lib/use-theme-mode";

const THEMES = ["light", "dark", "system"] as const;
type ThemeChoice = (typeof THEMES)[number];

function isThemeChoice(v: string | undefined): v is ThemeChoice {
  return THEMES.some((th) => th === v);
}

const ITEM = "flex-1 px-2 tab:flex-none tab:px-[0.9rem]";

/** Appearance: light, dark or system, stored in this browser; saved at once with Undo. */
export function ThemeSwitcher() {
  const { theme, setTheme, mounted } = useThemeMode();
  const t = useTranslations("Settings");
  const auto = useAutoSave<ThemeChoice>({
    value: isThemeChoice(theme) ? theme : "system",
    save: async (next) => setTheme(next),
  });
  const label = (th: ThemeChoice) =>
    t.has(`appearanceOptions.${th}`) ? t(`appearanceOptions.${th}`) : t("appearance");

  if (!mounted) {
    return (
      <div role="group" aria-label={t("appearance")} className={cn(SEGMENTED, "w-full tab:w-auto")}>
        {THEMES.map((th) => (
          <div key={th} className={cn(SEGMENT_ITEM, ITEM, "select-none")}>
            {label(th)}
          </div>
        ))}
      </div>
    );
  }

  return (
    <ToggleGroup<ThemeChoice>
      value={auto.value}
      onValueChange={(next) => void auto.commit(next)}
      aria-label={t("appearance")}
      className="w-full tab:w-auto"
    >
      {THEMES.map((th) => (
        <ToggleGroupItem key={th} value={th} className={ITEM}>
          {label(th)}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
