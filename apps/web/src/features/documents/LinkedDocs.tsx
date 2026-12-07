import Link from "next/link";
import { Link2 } from "lucide-react";
import { StatusPill } from "@/components/ui/StatusPill";
import { relationLabel, type LinkedDoc } from "@/lib/documents/links";
import { entityColours } from "@/lib/tyrecentre/entity-colours";

const TYPE_COLOUR: Record<string, string> = { quote: "#6f5cd9", invoice: "#1e6fe0", credit_note: "#c42f45" };
const TYPE_LABEL: Record<string, string> = { quote: "Quote", invoice: "Invoice", credit_note: "Credit note" };

/** The other documents of the same sale, as small chips under a row of the documents list — a
 *  two-company shop's quote pair, the invoices made from it, any credit note. Each chip opens
 *  its document; the dot is the issuing company's colour, as on the bills panel. */
export function LinkedDocChips({ selfType, links }: { selfType: string; links?: LinkedDoc[] }) {
  if (!links?.length) return null;
  return (
    <span className="mt-1 flex min-w-0 flex-wrap items-center gap-1">
      <Link2 size={11} className="shrink-0 text-faint" aria-label="Linked documents" />
      {links.map((l) => (
        <Link
          key={l.id}
          href={`/sales/${l.id}`}
          title={`${relationLabel(selfType, l.docType)}${l.companyName ? ` · ${l.companyName}` : ""}`}
          className="num inline-flex items-center gap-1 rounded-[6px] border border-line bg-sub px-1.5 py-px text-[10.5px] font-bold hover:underline"
          style={{ color: TYPE_COLOUR[l.docType] }}
        >
          <span className="size-1.5 shrink-0 rounded-full" style={{ background: entityColours(l.companyIndex).accent }} />
          {l.number ?? "Draft"}
        </Link>
      ))}
    </span>
  );
}

/** Everything in this sale on the page of one of its documents: quotes, then invoices, then credit
 *  notes, each opening its document. Shown for a two-company shop only (the sale is [] otherwise). */
export function LinkedDocsCard({ currentId, sale }: { currentId: string; sale: LinkedDoc[] }) {
  if (sale.length < 2) return null;
  return (
    <div className="rounded-[15px] border border-line bg-card p-4 text-[13px]">
      <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.1em] text-faint">
        <Link2 size={12} /> Linked documents · {sale.length}
      </div>
      <ul className="mt-2 flex flex-col gap-2">
        {sale.map((d) => {
          const here = d.id === currentId;
          return (
            <li key={d.id} className="flex items-center gap-2.5">
              <span className="size-3 shrink-0 rounded-[3px]" style={{ background: entityColours(d.companyIndex).accent }} />
              <span className="min-w-0 flex-1 truncate">
                {here ? (
                  <span className="num font-bold text-ink">{d.number ?? "Draft"}</span>
                ) : (
                  <Link href={`/sales/${d.id}`} className="num font-bold hover:underline" style={{ color: TYPE_COLOUR[d.docType] }}>
                    {d.number ?? "Draft"}
                  </Link>
                )}
                <span className="ml-1.5 text-[12px] text-faint">
                  {TYPE_LABEL[d.docType] ?? d.docType}
                  {d.companyName ? ` · ${d.companyName}` : ""}
                  {here ? " · this one" : ""}
                </span>
              </span>
              <StatusPill status={d.status} />
            </li>
          );
        })}
      </ul>
    </div>
  );
}
