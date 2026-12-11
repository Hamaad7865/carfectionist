"use client";

import { useState } from "react";
import { ExternalLink, Minus, Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import type { SupplierInvoiceProof } from "@/lib/supabase/queries/supplier-invoices";

/** The original bill: page tabs, zoom, and a link to the stored file. PDFs show in a frame. */
export function ProofPanel({ proofs, className }: { proofs: SupplierInvoiceProof[]; className?: string }) {
  const [active, setActive] = useState(0);
  const [zoom, setZoom] = useState(1);
  const proof = proofs[active] ?? proofs[0];
  return (
    <section aria-label="The original bill" className={cn("overflow-hidden rounded-3xl border border-line bg-card", className)}>
      <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
        <h2 className="text-[11px] font-extrabold uppercase tracking-[0.12em] text-th">Proof · the original bill</h2>
        {proofs.length > 1 && (
          <div role="tablist" aria-label="Pages" className="inline-flex gap-0.5 rounded-[9px] bg-sub p-[3px]">
            {proofs.map((page, index) => (
              <button
                key={page.path}
                type="button"
                role="tab"
                aria-selected={index === active}
                onClick={() => setActive(index)}
                className={cn(
                  "min-h-9 min-w-11 rounded-[7px] px-3 text-[12px] font-bold",
                  index === active ? "bg-card text-ink shadow-[0_1px_2px_rgba(15,23,32,0.12)]" : "text-muted hover:text-ink",
                )}
              >
                Page {index + 1}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="bg-band p-3 sm:p-4">
        {!proof ? (
          <div className="grid min-h-[320px] place-items-center text-[13px] text-muted">The stored file could not be shown.</div>
        ) : proof.isPdf ? (
          <iframe src={proof.url} title="Supplier bill (PDF)" className="h-[640px] w-full rounded-lg border border-line bg-white" />
        ) : (
          <div className="max-h-[720px] overflow-auto rounded-lg bg-white">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={proof.url}
              alt={`Supplier bill, page ${active + 1}`}
              className="block h-auto origin-top-left transition-[width] duration-200 motion-reduce:transition-none"
              style={{ width: `${zoom * 100}%`, maxWidth: "none" }}
            />
          </div>
        )}
        {proof && (
          <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
            {!proof.isPdf && (
              <>
                <button
                  type="button"
                  aria-label="Zoom out"
                  disabled={zoom <= 1}
                  onClick={() => setZoom((z) => Math.max(1, Math.round((z - 0.5) * 10) / 10))}
                  className="grid size-11 place-items-center rounded-xl border border-line-2 bg-card text-body hover:border-link disabled:opacity-40"
                >
                  <Minus size={16} aria-hidden />
                </button>
                <button
                  type="button"
                  aria-label="Zoom in"
                  disabled={zoom >= 3}
                  onClick={() => setZoom((z) => Math.min(3, Math.round((z + 0.5) * 10) / 10))}
                  className="grid size-11 place-items-center rounded-xl border border-line-2 bg-card text-body hover:border-link disabled:opacity-40"
                >
                  <Plus size={16} aria-hidden />
                </button>
              </>
            )}
            <a
              href={proof.url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line-2 bg-card px-4 text-[12.5px] font-bold text-body hover:border-link"
            >
              Open original <ExternalLink size={13} aria-hidden />
            </a>
          </div>
        )}
      </div>
    </section>
  );
}
