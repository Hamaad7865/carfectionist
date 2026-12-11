import { requireRole } from "@/lib/auth/session";
import { getWaitingPriceTags } from "@/lib/supabase/queries/price-tags";
import { formatMUR } from "@/lib/money";
import { StatementToolbar } from "../statement/[customerId]/StatementToolbar";

// A sheet of shelf tags, three across on A4. Prints from the browser (Print / Save as PDF). The tags stay on the
// waiting list until someone marks them printed, so a misprint can simply be printed again.
export default async function PrintPriceTagsPage({ searchParams }: { searchParams: Promise<{ ids?: string; all?: string }> }) {
  await requireRole("owner", "manager", "cashier");
  const sp = await searchParams;
  const wanted = new Set((sp.ids ?? "").split(",").filter((id) => /^[0-9a-f-]{36}$/i.test(id)));
  // nothing selected prints nothing: only ?all=1 or an explicit list prints tags
  const tags = (await getWaitingPriceTags()).filter((t) => sp.all === "1" || wanted.has(t.id));
  return (
    <div className="print-screen paper" style={{ background: "#e9edf0", minHeight: "100vh", padding: 16 }}>
      <style>{`@media print { .print-screen { background:#fff !important; padding:0 !important; } .print-toolbar { display:none !important; } @page { size: A4; margin: 8mm; } } .tag { break-inside: avoid; }`}</style>
      <StatementToolbar />
      <div style={{ background: "#fff", maxWidth: "210mm", margin: "0 auto", padding: "6mm", display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "4mm", fontFamily: "system-ui, sans-serif", color: "#172130" }}>
        {tags.map((t) => (
          <div key={t.id} className="tag" style={{ border: "1.5px solid #172130", borderRadius: 6, padding: "4mm", minHeight: "34mm", display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
            <div style={{ fontSize: 12, fontWeight: 700, lineHeight: 1.25 }}>{t.name}</div>
            <div style={{ fontSize: 26, fontWeight: 800, letterSpacing: "-0.02em", fontVariantNumeric: "tabular-nums" }}>{formatMUR(Math.round(t.newPrice * 100))}</div>
            <div style={{ fontSize: 9, color: "#68737f" }}>{[t.sku, t.barcode].filter(Boolean).join(" · ")}</div>
          </div>
        ))}
        {tags.length === 0 && <p style={{ gridColumn: "1 / -1", textAlign: "center", padding: 40 }}>No tags to print.</p>}
      </div>
    </div>
  );
}
