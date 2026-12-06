import { setRequestLocale } from "next-intl/server";
import { redirect } from "@/i18n/navigation";

/** The old /admin/providers page now lives in /admin/market (one Admin page, phone sub-pages). */
export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  redirect({ href: "/admin/market", locale });
}
