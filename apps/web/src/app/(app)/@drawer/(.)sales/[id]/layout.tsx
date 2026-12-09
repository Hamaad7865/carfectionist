import { requireModule } from "@/lib/auth/session";
import { DocumentDrawer } from "@/features/documents/DocumentDrawer";
import { LoadFullPage } from "@/features/documents/LoadFullPage";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Intercepts /sales/[id] on in-app navigation only. [id] also swallows /sales/new and
// /sales/counter, and an intercepted click leaves the page underneath unchanged — returning null
// here made "New document" do nothing until a refresh. Reload into the real page instead.
export default async function DocumentDrawerLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (!UUID.test(id)) return <LoadFullPage path={`/sales/${encodeURIComponent(id)}`} />;
  // The Sales module gate lives in sales/layout.tsx, which this route sits outside of.
  await requireModule("/sales");
  return <DocumentDrawer>{children}</DocumentDrawer>;
}
