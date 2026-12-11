import { setRequestLocale } from "next-intl/server";
import { redirect } from "@/i18n/navigation";

/** The old Account section is Settings › Preferences (the login itself is in its Sign-in box). */
export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  redirect({ href: "/settings/preferences", locale });
}
