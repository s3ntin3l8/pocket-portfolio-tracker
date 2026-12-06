import { redirect } from "next/navigation";

/** Legacy path (old links, PWA shortcuts): people and depots live on Accounts. */
export default async function PortfoliosPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  redirect(`/${locale}/accounts`);
}
