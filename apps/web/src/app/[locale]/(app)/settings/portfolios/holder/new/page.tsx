import { redirect } from "next/navigation";

/** Adding a person is the Add person dialog on Accounts. */
export default async function NewHolderRedirect({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  redirect(`/${locale}/accounts?sheet=add-person&from=settings`);
}
