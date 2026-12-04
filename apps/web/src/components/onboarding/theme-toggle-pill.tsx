"use client";

import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import { SEGMENTED, ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useThemeMode } from "@/lib/use-theme-mode";
import { Icon, ICONS } from "./icon";

type Mode = "light" | "dark";

/** Each option is a round 44px icon segment of the shared switch. */
const ITEM = "size-hit px-0";

function SunIcon() {
  // `ICONS.moonPath` is the ray set of the design's sun glyph — hence the circle.
  return (
    <svg
      width={16}
      height={16}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <circle cx="12" cy="12" r="4" />
      <path d={ICONS.moonPath} />
    </svg>
  );
}

/** The onboarding flow's compact light/dark switch (distinct from the app-wide
 *  `theme-toggle.tsx`): the shared segmented switch (DESIGN.md "Switches and pickers") with
 *  icon options. Rendered both fixed-desktop and inline-mobile. */
export function ThemeTogglePill({ className }: { className?: string }) {
  const { mounted, isDark, setTheme } = useThemeMode();
  const t = useTranslations("Onboarding");

  // The theme is unknown on the server, so render an inert track with nothing active until
  // mounted — guessing would flash the wrong item on hydration.
  if (!mounted) {
    const inert =
      "inline-flex size-hit items-center justify-center text-muted-foreground select-none";
    return (
      <div role="group" aria-label={t("themeLabel")} className={cn(SEGMENTED, className)}>
        <div className={inert}>
          <SunIcon />
        </div>
        <div className={inert}>
          <Icon d={ICONS.sun} size={16} />
        </div>
      </div>
    );
  }

  const value: Mode = isDark ? "dark" : "light";

  return (
    <ToggleGroup<Mode>
      value={value}
      onValueChange={setTheme}
      aria-label={t("themeLabel")}
      className={className}
    >
      <ToggleGroupItem value="light" aria-label={t("themeLight")} className={ITEM}>
        <SunIcon />
      </ToggleGroupItem>
      <ToggleGroupItem value="dark" aria-label={t("themeDark")} className={ITEM}>
        {/* `ICONS.sun` is the design's crescent path. */}
        <Icon d={ICONS.sun} size={16} />
      </ToggleGroupItem>
    </ToggleGroup>
  );
}
