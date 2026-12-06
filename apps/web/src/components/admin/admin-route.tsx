import { setRequestLocale } from "next-intl/server";
import { AdminGateFailure } from "@/components/admin-gate-failure";
import { requireAdmin } from "@/lib/server-api";
import { loadAdminPage, type AdminSection } from "@/lib/server-api/admin";
import { AdminView } from "./admin-view";

/**
 * One admin route (the overview, or a phone sub-page): the gate, then the page's data. A failed
 * `me` lookup renders `<AdminGateFailure>` (never "Page not found"); only a successful non-admin
 * answer is a 404 (`requireAdmin`).
 */
export async function AdminRoute({
  params,
  section,
}: {
  params: Promise<{ locale: string }>;
  section?: AdminSection;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const gate = await requireAdmin();
  if (gate.status !== "ok") return <AdminGateFailure gate={gate} />;
  const data = await loadAdminPage(section);
  return (
    <AdminView
      data={data}
      section={section}
      meId={gate.me.id}
      meIsAdmin={gate.me.isAdmin}
      // Local passwords only sign in where the deployment configures local auth.
      localAuth={Boolean(process.env.AUTH_LOCAL_SECRET)}
    />
  );
}
