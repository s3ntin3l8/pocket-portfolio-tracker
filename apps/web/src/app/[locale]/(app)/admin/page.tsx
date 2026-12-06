import { AdminRoute } from "@/components/admin/admin-route";

/** `/admin`: one scrolling page from 760px; the phone overview menu below. */
export default function Page({ params }: { params: Promise<{ locale: string }> }) {
  return <AdminRoute params={params} />;
}
