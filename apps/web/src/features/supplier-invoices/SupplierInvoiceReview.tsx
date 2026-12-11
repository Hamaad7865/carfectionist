"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, ArrowLeft, Check, CheckCircle2, ChevronDown, FileSearch, Loader2, Plus, Trash2, TrendingUp } from "lucide-react";
import { toast } from "sonner";
import { Combobox, type ComboboxOption } from "@/components/easyui/combobox";
import { DrawCheckbox } from "@/components/easyui/draw-checkbox";
import { SettleModal } from "@/components/easyui/settle-modal";
import { MarginBar } from "@/components/easyui-style/margin-bar";
import { StatusPill } from "@/components/easyui-style/status-pill";
import { StepRail } from "@/components/easyui-style/step-rail";
import { TONE_SOFT } from "@/components/easyui-style/tone";
import { btn } from "@/components/ui/button";
import { DateField } from "@/components/ui/DateField";
import { Field, FormError, inputCls } from "@/components/ui/form";
import { formatMUR, formatMURRupees, parseMoneyInput } from "@/lib/money";
import {
  PRICE_SPIKE_PCT,
  duplicateMessage,
  formatCost,
  figuresAddUp,
  findDuplicateBills,
  marginAfter,
  parseDecimal,
  priceChange,
  summariseLines,
} from "@/lib/invoice-reader/review-math";
import { buildPriceRows, type PriceOverride } from "@/lib/pricing/suggest";
import { cn } from "@/lib/utils";
import type { SupplierInvoiceDetail, SupplierInvoiceLineRow } from "@/lib/supabase/queries/supplier-invoices";
import {
  confirmSupplierInvoiceAction,
  moveBillStockAction,
  createInvoiceSupplierAction,
  discardSupplierInvoiceAction,
  processSupplierInvoiceAction,
  saveSupplierInvoiceDraftAction,
  type SupplierInvoiceDraftInput,
} from "./actions";
import { PoMatchPanel } from "./PoMatchPanel";
import { PricingStep } from "./PricingStep";
import { StockStep } from "./StockStep";
import { ProofPanel } from "./ProofPanel";

interface EditableLine extends SupplierInvoiceLineRow {
  qtyText: string;
  unitCostText: string;
  lineTotalText: string;
}

function editableLines(lines: SupplierInvoiceLineRow[]): EditableLine[] {
  return lines.map((line) => ({
    ...line,
    qtyText: String(line.qty),
    unitCostText: line.unitCost.toFixed(4),
    lineTotalText: (line.lineTotalCents / 100).toFixed(2),
  }));
}

const inputMoney = (cents: number | null) => (cents == null ? "" : (cents / 100).toFixed(2));

function toCostUnits(value: string): number | null {
  const cleaned = value.replace(/[,\s]/g, "");
  if (!/^\d*\.?\d{0,4}$/.test(cleaned) || cleaned === "") return null;
  const number = Number(cleaned);
  return Number.isFinite(number) && number >= 0 ? Math.round(number * 10_000) : null;
}

const STATUS_PILL = {
  processing: { label: "Reading", tone: "info" },
  needs_review: { label: "Needs review", tone: "warn" },
  confirmed: { label: "Confirmed", tone: "good" },
  rejected: { label: "Not a supplier bill", tone: "bad" },
  failed: { label: "Could not read", tone: "bad" },
  discarded: { label: "Discarded", tone: "neutral" },
} as const;

const GRID = "@[620px]:grid-cols-[28px_minmax(0,1fr)_44px_150px_140px]";

