"use client";

import { useLocale, useTranslations } from "next-intl";
import { MenuTile, SettingsMenu } from "@/components/settings-frame/settings-menu";
import { useThemeMode } from "@/lib/use-theme-mode";
import { ACCOUNTS_HREF, Identity, useDataCheckStatus } from "@/components/settings-page/side";

/**
 * The phone menu at `/settings` (below 760px): the login, Accounts, Admin (admins only), then the
 * four sections as glanceable boxes in a 2 × 2 grid, and the version line.
 */
export function SettingsPhoneMenu({
  identity,
  accounts,
  server,
  values,
  version,
}: {
  identity: { name: string | null; email: string } | null;
  accounts: { counts: string; attention: string | null };
  /** Admins only: the Server status line. */
  server: { line: string | null; alert: boolean } | null;
  /** Each section's current values, e.g. "Germany · Purchase price · 2 benchmarks". */
  values: { investing: string; assistant: string; displayCurrency: string };
  version: React.ReactNode;
}) {
  const t = useTranslations("Settings");
  const tp = useTranslations("SettingsPage");
  const locale = useLocale();
  const { theme, mounted } = useThemeMode();
  const checks = useDataCheckStatus();

  const language = t.has(`languageOptions.${locale}`) ? t(`languageOptions.${locale}`) : locale;
  const appearance =
    mounted && theme && t.has(`appearanceOptions.${theme}`)
      ? t(`appearanceOptions.${theme}`)
      : null;
  const preferences = [values.displayCurrency, language, appearance]
    .filter(Boolean)
    .join("\u00a0· ");

  return (
    <div className="grid gap-3">
      {identity && (
        <div className="rounded-box bg-card p-3.5 text-card-foreground">
          <Identity name={identity.name} email={identity.email} />
        </div>
      )}
      <SettingsMenu label={t("title")}>
        {accounts.attention ? (
          <MenuTile
            href={ACCOUNTS_HREF}
            title={tp("accountsTitle")}
            value={tp("accountsValue")}
            status={`${accounts.counts} · ${accounts.attention}`}
            alert
          />
        ) : (
          <MenuTile
            href={ACCOUNTS_HREF}
            title={tp("accountsTitle")}
            value={tp("accountsValue")}
            status={accounts.counts}
          />
        )}
        {server &&
          (server.alert && server.line ? (
            <MenuTile
              href="/admin"
              title={t("adminLink")}
              value={tp("serverTitle")}
              status={server.line}
              alert
            />
          ) : (
            <MenuTile
              href="/admin"
              title={t("adminLink")}
              value={tp("serverTitle")}
              status={server.line ?? undefined}
            />
          ))}
        <div className="grid grid-cols-2 gap-3">
          <MenuTile href="/settings/preferences" title={t("preferences")} value={preferences} />
          <MenuTile href="/settings/investing" title={t("navInvesting")} value={values.investing} />
          <MenuTile
            href="/settings/assistant"
            title={tp("assistantTitle")}
            value={values.assistant}
          />
          {checks.alert ? (
            <MenuTile
              href="/settings/maintenance"
              title={tp("maintenanceTitle")}
              value={tp("maintenanceValue")}
              status={checks.title}
              alert
            />
          ) : (
            <MenuTile
              href="/settings/maintenance"
              title={tp("maintenanceTitle")}
              value={tp("maintenanceValue")}
            />
          )}
        </div>
      </SettingsMenu>
      <div className="text-center text-body-sm text-muted-foreground">{version}</div>
    </div>
  );
}
