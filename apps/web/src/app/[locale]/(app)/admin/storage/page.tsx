import { AdminRoute } from "@/components/admin/admin-route";

/** The phone sub-page for this Admin section (from 760px it opens the one page at #storage). */
export default function Page({ params }: { params: Promise<{ locale: string }> }) {
  return <AdminRoute params={params} section="storage" />;
}