export function SupplierInvoiceReview({
  invoice,
  canConfirm,
  isOwner,
  readerConfigured,
}: {
  invoice: SupplierInvoiceDetail;
  canConfirm: boolean;
  isOwner: boolean;
  readerConfigured: boolean;
}) {
  const router = useRouter();
  const isCredit = invoice.kind === "credit_note";
  const noun = isCredit ? "credit note" : "bill";
  const [supplierId, setSupplierId] = useState(invoice.supplierId ?? "");
  const [invoiceNumber, setInvoiceNumber] = useState(invoice.invoiceNumber ?? "");
  const [invoiceDate, setInvoiceDate] = useState(invoice.invoiceDate ?? "");
  const [pricesIncludeVat, setPricesIncludeVat] = useState(invoice.pricesIncludeVat);
  const [subtotal, setSubtotal] = useState(inputMoney(invoice.subtotalCents));
  const [vat, setVat] = useState(inputMoney(invoice.vatCents));
  const [total, setTotal] = useState(inputMoney(invoice.totalCents));
  const [lines, setLines] = useState<EditableLine[]>(() => editableLines(invoice.lines));
  const [purchaseOrderId, setPurchaseOrderId] = useState<string | null>(invoice.purchaseOrderId);
  const [priceOverrides, setPriceOverrides] = useState<Record<string, PriceOverride>>({});
  const [stockOn, setStockOn] = useState(false);
  // a shop with several companies says which one this bill is for (it decides who can claim the input VAT)
  // no silent default in a shop with several companies: the person chooses, so a bill for the other company is
  // never tagged to the wrong one by not looking (a one-company shop does not see this at all)
  const [companyId, setCompanyId] = useState<string>(invoice.legalEntityId ?? "");
  const companyActive = invoice.companies.length > 1 && invoice.companyColumnReady;
  const [stockLocation, setStockLocation] = useState("");
  const [openLine, setOpenLine] = useState<string | null>(null);
  const [figuresChecked, setFiguresChecked] = useState(false);
  const [busy, setBusy] = useState<null | "save" | "confirm" | "read" | "discard">(null);
  const [error, setError] = useState<string | null>(null);
  const [discardOpen, setDiscardOpen] = useState(false);
  const [supplierOpen, setSupplierOpen] = useState(false);
  const [supplierBusy, setSupplierBusy] = useState(false);
  const [newSupplier, setNewSupplier] = useState({
    name: invoice.rawExtraction?.supplier.name ?? "",
    brn: invoice.rawExtraction?.supplier.brn ?? "",
    vatNumber: invoice.rawExtraction?.supplier.vat_number ?? "",
    address: invoice.rawExtraction?.supplier.address ?? "",
  });

  const supplierOptions = invoice.suppliers.map<ComboboxOption>((supplier) => ({
    value: supplier.id,
    label: supplier.name,
    description: supplier.vatNumber ?? supplier.brn ?? undefined,
    keywords: [supplier.address, supplier.brn, supplier.vatNumber].filter(Boolean) as string[],
  }));
  const productOptions = useMemo<ComboboxOption[]>(
    () =>
      invoice.products.map((product) => ({
        value: product.id,
        label: product.name,
        description: `${product.sku ?? product.barcode ?? "No SKU"} · ${formatMURRupees(product.costPrice)}`,
        keywords: [product.sku, product.barcode].filter(Boolean) as string[],
      })),
    [invoice.products],
  );
  const productsById = useMemo(() => new Map(invoice.products.map((product) => [product.id, product])), [invoice.products]);
  const supplierName = invoice.suppliers.find((supplier) => supplier.id === supplierId)?.name ?? "this supplier";

  const editable = invoice.status === "needs_review";
  const target = invoice.targetMarginPct;
  const subtotalCents = parseMoneyInput(subtotal);
  const vatCents = parseMoneyInput(vat);
  const totalCents = parseMoneyInput(total);
  const figures = figuresAddUp({ subtotalCents, vatCents, totalCents });

  // Live: is this the same bill as one already recorded (or waiting in another scan)?
  const duplicates = findDuplicateBills(
    {
      id: invoice.id,
      kind: invoice.kind,
      status: "needs_review",
      supplierId: supplierId || null,
      invoiceNumber,
      invoiceDate: invoiceDate || null,
      totalCents,
    },
    invoice.peers,
  );
  const hardBlocks = invoice.warnings.filter((w) => ["unsupported_currency", "not_supplier_invoice"].includes(w.code));
  const otherWarnings = invoice.warnings.filter(
    (w) => !["duplicate_invoice", "duplicate_pending", "total_mismatch"].includes(w.code),
  );
  const blockedByDuplicate = duplicates.confirmed.length > 0;
  const blockedByFigures = !figures.addsUp && !figuresChecked;

  // Receiving stock sets those products' catalogue cost to the bill's cost (every purchase-order receipt does),
  // so their cost update is ticked for the person and cannot be unticked while stock is being received.
  const stockLines = [
    ...lines
      .reduce((acc, line) => {
        const product = line.productId ? productsById.get(line.productId) : undefined;
        if (!product?.isStocked) return acc;
        acc.set(product.id, { name: product.name, qty: (acc.get(product.id)?.qty ?? 0) + parseDecimal(line.qtyText) });
        return acc;
      }, new Map<string, { name: string; qty: number }>())
      .values(),
  ].filter((l) => l.qty > 0);
  // The stock box only counts while there is stock to move, and never for a bill matched to a purchase order
  // (that order is received from Purchase orders, so the goods are not counted twice).
  const stockBlockedByPo = !isCredit && purchaseOrderId != null;
  const stockActive = stockOn && stockLines.length > 0 && !stockBlockedByPo;
  const forcedByStock = (line: EditableLine) => stockActive && !isCredit && Boolean(line.productId && productsById.get(line.productId)?.isStocked);
  // One cost update per product (the confirm step refuses two): the first line that is ticked, or forced because
  // stock is received, carries it.
  const carrier = new Map<string, string>();
  for (const line of lines) if (line.productId && !carrier.has(line.productId) && (line.applyCost || forcedByStock(line))) carrier.set(line.productId, line.id);
  const applies = (line: EditableLine) => Boolean(line.productId && carrier.get(line.productId) === line.id);
  // The cost the catalogue will end with: the quantity-weighted average when stock is received (that is what a
  // receipt writes), else the carrying line's cost.
  const costFor = (productId: string): number => {
    const mine = lines.filter((l) => l.productId === productId);
    if (stockActive && productsById.get(productId)?.isStocked) {
      const qty = mine.reduce((s, l) => s + parseDecimal(l.qtyText), 0);
      const value = mine.reduce((s, l) => s + parseDecimal(l.qtyText) * parseDecimal(l.unitCostText), 0);
      if (qty > 0) return Math.round((value / qty) * 10_000) / 10_000;
    }
    const carrying = mine.find((l) => l.id === carrier.get(productId)) ?? mine[0];
    return parseDecimal(carrying?.unitCostText ?? "0");
  };
  const priceRows = isCredit
    ? []
    : buildPriceRows(
        [...carrier.keys()].flatMap((productId) => {
          const product = productsById.get(productId);
          return product && product.sellingPrice > 0
            ? [{ productId, name: product.name, newCost: costFor(productId), currentPriceExVat: product.sellingPrice, inclusiveVatPct: product.priceIncludesVat ? product.vatRate : null }]
            : [];
        }),
        target,
        priceOverrides,
      );

  const summary = useMemo(
    () =>
      summariseLines(
        lines.map((line) => {
          const product = line.productId ? productsById.get(line.productId) : undefined;
          return {
            productId: line.productId,
            previousCost: line.previousCost ?? product?.costPrice ?? null,
            newCost: Number(line.unitCostText) || 0,
            sellingExVat: product?.sellingPrice ?? null,
            applyCost: line.applyCost || (stockActive && Boolean(product?.isStocked)),
          };
        }),
        target,
      ),
    [lines, productsById, target, stockActive],
  );

  function setLine(id: string, patch: Partial<EditableLine>) {
    setLines((current) => current.map((line) => (line.id === id ? { ...line, ...patch } : line)));
  }

  function rematch(id: string, productId: string | null) {
    const product = productId ? productsById.get(productId) : undefined;
    setLine(id, {
      productId,
      previousCost: product?.costPrice ?? null,
      matchMethod: productId ? "manual" : "none",
      matchConfidence: productId ? 1 : null,
      applyCost: false,
    });
  }

  function increaseLines() {
    return lines.filter((line) => {
      const product = line.productId ? productsById.get(line.productId) : undefined;
      return priceChange(line.previousCost ?? product?.costPrice ?? null, Number(line.unitCostText) || 0).direction === "increase" && product;
    });
  }

  function draftInput(forConfirm: boolean): SupplierInvoiceDraftInput | null {
    if (!supplierId || !invoiceNumber.trim() || !invoiceDate || subtotalCents == null || vatCents == null || totalCents == null) {
      setError("Choose the supplier and fill in the bill number, date, subtotal, VAT and total.");
      return null;
    }
    const mapped = lines.map((line) => {
      const qty = parseDecimal(line.qtyText);
      const unitCostUnits = toCostUnits(line.unitCostText);
      const lineTotalCents = parseMoneyInput(line.lineTotalText);
      if (!Number.isFinite(qty) || qty <= 0 || unitCostUnits == null || lineTotalCents == null) return null;
      return {
        id: line.id,
        description: line.description,
        supplierSku: line.supplierSku,
        qtyMilli: Math.round(qty * 1000),
        unit: line.unit,
        unitCostUnits,
        lineTotalCents,
        productId: line.productId,
        // a draft keeps only what the person ticked: costs forced on by the stock box are not saved as ticks
        applyCost: forConfirm ? applies(line) : line.applyCost,
      };
    });
    if (mapped.some((line) => line == null)) {
      setError("Every line needs a quantity above zero, a cost and a line total.");
      return null;
    }
    if (forConfirm && companyActive && !companyId) {
      setError("Choose which company this bill is for.");
      return null;
    }
    if (stockActive && !stockLocation) {
      setError("Choose where the stock goes, or untick the stock box.");
      return null;
    }
    if (priceRows.some((r) => r.on && r.typedInvalid)) {
      setError("A new selling price is not a number. Fix it or untick that product.");
      return null;
    }
    return {
      invoiceId: invoice.id,
      supplierId,
      invoiceNumber: invoiceNumber.trim(),
      invoiceDate,
      currency: "MUR",
      // only sent when it matters: a bill with no order keeps saving even before the database update
      ...(purchaseOrderId || invoice.purchaseOrderId ? { purchaseOrderId } : {}),
      ...(companyActive && companyId ? { legalEntityId: companyId } : {}),
      pricesIncludeVat,
      subtotalCents,
      vatCents,
      totalCents,
      lines: mapped.filter((line): line is NonNullable<typeof line> => line != null),
      ...(forConfirm && priceRows.some((r) => r.on)
        ? { priceChanges: priceRows.filter((r) => r.on).map((r) => ({ productId: r.productId, newPriceCents: Math.round(r.chosenPriceExVat * 100), ...(r.chosenStoredGross ? { newStoredCents: Math.round(r.chosenStoredGross * 100) } : {}) })) }
        : {}),
      ...(forConfirm && stockActive && stockLocation ? { stock: { locationId: stockLocation } } : {}),
    };
  }

  async function save(confirm: boolean) {
    setError(null);
    const input = draftInput(confirm);
    if (!input) return;
    if (confirm && (blockedByDuplicate || hardBlocks.length)) {
      setError(blockedByDuplicate ? "This bill is already recorded, so it cannot be confirmed again." : "Fix the red warnings before confirming.");
      return;
    }
    setBusy(confirm ? "confirm" : "save");
    try {
      const result = confirm ? await confirmSupplierInvoiceAction(input) : await saveSupplierInvoiceDraftAction(input);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      toast.success(
        confirm
          ? isCredit
            ? "Credit note recorded. It now comes off what you owe."
            : "Bill recorded and the ticked costs updated."
          : "Saved. Pick it up from the list any time.",
      );
      if (confirm && result.data && "notes" in result.data) {
        for (const note of result.data.notes) (note.ok ? toast.success : toast.error)(note.message, { duration: note.ok ? 6000 : 12000 });
      }
      router.refresh();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Something went wrong. Nothing was changed.");
    } finally {
      setBusy(null);
    }
  }

  async function retryRead() {
    if (!readerConfigured) return;
    setBusy("read");
    setError(null);
    try {
      const result = await processSupplierInvoiceAction(invoice.id);
      if (!result.ok) setError(result.error);
      else router.refresh();
    } finally {
      setBusy(null);
    }
  }

  async function discard() {
    setBusy("discard");
    try {
      const result = await discardSupplierInvoiceAction(invoice.id);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setDiscardOpen(false);
      toast.success("Scan discarded. The original file stays in private storage.");
      router.push("/purchases/invoices");
    } finally {
      setBusy(null);
    }
  }

  async function createSupplier() {
    setSupplierBusy(true);
    setError(null);
    try {
      const result = await createInvoiceSupplierAction({
        invoiceId: invoice.id,
        name: newSupplier.name,
        brn: newSupplier.brn || null,
        vatNumber: newSupplier.vatNumber || null,
        address: newSupplier.address || null,
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setSupplierId(result.data.id);
      setSupplierOpen(false);
      toast.success("Supplier added.");
      router.refresh();
    } finally {
      setSupplierBusy(false);
    }
  }

  const pill = STATUS_PILL[invoice.status];
  const heading = `${isCredit ? "Credit note" : "Invoice"} ${invoiceNumber || invoice.invoiceNumber || ""}`.trim();
  const step = invoice.status === "confirmed" ? 3 : editable ? 1 : 0;

  const header = (
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <Link href="/purchases/invoices" className="inline-flex min-h-9 items-center gap-1.5 text-[13px] font-bold text-muted hover:text-ink">
          <ArrowLeft size={15} aria-hidden /> Supplier invoices
        </Link>
        <div className="mt-1.5 flex flex-wrap items-center gap-3.5">
          <h1 className="font-display text-[28px] font-extrabold tracking-[-0.02em] text-ink sm:text-[30px]">
            {invoiceNumber || invoice.invoiceNumber ? heading : "Supplier bill"}
          </h1>
          <StatusPill tone={pill.tone}>{pill.label}</StatusPill>
          {isCredit && <StatusPill tone="info" dot={false}>Credit note</StatusPill>}
        </div>
        <p className="mt-1.5 text-[14px] text-muted">
          {supplierId ? supplierName : "Supplier not chosen yet"} · read from {invoice.proofs.length} {invoice.proofs.length === 1 ? "page" : "pages"}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-4">
        <StepRail steps={["Scan", "Check", "Confirm"]} current={step} />
        {(editable || invoice.status === "failed" || invoice.status === "processing") && canConfirm && (
          <button type="button" onClick={() => setDiscardOpen(true)} className={btn("danger", "lg")}>
            <Trash2 size={14} aria-hidden /> Discard scan
          </button>
        )}
      </div>
    </header>
  );

  /* ── not editable: confirmed / failed / rejected / reading / discarded ── */
  if (!editable) {
    return (
      <div className="mx-auto flex w-full max-w-[1280px] flex-col gap-6">
        {header}
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(340px,430px)_minmax(0,1fr)]">
          <ProofPanel proofs={invoice.proofs} className="lg:sticky lg:top-4" />
          <div className="flex flex-col gap-4 rounded-3xl border border-line bg-card p-6">
            {invoice.status === "confirmed" && (
              <>
                <p className="text-[11px] font-extrabold uppercase tracking-[0.14em] text-good-ink">Recorded</p>
                <p className="num font-display text-[30px] font-extrabold text-ink">
                  {invoice.totalCents == null ? "-" : `${isCredit ? "-" : ""}${formatMUR(invoice.totalCents)}`}
                </p>
                <p className="text-[13.5px] leading-6 text-body">
                  {isCredit
                    ? "This credit note takes money off what you owe the supplier. "
                    : "A due expense was recorded and linked to this proof. "}
                  Only the costs you ticked were changed, each with its own history entry.
                </p>
                <dl className="grid grid-cols-2 gap-3 text-[13px]">
                  <div className="rounded-xl bg-sub p-3">
                    <dt className="text-muted">Confirmed on</dt>
                    <dd className="num mt-0.5 font-bold text-ink">{invoice.confirmedAt?.slice(0, 10) ?? "-"}</dd>
                  </div>
                  <div className="rounded-xl bg-sub p-3">
                    <dt className="text-muted">Lines</dt>
                    <dd className="num mt-0.5 font-bold text-ink">
                      {invoice.lines.length} · {invoice.lines.filter((l) => l.applyCost).length} cost updates
                    </dd>
                  </div>
                </dl>
                <Link href="/purchases?tab=expenses" className={btn("subtle", "lg", "w-fit")}>See it in expenses</Link>
                {invoice.stockMoved ? (
                  <p className="rounded-xl bg-good-soft px-3.5 py-3 text-[13px] text-good-ink">{invoice.stockMoved === "in" ? "This bill's stock was received into the shop." : "This credit note's stock was taken out."}</p>
                ) : (
                  <LateStock invoice={invoice} isCredit={isCredit} canMove={isCredit ? isOwner : canConfirm} />
                )}
              </>
            )}
            {invoice.status !== "confirmed" && (
              <>
                {invoice.error && (
                  <p role="alert" className="rounded-xl bg-bad-soft px-3.5 py-3 text-[13px] text-bad-ink">{invoice.error}</p>
                )}
                {invoice.warnings.map((warning) => (
                  <p key={`${warning.code}-${warning.message}`} className={cn("rounded-xl px-3.5 py-3 text-[13px]", TONE_SOFT[warning.severity === "error" ? "bad" : "warn"])}>
                    {warning.message}
                  </p>
                ))}
                {(invoice.status === "processing" || invoice.status === "failed") && (
                  <div className="flex flex-col gap-2">
                    {!readerConfigured && (
                      <p className="text-[13px] text-warn-ink">
                        The reading engine is not switched on. The owner needs to add <code className="font-mono text-[12px]">GEMINI_API_KEY</code>.
                      </p>
                    )}
                    <button type="button" onClick={retryRead} disabled={busy != null || !readerConfigured} className={btn("primary", "lg", "w-full !h-12")}>
                      {busy === "read" ? <Loader2 size={16} className="animate-spin motion-reduce:animate-none" aria-hidden /> : <FileSearch size={16} aria-hidden />}
                      {busy === "read" ? "Reading…" : "Read this bill"}
                    </button>
                    {error && error !== invoice.error && <FormError error={error} />}
                  </div>
                )}
                {invoice.status === "rejected" && (
                  <p className="text-[13px] text-muted">
                    Nothing was recorded. Scan the supplier invoice or credit note itself, or discard this scan from the list.
                  </p>
                )}
                {invoice.status === "discarded" && <p className="text-[13px] text-muted">This scan was discarded. The original file is kept as proof.</p>}
              </>
            )}
          </div>
        </div>
        <DiscardDialog open={discardOpen} busy={busy === "discard"} onClose={() => setDiscardOpen(false)} onDiscard={discard} />
      </div>
    );
  }

  /* ── review ── */
  const increases = increaseLines();
  const blockReason = blockedByDuplicate
    ? "Already recorded, so it cannot be confirmed again."
    : hardBlocks.length
      ? "Fix the red warning first."
      : figures.state === "incomplete"
        ? "Fill in the subtotal, VAT and total to continue."
        : blockedByFigures
          ? "The figures do not add up. Fix them, or tick the box that you checked the paper."
          : null;
  const confirmLabel = isCredit ? "Confirm credit note & costs" : "Confirm bill & costs";
  const money = formatMUR(totalCents ?? 0);

  return (
    <div className="mx-auto flex w-full max-w-[1280px] flex-col gap-6 pb-4">
      {header}

      <div className="flex flex-wrap items-start gap-6">
        <div className="min-w-0 flex-1 basis-[320px] xl:max-w-[340px] xl:sticky xl:top-4">
          <ProofPanel proofs={invoice.proofs} />
        </div>

        <div className="flex min-w-0 flex-[999_1_560px] flex-col gap-6">
          {/* 1 · the bill */}
          <section className="rounded-3xl border border-line bg-card p-5 sm:p-6" aria-labelledby="bill-heading">
            <p className="text-[11px] font-extrabold uppercase tracking-[0.14em] text-link">The {noun}</p>
            <h2 id="bill-heading" className="mt-1.5 font-display text-[21px] font-bold text-ink">Does this match the paper?</h2>

            {blockedByDuplicate && duplicates.confirmed[0] && (
              <div role="alert" className="mt-4 flex items-start gap-3 rounded-2xl bg-bad-soft px-4 py-3.5 text-bad-ink">
                <AlertTriangle size={18} aria-hidden className="mt-0.5 shrink-0" />
                <div className="text-[13.5px] leading-5">
                  <p className="font-extrabold">Already recorded. This cannot be confirmed twice.</p>
                  <p>{duplicateMessage(duplicates.confirmed[0], supplierName, invoiceNumber)} Discard this scan, or fix the number if it is a different {noun}.</p>
                </div>
              </div>
            )}
            {!blockedByDuplicate && duplicates.pending[0] && (
              <div role="status" className="mt-4 flex items-start gap-3 rounded-2xl bg-warn-soft px-4 py-3.5 text-warn-ink">
                <AlertTriangle size={18} aria-hidden className="mt-0.5 shrink-0" />
                <p className="text-[13.5px] leading-5">{duplicateMessage(duplicates.pending[0], supplierName, invoiceNumber)} Make sure you only confirm one of them.</p>
              </div>
            )}

            <div
              role="status"
              className={cn(
                "mt-4 flex flex-wrap items-center gap-x-3.5 gap-y-1 rounded-2xl px-4 py-3.5",
                figures.state === "ok" || figures.state === "rounded" ? TONE_SOFT.good : figures.state === "off" ? TONE_SOFT.bad : TONE_SOFT.warn,
              )}
            >
              {figures.addsUp ? <CheckCircle2 size={22} aria-hidden /> : <AlertTriangle size={22} aria-hidden />}
              <p className="text-[14px] font-extrabold">
                {figures.state === "ok" && "The figures add up"}
                {figures.state === "rounded" && "The figures add up (rounding only)"}
                {figures.state === "off" && "The figures do not add up"}
                {figures.state === "incomplete" && "Some figures are missing"}
              </p>
              {figures.state !== "incomplete" && (
                <p className="num text-[13px] font-medium text-body">
                  {formatMUR(subtotalCents ?? 0)} + {formatMUR(vatCents ?? 0)} VAT = {formatMUR(totalCents ?? 0)}
                  {figures.state === "rounded" && ` · off by ${formatMUR(Math.abs(figures.diffCents))}`}
                  {figures.state === "off" && ` · off by ${formatMUR(Math.abs(figures.diffCents))}`}
                </p>
              )}
            </div>
            {figures.state === "off" && (
              <label className="mt-3 flex min-h-11 cursor-pointer items-start gap-3 text-[13px] text-body">
                <input type="checkbox" className="mt-0.5 size-5 accent-[var(--color-link)]" checked={figuresChecked} onChange={(e) => setFiguresChecked(e.target.checked)} />
                <span>I checked the paper. The printed figures really are different, so record them as they are.</span>
              </label>
            )}

            {otherWarnings.length > 0 && (
              <ul className="mt-4 flex flex-col gap-2">
                {otherWarnings.map((warning) => (
                  <li key={`${warning.code}-${warning.message}`} className={cn("flex items-start gap-2 rounded-xl px-3.5 py-2.5 text-[13px] leading-5", TONE_SOFT[warning.severity === "error" ? "bad" : "warn"])}>
                    <AlertTriangle size={14} aria-hidden className="mt-1 shrink-0" />
                    {warning.message}
                  </li>
                ))}
              </ul>
            )}

            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <Field label="Supplier" hint={!supplierId ? "No confident match. Choose one or add a new supplier." : undefined}>
                  <div className="flex gap-2">
                    <Combobox
                      options={supplierOptions}
                      value={supplierId || null}
                      onValueChange={(value) => setSupplierId(value ?? "")}
                      placeholder="Choose supplier"
                      searchPlaceholder="Search name, VAT or BRN…"
                      className="w-full"
                      aria-label="Supplier"
                    />
                    {canConfirm && (
                      <button type="button" onClick={() => setSupplierOpen(true)} className={btn("subtle", "lg", "!h-11")}>
                        <Plus size={14} aria-hidden /> New
                      </button>
                    )}
                  </div>
                </Field>
              </div>
              <Field label={isCredit ? "Credit note number" : "Invoice number"}>
                <input className={cn(inputCls, "!h-11 num")} value={invoiceNumber} onChange={(e) => setInvoiceNumber(e.target.value)} />
              </Field>
              <Field label={isCredit ? "Credit note date" : "Invoice date"}>
                <DateField className={cn(inputCls, "!h-11")} value={invoiceDate} onChange={setInvoiceDate} required />
              </Field>
              <Field label="Subtotal (Rs), VAT-exclusive">
                <input className={cn(inputCls, "!h-11 num text-right")} inputMode="decimal" value={subtotal} onChange={(e) => setSubtotal(e.target.value)} />
              </Field>
              <Field label="VAT (Rs)">
                <input className={cn(inputCls, "!h-11 num text-right")} inputMode="decimal" value={vat} onChange={(e) => setVat(e.target.value)} />
              </Field>
              <Field label="Total (Rs)">
                <input className={cn(inputCls, "!h-11 num text-right font-semibold")} inputMode="decimal" value={total} onChange={(e) => setTotal(e.target.value)} />
              </Field>
              {companyActive && (
                <Field label="Billed to (company)" hint="Input VAT is reported for this company.">
                  <select className={cn(inputCls, "!h-11")} value={companyId} onChange={(e) => setCompanyId(e.target.value)}>
                    <option value="">Choose the company</option>
                    {invoice.companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </Field>
              )}
              <div>
                <span className="mb-1.5 block text-[11px] font-bold uppercase tracking-wide text-faint">Prices on this {noun} are</span>
                <div role="radiogroup" aria-label="Price basis" className="flex h-11 gap-1 rounded-xl bg-sub p-[3px]">
                  {(
                    [
                      [false, "VAT excluded"],
                      [true, "VAT included"],
                    ] as const
                  ).map(([value, label]) => (
                    <button
                      key={label}
                      type="button"
                      role="radio"
                      aria-checked={pricesIncludeVat === value}
                      onClick={() => setPricesIncludeVat(value)}
                      className={cn(
                        "flex-1 rounded-[9px] text-[13px] font-bold",
                        pricesIncludeVat === value ? "bg-card text-ink shadow-[0_1px_3px_rgba(15,23,32,0.12)]" : "text-muted hover:text-ink",
                      )}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </section>

          {!isCredit && supplierId && invoice.poColumnReady && (
            <PoMatchPanel
              supplierId={supplierId}
              purchaseOrderId={purchaseOrderId}
              onChange={setPurchaseOrderId}
              lines={lines.map((line) => ({ id: line.id, productId: line.productId, description: line.description, qty: parseDecimal(line.qtyText), unitCost: parseDecimal(line.unitCostText) }))}
              productNames={new Map(invoice.products.map((p) => [p.id, p.name]))}
            />
          )}

          {/* 2 · the catalogue */}
          <section className="@container overflow-hidden rounded-3xl border border-line bg-card" aria-labelledby="catalogue-heading">
            <div className="flex flex-wrap items-end justify-between gap-3.5 p-5 pb-4 sm:p-6 sm:pb-5">
              <div>
                <p className="text-[11px] font-extrabold uppercase tracking-[0.14em] text-link">The catalogue</p>
                <h2 id="catalogue-heading" className="mt-1.5 font-display text-[21px] font-bold text-ink">What would change if you confirm</h2>
                <p className="mt-1.5 max-w-[540px] text-[13.5px] leading-6 text-muted">
                  {isCredit ? (
                    "A credit note only changes a catalogue cost if you tick that line. Leave the ticks off to just take the money off what you owe."
                  ) : summary.increases === 0 ? (
                    "No cost on this bill is higher than the cost in your catalogue."
                  ) : (
                    <>
                      <b className="text-warn-ink">
                        {summary.increases} cost {summary.increases === 1 ? "increase" : "increases"}
                      </b>
                      {summary.averageIncreasePct != null && `, averaging +${summary.averageIncreasePct.toFixed(1)}%`}.
                      {summary.spikes > 0 && ` ${summary.spikes} jumped by more than ${PRICE_SPIKE_PCT}%: check ${summary.spikes === 1 ? "it" : "them"} against the paper.`}
                      {summary.belowTarget > 0 && ` ${summary.belowTarget} ${summary.belowTarget === 1 ? "line sits" : "lines sit"} under your ${target.toFixed(0)}% target margin.`}
                    </>
                  )}
                </p>
              </div>
              <div className="flex gap-2">
                {!isCredit && <button
                  type="button"
                  disabled={!canConfirm || increases.length === 0}
                  onClick={() => setLines((current) => current.map((line) => ({ ...line, applyCost: increases.some((i) => i.id === line.id) })))}
                  className={btn("ghost", "lg", "!h-11")}
                >
                  Tick all {increases.length} {increases.length === 1 ? "increase" : "increases"}
                </button>}
                <button type="button" onClick={() => setLines((current) => current.map((line) => ({ ...line, applyCost: false })))} className={btn("quiet", "lg", "!h-11")}>
                  Clear
                </button>
              </div>
            </div>

            <div className={cn("hidden gap-3 border-y border-line bg-sub px-5 py-2.5 text-[11px] font-extrabold uppercase tracking-[0.1em] text-th @[620px]:grid", GRID)}>
              <span />
              <span>Product</span>
              <span className="text-right">Qty</span>
              <span className="text-right">Unit cost</span>
              <span>Margin after</span>
            </div>

            <ul>
              {lines.map((line) => {
                const product = line.productId ? productsById.get(line.productId) : undefined;
                const newCost = Number(line.unitCostText) || 0;
                const previous = line.previousCost ?? product?.costPrice ?? null;
                const change = product ? priceChange(previous, newCost) : null;
                const margin = product ? marginAfter(product.sellingPrice, newCost, target) : null;
                const open = openLine === line.id;
                return (
                  <li key={line.id} className={cn("border-b border-line px-4 py-4 transition-colors @[620px]:px-5 @[620px]:py-[18px]", applies(line) && "bg-info-soft/60")}>
                    <div className={cn("grid items-start gap-x-3 gap-y-3", GRID)}>
                      <div className="pt-0.5">
                        {product ? (
                          <DrawCheckbox
                            checked={applies(line)}
                            disabled={!canConfirm || forcedByStock(line)}
                            onChange={(event) => setLine(line.id, { applyCost: event.target.checked })}
                            aria-label={`Apply the new cost for ${line.description}${forcedByStock(line) ? " (on because the stock is received)" : ""}`}
                            title={forcedByStock(line) ? "On because this stock is being received: a receipt sets the catalogue cost" : undefined}
                          />
                        ) : (
                          <span aria-hidden className="mx-1 mt-3 block h-0.5 w-3 rounded bg-line-2" />
                        )}
                      </div>
                      <div className="min-w-0">
                        {product ? (
                          <p className="text-[14px] font-extrabold text-ink">{product.name}</p>
                        ) : (
                          <p className="text-[14px] font-extrabold text-body">Not matched to a product</p>
                        )}
                        <p className="num mt-1 break-words text-[11.5px] text-muted">On the {noun}: {line.description}</p>
                        <button
                          type="button"
                          aria-expanded={open}
                          onClick={() => setOpenLine(open ? null : line.id)}
                          className="mt-1.5 inline-flex min-h-9 items-center gap-1 text-[12px] font-bold text-link hover:underline"
                        >
                          {product ? "Fix this line" : "Match to a product"}
                          <ChevronDown size={13} aria-hidden className={cn("transition-transform motion-reduce:transition-none", open && "rotate-180")} />
                        </button>
                      </div>
                      <p className="num text-[13px] text-body @[620px]:pt-0.5 @[620px]:text-right">
                        <span className="@[620px]:hidden">Qty </span>×{line.qtyText}
                      </p>
                      <div className="@[620px]:text-right">
                        <p className="num text-[14px] font-semibold text-ink">{formatCost(newCost)}</p>
                        {change && (
                          <div className="mt-1.5 flex flex-wrap items-center gap-2 @[620px]:justify-end">
                            {change.direction === "increase" && previous != null && (
                              <span className="num text-[11.5px] text-muted line-through">{formatCost(previous)}</span>
                            )}
                            <span
                              className={cn(
                                "num inline-flex items-center gap-1 rounded-[7px] px-2 py-0.5 text-[11.5px] font-bold",
                                change.isSpike ? TONE_SOFT.bad : change.direction === "increase" ? TONE_SOFT.warn : change.direction === "decrease" ? TONE_SOFT.good : TONE_SOFT.neutral,
                              )}
                            >
                              {change.direction === "increase" && <TrendingUp size={11} aria-hidden />}
                              {change.direction === "new" && "First cost"}
                              {change.direction === "unchanged" && "No change"}
                              {change.direction === "increase" && `+${change.pct?.toFixed(1)}%`}
                              {change.direction === "decrease" && `${change.pct?.toFixed(1)}%`}
                              {change.isSpike && <span> · price jump</span>}
                            </span>
                          </div>
                        )}
                      </div>
                      <div>
                        {margin ? (
                          <MarginBar marginPct={margin.marginPct} targetPct={target} />
                        ) : (
                          <span className="text-[12px] text-muted">{product ? "-" : "No catalogue product"}</span>
                        )}
                      </div>
                    </div>

                    {open && (
                      <div className="mt-4 grid gap-3 rounded-2xl bg-sub p-4 sm:grid-cols-2" data-easyui-scope>
                        <div className="sm:col-span-2">
                          <Field label="Catalogue product">
                            <Combobox
                              options={productOptions}
                              value={line.productId}
                              onValueChange={(value) => rematch(line.id, value)}
                              placeholder="No product (delivery, fees, or not stocked)"
                              searchPlaceholder="Search product or SKU…"
                              className="w-full"
                              aria-label={`Catalogue product for ${line.description}`}
                            />
                          </Field>
                        </div>
                        <div className="sm:col-span-2">
                          <Field label="Description on the bill">
                            <input className={cn(inputCls, "!h-11")} value={line.description} onChange={(e) => setLine(line.id, { description: e.target.value })} />
                          </Field>
                        </div>
                        <Field label="Quantity">
                          <input className={cn(inputCls, "!h-11 num text-right")} inputMode="decimal" value={line.qtyText} onChange={(e) => setLine(line.id, { qtyText: e.target.value })} />
                        </Field>
                        <Field label="Unit cost (Rs, VAT-exclusive)">
                          <input className={cn(inputCls, "!h-11 num text-right")} inputMode="decimal" value={line.unitCostText} onChange={(e) => setLine(line.id, { unitCostText: e.target.value })} />
                        </Field>
                        <Field label="Line total (Rs)">
                          <input className={cn(inputCls, "!h-11 num text-right")} inputMode="decimal" value={line.lineTotalText} onChange={(e) => setLine(line.id, { lineTotalText: e.target.value })} />
                        </Field>
                        <p className="self-end text-[12px] text-muted">
                          {line.matchMethod && line.matchMethod !== "none" ? `Matched by ${line.matchMethod}` : "Not matched"}
                          {line.matchConfidence != null ? ` · ${Math.round(line.matchConfidence * 100)}% sure` : ""}
                        </p>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
            <p className="flex items-center gap-2 px-6 py-3.5 text-[12px] text-muted">
              <span aria-hidden className="inline-block h-3 w-0.5 rounded bg-ink" />
              The tick marks your {target.toFixed(0)}% target margin.
            </p>
          </section>

          {!isCredit && <PricingStep rows={priceRows} target={target} overrides={priceOverrides} canEdit={canConfirm} onChange={(productId, patch) => setPriceOverrides((cur) => ({ ...cur, [productId]: { ...cur[productId], ...patch, atCost: priceRows.find((r) => r.productId === productId)?.newCost } }))} />}

          <StockStep
            isCredit={isCredit}
            lines={stockLines}
            locations={invoice.locations}
            enabled={stockActive}
            blockedByOrder={stockBlockedByPo}
            locationId={stockLocation}
            onEnabled={setStockOn}
            onLocation={setStockLocation}
            canMove={isCredit ? isOwner : canConfirm}
          />
        </div>
      </div>

      <FormError error={error} />

      {/* sticky confirm bar */}
      <div className="sticky bottom-0 z-20 -mx-4 mt-2 border-t border-line bg-card/95 shadow-[0_-10px_30px_-12px_rgba(15,23,32,0.18)] backdrop-blur sm:-mx-6">
        <div className="mx-auto flex max-w-[1280px] flex-wrap items-center justify-between gap-2 px-4 py-3 sm:gap-4 sm:px-6 sm:py-3.5">
          <div className="min-w-0">
            <p className="font-display text-[15px] font-bold text-ink sm:text-[17px]">
              {summary.selected === 0 ? "No catalogue costs will change" : `${summary.selected} of ${summary.lineCount} lines will update catalogue cost`}
            </p>
            {blockReason && (
              <p role="status" className="mt-0.5 text-[12.5px] font-semibold text-bad-ink">
                {blockReason}
              </p>
            )}
            <p className="mt-0.5 hidden text-[12.5px] text-muted sm:block">
              {isCredit
                ? `Takes ${money} off what you owe ${supplierName}.${stockActive ? " The returned stock is taken out." : " No stock is changed."}`
                : stockActive
                  ? `Records the supplier expense of ${money} and receives the stocked lines into stock.`
                  : `Records the supplier expense of ${money}. No stock is added.`}
              {!canConfirm && " Only an owner or manager can confirm."}
            </p>
          </div>
          <div className="flex w-full items-center gap-3 sm:w-auto">
            <button type="button" onClick={() => save(false)} disabled={busy != null} className={btn("ghost", "lg", "!h-12 !px-5 flex-1 sm:flex-none")}>
              {busy === "save" && <Loader2 size={15} className="animate-spin motion-reduce:animate-none" aria-hidden />}
              Save for later
            </button>
            {canConfirm && (
              <button
                type="button"
                onClick={() => save(true)}
                disabled={busy != null || blockedByDuplicate || hardBlocks.length > 0 || blockedByFigures}
                className={btn("primary", "lg", "!h-12 !px-6 !text-[14.5px] flex-1 sm:flex-none")}
              >
                {busy === "confirm" ? <Loader2 size={16} className="animate-spin motion-reduce:animate-none" aria-hidden /> : <Check size={16} strokeWidth={2.4} aria-hidden />}
                {busy === "confirm" ? "Confirming…" : confirmLabel}
              </button>
            )}
          </div>
        </div>
      </div>

      <DiscardDialog open={discardOpen} busy={busy === "discard"} onClose={() => setDiscardOpen(false)} onDiscard={discard} />

      <SettleModal
        open={supplierOpen}
        onClose={() => !supplierBusy && setSupplierOpen(false)}
        title="Add supplier"
        description="Filled in from the bill. Correct anything before it is used."
        className="easyui-surface"
        size="lg"
        footer={
          <>
            <button type="button" onClick={() => setSupplierOpen(false)} disabled={supplierBusy} className={btn("quiet", "lg")}>Cancel</button>
            <button type="button" onClick={createSupplier} disabled={supplierBusy || !newSupplier.name.trim()} className={btn("primary", "lg")}>
              {supplierBusy ? "Adding…" : "Add supplier"}
            </button>
          </>
        }
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Field label="Name">
              <input className={inputCls} value={newSupplier.name} onChange={(e) => setNewSupplier((v) => ({ ...v, name: e.target.value }))} />
            </Field>
          </div>
          <Field label="BRN">
            <input className={inputCls} value={newSupplier.brn} onChange={(e) => setNewSupplier((v) => ({ ...v, brn: e.target.value }))} />
          </Field>
          <Field label="VAT number">
            <input className={inputCls} value={newSupplier.vatNumber} onChange={(e) => setNewSupplier((v) => ({ ...v, vatNumber: e.target.value }))} />
          </Field>
          <div className="sm:col-span-2">
            <Field label="Address">
              <input className={inputCls} value={newSupplier.address} onChange={(e) => setNewSupplier((v) => ({ ...v, address: e.target.value }))} />
            </Field>
          </div>
        </div>
      </SettleModal>
    </div>
  );
}

function DiscardDialog({
  open,
  busy,
  onClose,
  onDiscard,
}: {
  open: boolean;
  busy: boolean;
  onClose: () => void;
  onDiscard: () => void;
}) {
  return (
    <SettleModal
      open={open}
      onClose={() => !busy && onClose()}
      title="Discard this scan?"
      description="The review closes. The original file stays in private storage."
      className="easyui-surface"
      footer={
        <>
          <button type="button" onClick={onClose} disabled={busy} className={btn("quiet", "lg")}>Keep reviewing</button>
          <button type="button" onClick={onDiscard} disabled={busy} className={btn("danger", "lg")}>
            {busy ? "Discarding…" : "Discard scan"}
          </button>
        </>
      }
    >
      <p className="rounded-xl bg-sub p-3 text-[13px] text-muted">No expense is recorded and no product cost changes.</p>
    </SettleModal>
  );
}

/** A confirmed bill whose stock has not been moved: receive it (or take it out) now, once. */
function LateStock({ invoice, isCredit, canMove }: { invoice: SupplierInvoiceDetail; isCredit: boolean; canMove: boolean }) {
  const router = useRouter();
  const [locationId, setLocationId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const stocked = invoice.lines.filter((l) => l.productId && invoice.products.find((p) => p.id === l.productId)?.isStocked);
  if (stocked.length === 0 || !canMove) return null;
  async function go() {
    setBusy(true);
    setError(null);
    try {
      const res = await moveBillStockAction({ invoiceId: invoice.id, locationId });
      if (!res.ok) return setError(res.error);
      toast.success(res.data.message);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Nothing was changed. Try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="rounded-2xl border border-line bg-sub p-4">
      <p className="text-[13.5px] font-bold text-ink">{isCredit ? "Take this stock back out?" : "Receive this stock?"}</p>
      <p className="mt-0.5 text-[12.5px] text-muted">{stocked.length} stocked {stocked.length === 1 ? "product" : "products"} on this {isCredit ? "credit note" : "bill"}. Only do this if the stock has not already been moved another way.</p>
      <div className="mt-3 flex flex-wrap items-end gap-3">
        <label className="block min-w-[200px]">
          <span className="mb-1.5 block text-[11px] font-bold uppercase tracking-wide text-faint">{isCredit ? "Take it out of" : "Put it in"}</span>
          <select className={cn(inputCls, "!h-11")} value={locationId} onChange={(e) => setLocationId(e.target.value)}>
            <option value="">Choose a location</option>
            {invoice.locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
        </label>
        <button type="button" disabled={busy || !locationId} onClick={go} className={btn("primary", "lg", "!h-11")}>{busy ? "Working…" : isCredit ? "Take it out" : "Receive it"}</button>
      </div>
      <FormError error={error} />
    </div>
  );
}
