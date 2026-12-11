import { setRequestLocale } from "next-intl/server";
import { redirect } from "@/i18n/navigation";

/** The old /admin/imports page now lives in /admin/ai (one Admin page, phone sub-pages). */
export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  redirect({ href: "/admin/ai", locale });
}
