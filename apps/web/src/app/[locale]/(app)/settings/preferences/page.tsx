import { setRequestLocale } from "next-intl/server";
import { SettingsPage } from "@/components/settings-page/settings-page";

/** Settings › Preferences: its own sub-page on phones, the one Settings page landed on its section from 760px. */
export default async function SettingsPreferencesPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <SettingsPage active="preferences" />;
}
