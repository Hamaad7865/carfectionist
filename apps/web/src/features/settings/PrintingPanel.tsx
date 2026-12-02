"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Printer, Copy, Check, Power } from "lucide-react";
import { Field, inputCls, FormError } from "@/components/ui/form";
import { btn } from "@/components/ui/button";
import { createStationAction, revokeStationAction } from "./print-actions";

export type StationRow = {
  id: string;
  name: string;
  printerName: string | null;
  lastSeenAt: string | null;
  createdAt: string;
  online: boolean;
};

function seen(iso: string | null): string {
  if (!iso) return "Never connected yet";
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  if (mins < 2) return "Connected now";
  if (mins < 60) return `Last seen ${mins} min ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 48) return `Last seen ${hrs} h ago`;
  return `Last seen ${new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}`;
}

export function PrintingPanel({ stations, canManage }: { stations: StationRow[]; canManage: boolean }) {
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("Front desk laptop");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [key, setKey] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  async function add() {
    setBusy(true);
    setError(null);
    try {
      const r = await createStationAction({ name });
      if (r.ok) {
        setKey(r.key);
        setAdding(false);
        router.refresh();
      } else setError(r.error);
    } finally {
      setBusy(false);
    }
  }

  async function revoke(id: string) {
    if (!window.confirm("Switch this laptop off? It stops printing straight away. To use it again you add it again.")) return;
    setBusy(true);
    setError(null);
    try {
      const r = await revokeStationAction({ id });
      if (r.ok) router.refresh();
      else setError(r.error);
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    if (!key) return;
    await navigator.clipboard.writeText(key);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <>
      <FormError error={error} />

      {key && (
        <div className="mb-4 rounded-[13px] border border-brand bg-card p-4">
          <div className="text-[13px] font-bold text-ink-strong">Laptop added — copy its key now</div>
          <p className="mt-1 text-[12.5px] text-muted">
            Paste this into the setup on the laptop when it asks. It is shown only this once; if it is lost, switch this
            laptop off and add it again.
          </p>
          <div className="mt-3 flex items-center gap-2">
            <code className="min-w-0 flex-1 break-all rounded-[8px] bg-sub px-3 py-2 font-mono text-[12px] text-ink-strong">{key}</code>
            <button type="button" className={btn("ghost", "sm")} onClick={copy}>
              {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? "Copied" : "Copy"}
            </button>
          </div>
          <button type="button" className={`${btn("quiet", "sm")} mt-2`} onClick={() => setKey(null)}>
            Done
          </button>
        </div>
      )}

      <div className="flex flex-col gap-2.5">
        {stations.length === 0 && !adding && (
          <div className="rounded-[13px] border border-dashed border-line-2 p-5 text-center text-[13px] text-muted">
            No laptop is set up to print yet.
          </div>
        )}
        {stations.map((s) => (
          <div key={s.id} className="flex items-center gap-3 rounded-[13px] border border-line bg-card p-4">
            <Printer size={18} className="shrink-0 text-muted" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="truncate text-[14px] font-bold text-ink-strong">{s.name}</span>
                <span
                  className={`shrink-0 rounded-[5px] px-1.5 py-0.5 text-[9px] font-bold tracking-wide ${s.online ? "bg-[rgba(13,167,124,0.14)] text-mint" : "bg-shade/[0.08] text-faint"}`}
                >
                  {s.online ? "ONLINE" : "OFFLINE"}
                </span>
              </div>
              <div className="mt-0.5 truncate text-[12px] text-muted">
                {seen(s.lastSeenAt)}
                {s.printerName ? ` · prints to ${s.printerName}` : ""}
              </div>
            </div>
            {canManage && (
              <button type="button" className={btn("ghost", "sm")} disabled={busy} onClick={() => revoke(s.id)}>
                <Power size={14} /> Switch off
              </button>
            )}
          </div>
        ))}
      </div>

      {canManage && !adding && (
        <button type="button" className={`${btn("ghost", "md")} mt-4`} onClick={() => { setError(null); setAdding(true); }}>
          <Plus size={15} /> Add a laptop
        </button>
      )}

      {adding && (
        <div className="mt-4 rounded-[13px] border border-line bg-card p-4">
          <Field label="Laptop name" hint="So you can tell laptops apart, e.g. where it sits.">
            <input className={inputCls} value={name} maxLength={60} onChange={(e) => setName(e.target.value)} autoFocus />
          </Field>
          <div className="mt-3 flex gap-2">
            <button type="button" className={btn("primary", "md")} disabled={busy || !name.trim()} onClick={add}>
              {busy ? "Adding…" : "Add and show its key"}
            </button>
            <button type="button" className={btn("ghost", "md")} disabled={busy} onClick={() => setAdding(false)}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </>
  );
}
