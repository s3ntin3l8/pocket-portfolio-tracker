"use client";

import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Download } from "lucide-react";
import { cn } from "@/lib/utils";
import { usePwaInstall } from "@/lib/use-pwa-install";
import { SHELL_ICON } from "@/components/settings-shell";

/**
 * The "Install app" settings-menu row — a direct action, not a link to a sub-page.
 * Unlike every other settings section, install has no content of its own: clicking it
 * fires the native `beforeinstallprompt` prompt (Chromium) or surfaces the manual
 * Add-to-Home-Screen hint (iOS, which has no such event) via toast.
 *
 * Renders nothing once the app is already installed, or on browsers that support
 * neither path (e.g. desktop Safari, Firefox) — a button that can't do anything is
 * worse than no button. Rendered twice by `SettingsLayout` (`variant="rail"` for the
 * desktop nav, `variant="landing"` for the mobile menu) via `SettingsShell`'s
 * `railExtra`/`landingExtra` slots, always placed after the Admin entry.
 */
export function SettingsInstallItem({ variant }: { variant: "rail" | "landing" }) {
  const t = useTranslations("Settings");
  const { deferred, eligible, install, isStandalone } = usePwaInstall();

  if (isStandalone || !eligible) return null;
  if (!deferred && !eligible.ios) return null;

  async function handleClick() {
    if (deferred) {
      await install();
    } else if (eligible?.ios) {
      toast.info(t("installAppIosTitle"), { description: t("installAppIosHint") });
    }
  }

  const icon = (
    <span
      className={cn(
        SHELL_ICON,
        variant === "rail" ? "size-8 [&>svg]:size-4" : "size-9 [&>svg]:size-[18px]",
      )}
    >
      <Download />
    </span>
  );

  if (variant === "rail") {
    return (
      <button
        type="button"
        onClick={handleClick}
        className="flex min-h-hit w-full items-center gap-3 rounded-tile px-2.5 py-1.5 text-body text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
      >
        {icon}
        <span className="min-w-0 flex-1 truncate text-left">{t("navInstall")}</span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={handleClick}
      className="flex min-h-hit w-full items-center gap-3 px-3.5 py-3 text-left transition-colors hover:bg-muted/50"
    >
      {icon}
      <div className="min-w-0 flex-1">
        <div className="truncate text-body font-medium">{t("navInstall")}</div>
        <div className="truncate text-body-sm text-muted-foreground">{t("navInstallSub")}</div>
      </div>
    </button>
  );
}
