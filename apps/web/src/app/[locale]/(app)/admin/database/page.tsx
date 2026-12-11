import { setRequestLocale } from "next-intl/server";
import { redirect } from "@/i18n/navigation";

/** The old /admin/database page now lives in /admin/storage (one Admin page, phone sub-pages). */
export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  redirect({ href: "/admin/storage", locale });
}
