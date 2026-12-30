"use client";

import { ChevronDown } from "lucide-react";
import { useTranslations } from "next-intl";
import { SEGMENTED, SEGMENT_ITEM } from "@/components/ui/toggle-group";
import { SegmentedSwitch } from "@/components/ui/segmented-switch";
import { cn } from "@/lib/utils";
import { useAutoSave } from "@/lib/use-auto-save";
import { useThemeMode } from "@/lib/use-theme-mode";

const THEMES = ["light", "dark", "system"] as const;
type ThemeChoice = (typeof THEMES)[number];

function isThemeChoice(v: string | undefined): v is ThemeChoice {
  return THEMES.some((th) => th === v);
}

const ITEM = "flex-1 px-2 tab:px-[0.9rem]";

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
      <>
        <div className="w-full max-tab:hidden">
          <div role="group" aria-label={t("appearance")} className={cn(SEGMENTED, "w-full")}>
            {THEMES.map((th) => (
              <div key={th} className={cn(SEGMENT_ITEM, ITEM, "select-none")}>
                {label(th)}
              </div>
            ))}
          </div>
        </div>
        <div className="w-full tab:hidden">
          <div
            aria-hidden="true"
            className="flex h-hit min-w-0 w-full items-center justify-between gap-2 rounded-pill bg-card pl-4 pr-3.5 text-left text-body-sm font-medium text-foreground shadow-[inset_0_0_0_1px_var(--line-strong)] select-none"
          >
            <span className="truncate">{label("system")}</span>
            <ChevronDown aria-hidden className="size-4 shrink-0 text-muted-foreground" />
          </div>
        </div>
      </>
    );
  }

  return (
    <SegmentedSwitch<ThemeChoice>
      label={t("appearance")}
      value={auto.value}
      onChange={(next) => void auto.commit(next)}
      options={THEMES.map((th) => ({ value: th, label: label(th) }))}
    />
  );
}
