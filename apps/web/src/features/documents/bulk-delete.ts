import type { DocListRow } from "@/lib/supabase/queries/documents";

/** Of the rows ticked in the list, the drafts (the only ones that can be deleted) and how many
 *  issued documents are riding along that will be left alone. */
export function splitSelection(rows: DocListRow[], selectedIds: string[]) {
  const wanted = new Set(selectedIds);
  const picked = rows.filter((r) => wanted.has(r.id));
  const drafts = picked.filter((r) => r.status === "draft");
  return { drafts, kept: picked.length - drafts.length };
}
