"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import { FormError } from "@/components/ui/form";
import { btn, btnBase } from "@/components/ui/button";
import { formatMUR } from "@/lib/money";
import type { DocListRow } from "@/lib/supabase/queries/documents";
import { deleteDraftsAction } from "./actions";
import { splitSelection } from "./bulk-delete";

const kindOf = (row: DocListRow) =>
  row.doc_type === "invoice" ? "Invoice" : row.doc_type === "credit_note" ? "Credit note" : "Quote";
const labelOf = (row: DocListRow) =>
  `${kindOf(row)} draft · ${row.customerName ?? "No customer"} · ${formatMUR(Math.round(Number(row.total_incl) * 100))}`;

/** "Delete drafts" for the list's selection pill. Draft-only by design: issued documents carry
 *  a fiscal number and can only be voided or credited, so they are left out of the delete. */
export function BulkDeleteDrafts({
  rows,
  selectedIds,
  clearSelection,
}: {
  rows: DocListRow[];
  selectedIds: string[];
  clearSelection: () => void;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refused, setRefused] = useState<{ id: string; error: string }[]>([]);

  const { drafts, kept } = splitSelection(rows, selectedIds);
  if (drafts.length === 0 && !open) return null;

  const n = drafts.length;
  const noun = `draft${n === 1 ? "" : "s"}`;

  async function confirmDelete() {
    setError(null);
    setRefused([]);
    setBusy(true);
    const res = await deleteDraftsAction(drafts.map((d) => d.id));
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    router.refresh();
    if (res.data.failed.length === 0) {
      clearSelection();
      setOpen(false);
    } else {
      // The selection pill hosts this dialog, so it stays until the operator has read the list.
      setRefused(res.data.failed);
      setError(`${res.data.deleted.length} deleted, ${res.data.failed.length} couldn’t be.`);
    }
  }

  function close() {
    setOpen(false);
    setError(null);
    if (refused.length > 0) clearSelection();
    setRefused([]);
  }

  const byId = new Map(rows.map((r) => [r.id, r]));

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-[rgba(214,59,80,0.35)] bg-card px-2.5 text-[12px] font-semibold text-rose transition-colors hover:bg-[rgba(214,59,80,0.06)]"
      >
        <Trash2 size={13} />
        Delete {n} {noun}
      </button>

      <Modal
        open={open}
        onClose={close}
        title={refused.length > 0 ? "Some drafts were kept" : `Delete ${n} ${noun}?`}
        subtitle="They haven’t been issued, so nothing in the ledger changes."
        footer={
          <div className="flex justify-end gap-2">
            <button onClick={close} className={btn("quiet", "lg")}>
              {refused.length > 0 ? "Close" : "Cancel"}
            </button>
            {refused.length === 0 && (
              <button onClick={confirmDelete} disabled={busy} className={btnBase("lg", "bg-rose px-5 font-bold text-white")}>
                {busy ? "Deleting…" : `Delete ${n} ${noun}`}
              </button>
            )}
          </div>
        }
      >
        <div className="flex flex-col gap-3">
          <FormError error={error} />
          {refused.length > 0 ? (
            <ul className="flex flex-col gap-2 text-[13px] text-body">
              {refused.map((f) => {
                const row = byId.get(f.id);
                return (
                  <li key={f.id}>
                    <div className="font-semibold text-ink">{row ? labelOf(row) : "Draft"}</div>
                    <div className="text-muted">{f.error}</div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <>
              <ul className="flex max-h-[220px] flex-col gap-1 overflow-y-auto text-[13px] text-body">
                {drafts.map((d) => (
                  <li key={d.id}>{labelOf(d)}</li>
                ))}
              </ul>
              {kept > 0 && (
                <p className="text-[13px] text-muted">
                  {kept} issued document{kept === 1 ? "" : "s"} in your selection will be left as {kept === 1 ? "it is" : "they are"} — only drafts can be deleted.
                </p>
              )}
              <p className="text-[13px] text-body">The drafts and their lines are removed for good. This can’t be undone.</p>
            </>
          )}
        </div>
      </Modal>
    </>
  );
}
