import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { SettingsKit } from "./settings-kit";

export const metadata = { robots: { index: false, follow: false } };

/**
 * Development-only kit of the shared Settings / Accounts / Admin pieces (save toast, page frame,
 * jump pills, phone menu, confirm and create dialogs), so the visual check can draw them before
 * any page uses them. Not linked from any navigation; a 404 in production builds.
 *
 * URL states: `?toast=saved|failed|done` draws the toast without a click (it does not close),
 * `?dlg=confirm|create` opens a dialog, `?fail=1` makes every save fail.
 */
export default async function SettingsKitPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (process.env.NODE_ENV === "production") notFound();
  const { locale } = await params;
  setRequestLocale(locale);
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  return <SettingsKit toast={one(sp.toast)} dialog={one(sp.dlg)} fail={one(sp.fail) === "1"} />;
}
