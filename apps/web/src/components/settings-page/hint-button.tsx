"use client";

import { useTranslations } from "next-intl";
import { CircleHelp } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

/**
 * A setting's longer hint behind a "?" beside its label, on phones only (from 760px the side
 * column's About box explains the section). The 44px button takes no extra line height.
 */
export function HintButton({ setting, hint }: { setting: string; hint: string }) {
  const t = useTranslations("SettingsPage");
  const name = t("aboutSetting", { setting });
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={name}
          className="-my-[0.6875rem] flex size-hit shrink-0 cursor-pointer items-center justify-center rounded-pill text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring tab:hidden"
        >
          <CircleHelp className="size-5" aria-hidden />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        collisionPadding={16}
        aria-label={name}
        className="text-body-sm tab:hidden"
      >
        {hint}
      </PopoverContent>
    </Popover>
  );
}
