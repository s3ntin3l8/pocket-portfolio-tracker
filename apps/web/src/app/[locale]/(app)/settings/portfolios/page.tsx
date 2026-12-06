import { redirect } from "next/navigation";

/** People and depots moved to Accounts; old links (and the Settings rail) land there. */
export default async function SettingsPortfoliosRedirect({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  redirect(`/${locale}/accounts?from=settings`);
}
