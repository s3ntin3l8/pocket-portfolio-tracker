import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { SettingsPage } from "@/components/settings-page/settings-page";
import { isSettingsSection } from "@/components/settings-page/sections";

/**
 * `/settings` and its sub-routes (`/settings/preferences`, `…/investing`, `…/assistant`,
 * `…/maintenance`): one route, so the one page compiles once. `/settings` is the menu on phones
 * and the one Settings page from 760px; a sub-route is its own sub-page on phones and lands on
 * its section from 760px. The static siblings (`account`, `connections`, `portfolios`) win over
 * this catch-all.
 */
export default async function SettingsRoute({
  params,
}: {
  params: Promise<{ locale: string; section?: string[] }>;
}) {
  const { locale, section } = await params;
  setRequestLocale(locale);
  if (!section) return <SettingsPage active={null} />;
  const [id, ...rest] = section;
  if (rest.length > 0 || !id || !isSettingsSection(id)) notFound();
  return <SettingsPage active={id} />;
}
