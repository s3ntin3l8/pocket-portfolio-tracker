import { BentoBox } from "@/components/holdings/bento-box";
import { SettingRow } from "@/components/settings-sections/setting-row";
import { authViaKey } from "@/lib/auth-label";
import { isDevAuthBypass } from "@/lib/dev-auth";
import { getTranslations } from "next-intl/server";
import { Lock } from "lucide-react";
import { ThemeSwitcher } from "@/components/theme-switcher";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { ShortcutsToggle } from "@/components/shortcuts-toggle";
import { PushNotificationsToggle } from "@/components/settings-sections/push-notifications-toggle";
import { DisplayCurrency } from "@/components/display-currency";
import { UpdateProfile } from "@/components/update-profile";
import { ChangePassword } from "@/components/change-password";
import { AppVersion } from "@/components/app-version";
import { APP_VERSION } from "@/lib/version";

/**
 * The Settings "Account" section content — reused verbatim by both `/settings` (the
 * index route's desktop default) and `/settings/account` (the mobile drill-in target).
 * Each group is a box (DESIGN.md "Boxes") whose settings are rows divided by a 1px line.
 */
export async function AccountSection({
  me,
  localAuthAvailable = false,
}: {
  me: { name: string | null; displayCurrency: string; email: string; authSub: string } | null;
  /** AUTH_LOCAL_SECRET is configured — gates the Password card. Not gated on whether
   *  *this* user already has a local password set (the API has no such flag on /me):
   *  an OIDC-only user submitting it gets changePasswordErrors.no_local_password_set. */
  localAuthAvailable?: boolean;
}) {
  const t = await getTranslations("Settings");

  return (
    <div className="grid gap-3">
      {me && (
        <BentoBox title={t("account")}>
          <UpdateProfile initialName={me.name ?? ""} />
        </BentoBox>
      )}

      <BentoBox title={t("preferences")}>
        <div className="divide-y divide-line">
          <SettingRow label={t("displayCurrency")} first>
            <DisplayCurrency current={me?.displayCurrency ?? ""} />
          </SettingRow>
          <SettingRow label={t("language")}>
            <LocaleSwitcher />
          </SettingRow>
          <SettingRow label={t("appearance")}>
            <ThemeSwitcher />
          </SettingRow>
          <div className="py-3">
            <ShortcutsToggle />
          </div>
          <PushNotificationsToggle />
        </div>
      </BentoBox>

      {localAuthAvailable && me && (
        <BentoBox title={t("password")}>
          <ChangePassword email={me.email} />
        </BentoBox>
      )}

      <p className="flex items-center gap-2.5 px-1 text-body-sm text-muted-foreground">
        <Lock className="size-4 shrink-0" aria-hidden />
        <span>{t(authViaKey(me?.authSub, isDevAuthBypass()), { email: me?.email ?? "" })}</span>
      </p>
      <AppVersion
        ariaLabel={t("version", { version: APP_VERSION })}
        className="block text-center text-body-sm text-muted-foreground"
      />
    </div>
  );
}
