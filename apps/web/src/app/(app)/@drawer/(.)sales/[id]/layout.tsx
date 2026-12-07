import { requireModule } from "@/lib/auth/session";
import { DocumentDrawer } from "@/features/documents/DocumentDrawer";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Intercepts /sales/[id] on in-app navigation only. [id] would also swallow /sales/new and
// /sales/counter, so anything that is not a document id is left to its own page.
export default async function DocumentDrawerLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (!UUID.test(id)) return null;
  // The Sales module gate lives in sales/layout.tsx, which this route sits outside of.
  await requireModule("/sales");
  return <DocumentDrawer>{children}</DocumentDrawer>;
}
