"use client";

import { useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Segmented } from "@/components/tyrecentre/primitives";
import { TC_MICRO } from "@/components/tyrecentre/tc";
import { parseMoneyInput } from "@/lib/money";
import { adhocVatPreview, typedLineIncludesVat } from "@/features/counter/settle";
import type { SaleCompany } from "@/lib/supabase/queries/tyrecentre-sale";

const FIELD = "mt-1.5 h-11 w-full rounded-[12px] bg-tc-sub px-3.5 text-[14px] text-tc-ink outline-none placeholder:text-tc-faint focus:ring-2 focus:ring-tc-primary";

/** Type a one-off line — description, price and, on a shop with several companies, which of
 *  them bills it ("Billed by"). It saves with product_id = null, as on the tablet. */
export function AdhocDialog({
  open,
  onOpenChange,
  pricesInclVat,
  vatDefault,
  companies,
  mainCompanyId,
  onAdd,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  pricesInclVat: boolean;
  vatDefault: number;
  /** Offered only when there is more than one — a one-company shop has nothing to choose. */
  companies: SaleCompany[];
  mainCompanyId: string;
  onAdd: (line: { name: string; priceCents: number; companyId: string | null; priceIncludesVat: boolean }) => void;
}) {
  const several = companies.length > 1;
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [company, setCompany] = useState<string | null>(null);
  // Which side of VAT the typed price is on — starts on the shop's convention, and only means
  // something for a company that charges VAT (a no-VAT company never shows the choice).
  const [inclVat, setInclVat] = useState(pricesInclVat);
  const billedBy = company ?? mainCompanyId;
  const cents = parseMoneyInput(price) ?? 0;
  const ok = name.trim().length > 0 && cents > 0;
  const vatApplies = companies.find((c) => c.id === billedBy)?.vatRegistered ?? true;
  const priceIncl = typedLineIncludesVat(inclVat, vatApplies, pricesInclVat);

  const close = () => {
    onOpenChange(false);
    setName("");
    setPrice("");
    setCompany(null);
    setInclVat(pricesInclVat);
  };
  const submit = () => {
    if (!ok) return;
    onAdd({ name: name.trim(), priceCents: cents, companyId: several ? billedBy : null, priceIncludesVat: priceIncl });
    close();
  };

  return (
    <Dialog open={open} onOpenChange={(o) => (o ? onOpenChange(true) : close())}>
      <DialogContent className="rounded-[22px] sm:max-w-[440px]">
        <DialogHeader>
          <DialogTitle className="text-[16px]">Ad-hoc line</DialogTitle>
          <DialogDescription>A one-off service or product, priced by hand.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-3.5">
          <label className="block">
            <span className={TC_MICRO}>Description</span>
            <input
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && submit()}
              maxLength={200}
              placeholder="e.g. Wheel alignment"
              className={FIELD}
            />
          </label>
          <label className="block">
            <span className={TC_MICRO}>Unit price (Rs, {priceIncl ? "incl." : "excl."} VAT)</span>
            <input
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && submit()}
              inputMode="decimal"
              placeholder="0.00"
              className={`${FIELD} font-mono font-semibold`}
            />
          </label>
          {vatApplies && (
            <div>
              <Segmented
                label="Price includes VAT"
                tone="sub"
                value={inclVat ? "incl" : "excl"}
                onChange={(v) => setInclVat(v === "incl")}
                options={[
                  { value: "excl", label: "Excludes VAT" },
                  { value: "incl", label: "Includes VAT" },
                ]}
              />
              {cents > 0 && <p className="mt-1.5 font-mono text-[11.5px] text-tc-faint">{adhocVatPreview(cents, inclVat, vatDefault)}</p>}
            </div>
          )}
          {several && (
            <div>
              <span className={TC_MICRO}>Billed by</span>
              <Segmented
                label="Billed by"
                tone="sub"
                value={billedBy}
                onChange={setCompany}
                className="mt-1.5"
                options={companies.map((c) => ({ value: c.id, label: <span className="truncate">{c.name}{c.vatRegistered ? "" : " · no VAT"}</span> }))}
              />
            </div>
          )}
        </div>
        <div className="mt-1 flex gap-2">
          <button type="button" onClick={close} className="h-11 flex-1 rounded-full bg-tc-sub text-[14px] font-semibold text-tc-ink">
            Cancel
          </button>
          <button
            type="button"
            onClick={submit}
            disabled={!ok}
            className="h-11 flex-[1.4] rounded-full bg-tc-primary text-[14px] font-semibold text-tc-on-primary disabled:opacity-50"
          >
            Add line
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
