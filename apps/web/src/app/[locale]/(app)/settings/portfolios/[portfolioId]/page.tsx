import { redirect } from "next/navigation";

/** A depot's settings moved to its Accounts page. */
export default async function SettingsPortfolioRedirect({
  params,
}: {
  params: Promise<{ locale: string; portfolioId: string }>;
}) {
  const { locale, portfolioId } = await params;
  redirect(`/${locale}/accounts/depot/${encodeURIComponent(portfolioId)}?from=settings`);
}
