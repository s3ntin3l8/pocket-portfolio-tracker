import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { ReportsKit } from "./reports-kit";

export const metadata = { robots: { index: false, follow: false } };

/**
 * Development-only kit of the shared report pieces (frame, pill row, skeleton slots, details
 * overlay, neutral steps), so the visual check and e2e can draw them before the report pages
 * adopt them. Not linked from any navigation; a 404 in production builds.
 *
 * URL state: `?row=<id>` opens that ledger row's details overlay (a deep link).
 */
export default async function ReportsKitPage({ params }: { params: Promise<{ locale: string }> }) {
  if (process.env.NODE_ENV === "production") notFound();
  const { locale } = await params;
  setRequestLocale(locale);
  return <ReportsKit />;
}
