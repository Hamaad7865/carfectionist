import { AlertTriangle, CheckCircle2, Info } from "lucide-react";
import { ISSUE_TEXT, type LineMatch, type MatchSeverity } from "@/lib/purchasing/po-match";
import { cn } from "@/lib/utils";
import { TONE_SOFT, type Tone } from "./tone";

const TONE: Record<MatchSeverity, Tone> = { ok: "good", info: "info", warn: "warn", error: "bad" };
const qty = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(3).replace(/0+$/, "").replace(/\.$/, ""));
const cost = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 4 });

function Cell({ label, value, flag }: { label: string; value: string; flag?: boolean }) {
  return (
    <div className="min-w-[72px] text-right">
      <p className="text-[10.5px] font-bold uppercase tracking-[0.08em] text-muted">{label}</p>
      <p className={cn("num mt-0.5 text-[13px] font-bold", flag ? "text-bad-ink underline decoration-2 underline-offset-4" : "text-ink")}>{value}</p>
    </div>
  );
}

/**
 * One bill line against its order line: what was ordered, what came in, what is billed, with the
 * differences underlined and written out. The words say what is wrong; colour is only a hint.
 */
export function MatchDiffRow({ match, name }: { match: LineMatch; name: string }) {
  const tone = TONE[match.severity];
  const Icon = match.severity === "ok" ? CheckCircle2 : match.severity === "info" ? Info : AlertTriangle;
  const qtyOff = match.orderedQty != null && Math.abs(match.billedQty - match.orderedQty) > 0.0005;
  const receivedOff = match.receivedQty != null && match.billedQty - match.receivedQty > 0.0005;
  const priceOff = match.pricePct != null && match.issues.some((i) => i === "price_up" || i === "price_down");
  return (
    <li className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2 border-b border-line px-4 py-3.5 last:border-b-0 sm:px-5">
      <div className="min-w-0 flex-1 basis-[220px]">
        <p className="flex items-center gap-2 text-[13.5px] font-extrabold text-ink">
          <span className={cn("grid size-6 shrink-0 place-items-center rounded-full", TONE_SOFT[tone])} aria-hidden>
            <Icon size={13} />
          </span>
          <span className="truncate">{name}</span>
          <span className="sr-only">{match.severity === "ok" ? "agrees with the order" : "differs from the order"}</span>
        </p>
        {match.issues.length > 0 && (
          <ul className="mt-1 space-y-0.5 pl-8 text-[12.5px] text-body">
            {match.issues.map((issue) => (
              <li key={issue}>{ISSUE_TEXT[issue]}{issue === "price_up" || issue === "price_down" ? ` (${match.pricePct != null ? `${match.pricePct > 0 ? "+" : ""}${match.pricePct.toFixed(1)}%` : ""})` : ""}</li>
            ))}
          </ul>
        )}
      </div>
      <div className="flex gap-4 pl-8 sm:pl-0">
        <Cell label="Ordered" value={match.orderedQty == null ? "-" : `${qty(match.orderedQty)} × ${cost(match.orderedCost ?? 0)}`} />
        <Cell label="Received" value={match.receivedQty == null ? "-" : qty(match.receivedQty)} flag={receivedOff} />
        <Cell label="Billed" value={`${qty(match.billedQty)} × ${cost(match.billedCost)}`} flag={qtyOff || priceOff} />
      </div>
    </li>
  );
}
