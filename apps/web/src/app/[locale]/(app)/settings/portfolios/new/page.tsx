import { redirect } from "next/navigation";

/** Creating a depot is the Add depot dialog on Accounts. */
export default async function NewPortfolioRedirect({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  redirect(`/${locale}/accounts?sheet=add-depot&from=settings`);
}
