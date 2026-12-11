import { AdminRoute } from "@/components/admin/admin-route";

/** The phone sub-page for this Admin section (from 760px it opens the one page at #market). */
export default function Page({ params }: { params: Promise<{ locale: string }> }) {
  return <AdminRoute params={params} section="market" />;
}
