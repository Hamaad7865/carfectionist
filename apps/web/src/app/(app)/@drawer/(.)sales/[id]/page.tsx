// The same page that opens full-screen on a refresh or a shared link; the layout frames it as a
// drawer. Shown on in-app navigation from a list, a search result or a linked-document chip.
import DocumentDetailPage from "@/app/(app)/sales/[id]/page";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// /sales/new and /sales/counter land here too; the layout reloads into those pages, so skip
// the document reads they would otherwise waste.
export default async function DocumentDrawerPage(props: Parameters<typeof DocumentDetailPage>[0]) {
  const { id } = await props.params;
  if (!UUID.test(id)) return null;
  return <DocumentDetailPage {...props} />;
}
