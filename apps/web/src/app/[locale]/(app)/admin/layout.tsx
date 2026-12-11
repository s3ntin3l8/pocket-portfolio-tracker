import { setRequestLocale } from "next-intl/server";
import { AdminGateFailure } from "@/components/admin-gate-failure";
import { requireAdmin } from "@/lib/server-api";

/**
 * Every `/admin/*` route: the admin gate. A failed `me` lookup renders `<AdminGateFailure>`
 * (DataState + retry), never a 404; only a successful non-admin answer is `notFound()`. Each
 * page checks again (`AdminRoute`). The page itself (one scrolling page from 760px, a menu and
 * sub-pages on phones) is `components/admin/admin-view.tsx`.
 */
export default async function AdminLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const gate = await requireAdmin();
  if (gate.status !== "ok") return <AdminGateFailure gate={gate} />;
  return <>{children}</>;
}
