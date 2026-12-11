"use client";

import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { SettingRow } from "@/components/settings-page/parts";
import { usePwaInstall } from "@/lib/use-pwa-install";

/**
 * The "Install Pocket" row of Settings › Preferences: a direct action, not a setting. The
 * button fires the native `beforeinstallprompt` prompt (Chromium) or shows the manual
 * Add-to-Home-Screen hint (iOS, which has no such event) as a toast.
 *
 * Renders nothing once the app is already installed, or on browsers that support neither path
 * (e.g. desktop Safari, Firefox): a button that can't do anything is worse than no button.
 */
export function SettingsInstallItem() {
  const t = useTranslations("Settings");
  const tp = useTranslations("SettingsPage");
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

  return (
    <SettingRow label={tp("installLabel")} hint={tp("installHint")}>
      <Button type="button" variant="outline" size="sm" onClick={() => void handleClick()}>
        {tp("installAction")}
      </Button>
    </SettingRow>
  );
}
