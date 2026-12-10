"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  ExternalLink,
  FileSearch,
  Plus,
  ShieldCheck,
  Trash2,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { toast } from "sonner";
import { Stepper } from "@/components/easyui/stepper";
import { DensityLens } from "@/components/easyui/density-lens";
import { Combobox, type ComboboxOption } from "@/components/easyui/combobox";
import { DrawCheckbox } from "@/components/easyui/draw-checkbox";
import { SelectionBasket } from "@/components/easyui/selection-basket";
import { PeekCard } from "@/components/easyui/peek-card";
import { SettleModal } from "@/components/easyui/settle-modal";
import { Loader } from "@/components/easyui/loader";
import { MorphingButton, type ButtonStatusState } from "@/components/ui/morphing-button";
import { Badge } from "@/components/ui/badge";
import { btn } from "@/components/ui/button";
import { DateField } from "@/components/ui/DateField";
import { Field, FormError, inputCls } from "@/components/ui/form";
import { formatMUR, formatMURRupees, parseMoneyInput } from "@/lib/money";
import { costAndMargin } from "@/lib/invoice-reader/checks";
import type {
  SupplierInvoiceDetail,
  SupplierInvoiceLineRow,
  ProductMatchOption,
} from "@/lib/supabase/queries/supplier-invoices";
import {
  confirmSupplierInvoiceAction,
  createInvoiceSupplierAction,
  discardSupplierInvoiceAction,
  processSupplierInvoiceAction,
  saveSupplierInvoiceDraftAction,
  type SupplierInvoiceDraftInput,
} from "./actions";

const STEPS = [
  { title: "Upload", description: "Proof stored" },
  { title: "Read", description: "Fields extracted" },
  { title: "Match", description: "Products proposed" },
  { title: "Review", description: "Figures checked" },
  { title: "Confirm", description: "Bill and costs" },
];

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

function inputMoney(cents: number | null): string {
  return cents == null ? "" : (cents / 100).toFixed(2);
}

function toCostUnits(value: string): number | null {
  const cleaned = value.replace(/[,\s]/g, "");
  if (!/^\d*\.?\d{0,4}$/.test(cleaned) || cleaned === "") return null;
  const number = Number(cleaned);
  return Number.isFinite(number) && number >= 0 ? Math.round(number * 10_000) : null;
}

function WarningList({ invoice }: { invoice: SupplierInvoiceDetail }) {
  if (!invoice.warnings.length) {
    return (
      <div className="flex items-center gap-2 rounded-[10px] border border-[rgba(13,167,124,0.2)] bg-[rgba(13,167,124,0.06)] px-3 py-2.5 text-[12px] text-mint">
        <ShieldCheck size={14} /> The totals and required figures passed the reading checks.
      </div>
    );
  }
  return (
    <div className="space-y-2">
      {invoice.warnings.map((warning) => (
        <div
          key={`${warning.code}-${warning.message}`}
          className={`flex items-start gap-2 rounded-[10px] border px-3 py-2.5 text-[12px] leading-5 ${
            warning.severity === "error"
              ? "border-[rgba(214,59,80,0.25)] bg-[rgba(214,59,80,0.07)] text-rose"
              : "border-[rgba(245,166,35,0.28)] bg-[rgba(245,166,35,0.08)] text-amber-ink"
          }`}
        >
          <AlertTriangle size={14} className="mt-0.5 shrink-0" />
          <span>{warning.message}</span>
        </div>
      ))}
    </div>
  );
}

function ProductPeek({ product, previousCost, newCost, target }: {
  product: ProductMatchOption;
  previousCost: number | null;
  newCost: number;
  target: number;
}) {
  const margin = costAndMargin({
    previousCost: previousCost ?? product.costPrice,
    newCost,
    sellingPrice: product.sellingPrice,
    targetMarginPct: target,
  });
  return (
    <PeekCard
      placement="bottom"
      renderContent={() => (
        <div className="space-y-3 text-[12px]">
          <div>
            <p className="font-bold text-ink">{product.name}</p>
            <p className="mt-0.5 text-[11px] text-faint">{product.sku ?? product.barcode ?? "No supplier SKU"}</p>
          </div>
          <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5">
            <dt className="text-muted">Current cost</dt>
            <dd className="num text-right font-semibold text-body">{formatMURRupees(product.costPrice)}</dd>
            <dt className="text-muted">Selling price</dt>
            <dd className="num text-right font-semibold text-body">{formatMUR(Math.round(product.sellingPrice * 100))}</dd>
            <dt className="text-muted">Margin after</dt>
            <dd className={`num text-right font-bold ${margin.belowTarget ? "text-rose" : "text-mint"}`}>
              {margin.marginPct == null ? "—" : `${margin.marginPct.toFixed(1)}%`}
            </dd>
            <dt className="text-muted">Target</dt>
            <dd className="num text-right text-body">{target.toFixed(1)}%</dd>
          </dl>
        </div>
      )}
    >
      <span className="inline-flex items-center gap-1 text-[12px] font-bold text-link hover:underline">
        {product.name}
      </span>
    </PeekCard>
  );
}

export function SupplierInvoiceReview({
  invoice,
  canConfirm,
  readerConfigured,
}: {
  invoice: SupplierInvoiceDetail;
  canConfirm: boolean;
  readerConfigured: boolean;
}) {
  const router = useRouter();
  const [supplierId, setSupplierId] = useState(invoice.supplierId ?? "");
  const [invoiceNumber, setInvoiceNumber] = useState(invoice.invoiceNumber ?? "");
  const [invoiceDate, setInvoiceDate] = useState(invoice.invoiceDate ?? "");
  const [pricesIncludeVat, setPricesIncludeVat] = useState(invoice.pricesIncludeVat);
  const [subtotal, setSubtotal] = useState(inputMoney(invoice.subtotalCents));
  const [vat, setVat] = useState(inputMoney(invoice.vatCents));
  const [total, setTotal] = useState(inputMoney(invoice.totalCents));
  const [lines, setLines] = useState<EditableLine[]>(() => editableLines(invoice.lines));
  const [activeProof, setActiveProof] = useState(0);
  const [busy, setBusy] = useState(false);
  const [saveStatus, setSaveStatus] = useState<ButtonStatusState>("idle");
  const [confirmStatus, setConfirmStatus] = useState<ButtonStatusState>("idle");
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
  const productsById = useMemo(
    () => new Map(invoice.products.map((product) => [product.id, product])),
    [invoice.products],
  );
  const selectedCount = lines.filter((line) => line.applyCost).length;
  const increaseCount = lines.filter(
    (line) =>
      line.productId &&
      Number(line.unitCostText) > (line.previousCost ?? productsById.get(line.productId)?.costPrice ?? 0),
  ).length;
  const editable = invoice.status === "needs_review";
  const step = invoice.status === "confirmed" ? 4 : editable ? 3 : invoice.status === "processing" ? 1 : 2;
  const blocking = invoice.warnings.some((warning) =>
    ["duplicate_invoice", "unsupported_currency", "not_supplier_invoice"].includes(warning.code),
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

  function draftInput(): SupplierInvoiceDraftInput | null {
    const subtotalCents = parseMoneyInput(subtotal);
    const vatCents = parseMoneyInput(vat);
    const totalCents = parseMoneyInput(total);
    if (
      !supplierId ||
      !invoiceNumber.trim() ||
      !invoiceDate ||
      subtotalCents == null ||
      vatCents == null ||
      totalCents == null
    ) {
      setError("Select a supplier and complete the invoice number, date, subtotal, VAT and total.");
      return null;
    }
    const mapped = lines.map((line) => {
      const qty = Number(line.qtyText.replace(/[,\s]/g, ""));
      const unitCostUnits = toCostUnits(line.unitCostText);
      const lineTotalCents = parseMoneyInput(line.lineTotalText);
      if (
        !Number.isFinite(qty) ||
        qty <= 0 ||
        unitCostUnits == null ||
        lineTotalCents == null
      ) return null;
      return {
        id: line.id,
        description: line.description,
        supplierSku: line.supplierSku,
        qtyMilli: Math.round(qty * 1000),
        unit: line.unit,
        unitCostUnits,
        lineTotalCents,
        productId: line.productId,
        applyCost: line.applyCost,
      };
    });
    if (mapped.some((line) => line == null)) {
      setError("Complete a positive quantity, cost and line total for every invoice line.");
      return null;
    }
    return {
      invoiceId: invoice.id,
      supplierId,
      invoiceNumber: invoiceNumber.trim(),
      invoiceDate,
      currency: "MUR",
      pricesIncludeVat,
      subtotalCents,
      vatCents,
      totalCents,
      lines: mapped.filter((line): line is NonNullable<typeof line> => line != null),
    };
  }

  async function saveReview(confirm: boolean) {
    setError(null);
    const input = draftInput();
    if (!input) return;
    if (confirm && blocking) {
      setError("Resolve the blocking warnings before confirming this invoice.");
      return;
    }
    setBusy(true);
    setConfirmStatus(confirm ? "loading" : "idle");
    setSaveStatus(confirm ? "idle" : "loading");
    const result = confirm
      ? await confirmSupplierInvoiceAction(input)
      : await saveSupplierInvoiceDraftAction(input);
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      setConfirmStatus(confirm ? "error" : "idle");
      setSaveStatus(confirm ? "idle" : "error");
      return;
    }
    setConfirmStatus(confirm ? "success" : "idle");
    setSaveStatus(confirm ? "idle" : "success");
    toast.success(confirm ? "Supplier bill recorded and selected costs updated." : "Invoice review saved.");
    router.refresh();
  }

  async function retryRead() {
    if (!readerConfigured) return;
    setBusy(true);
    setError(null);
    const result = await processSupplierInvoiceAction(invoice.id);
    setBusy(false);
    if (!result.ok) setError(result.error);
    else router.refresh();
  }

  async function discard() {
    setBusy(true);
    const result = await discardSupplierInvoiceAction(invoice.id);
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setDiscardOpen(false);
    toast.success("Scan discarded. Its proof files remain in private storage.");
    router.refresh();
  }

  async function createSupplier() {
    setSupplierBusy(true);
    setError(null);
    const result = await createInvoiceSupplierAction({
      invoiceId: invoice.id,
      name: newSupplier.name,
      brn: newSupplier.brn || null,
      vatNumber: newSupplier.vatNumber || null,
      address: newSupplier.address || null,
    });
    setSupplierBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setSupplierId(result.data.id);
    setSupplierOpen(false);
    toast.success("Supplier created.");
    router.refresh();
  }

  if (!editable) {
    return (
      <div data-easyui-scope className="mx-auto flex max-w-[1180px] flex-col gap-4">
        <Link href="/purchases/invoices" className={btn("quiet", "sm", "w-fit")}>
          <ArrowLeft size={14} /> Supplier invoices
        </Link>
        <div className="overflow-hidden rounded-[16px] border border-line bg-card">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line p-5 sm:p-6">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-brand">Supplier proof desk</p>
              <h1 className="mt-1 font-display text-[22px] font-extrabold text-ink">
                {invoice.invoiceNumber ? `Invoice ${invoice.invoiceNumber}` : "Supplier invoice scan"}
              </h1>
              <p className="mt-1 text-[12.5px] text-muted">
                {invoice.status === "confirmed"
                  ? `Confirmed ${invoice.confirmedAt?.slice(0, 10) ?? ""}`
                  : invoice.error ?? `Status: ${invoice.status.replaceAll("_", " ")}`}
              </p>
            </div>
            <Badge appearance="muted" size="lg" className="border border-line-2 bg-sub text-body">
              {invoice.status.replaceAll("_", " ")}
            </Badge>
          </div>
          <div className="grid gap-5 p-4 sm:p-6 lg:grid-cols-[minmax(0,1fr)_360px]">
            <ProofPanel invoice={invoice} active={activeProof} onActive={setActiveProof} />
            <div className="space-y-4">
              <Stepper steps={STEPS} current={step} orientation="vertical" />
              <WarningList invoice={invoice} />
              {invoice.error && invoice.status !== "rejected" && (
                <div className="rounded-[10px] border border-[rgba(214,59,80,0.2)] bg-[rgba(214,59,80,0.06)] p-3 text-[12px] text-rose">
                  {invoice.error}
                </div>
              )}
              {(invoice.status === "processing" || invoice.status === "failed") && (
                <div className="flex flex-col gap-2">
                  {!readerConfigured && (
                    <p className="text-[12px] text-amber-ink">
                      Reading engine not configured. Add <code className="font-mono text-[11px]">GEMINI_API_KEY</code>.
                    </p>
                  )}
                  <button
                    type="button"
                    onClick={retryRead}
                    disabled={busy || !readerConfigured}
                    className={btn("primary", "lg", "w-full")}
                  >
                    {busy ? <Loader size={18} variant="dots" label="Reading invoice" /> : <FileSearch size={15} />}
                    {busy ? "Reading invoice…" : "Read document"}
                  </button>
                  {error && <FormError error={error} />}
                </div>
              )}
              {invoice.status === "confirmed" && (
                <div className="rounded-[12px] border border-line bg-sub p-4">
                  <p className="text-[11px] font-bold uppercase tracking-[0.1em] text-faint">Recorded</p>
                  <p className="num mt-2 text-[20px] font-extrabold text-ink">
                    {invoice.totalCents == null ? "—" : formatMUR(invoice.totalCents)}
                  </p>
                  <p className="mt-1 text-[12px] text-muted">
                    Due expense linked to this permanent proof. Cost history contains only the lines you selected.
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div data-easyui-scope className="mx-auto flex max-w-[1500px] flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <Link href="/purchases/invoices" className={btn("quiet", "sm")}>
          <ArrowLeft size={14} /> Supplier invoices
        </Link>
        <div className="min-w-0 flex-1">
          <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-brand">Supplier proof desk · review</p>
          <h1 className="truncate font-display text-[21px] font-extrabold text-ink">
            {invoiceNumber || "Complete the invoice details"}
          </h1>
        </div>
        <button type="button" onClick={() => setDiscardOpen(true)} className={btn("quiet", "sm")}>
          <Trash2 size={14} /> Discard
        </button>
      </div>

      <div className="rounded-[14px] border border-line bg-card px-4 py-4 sm:px-5">
        <Stepper steps={STEPS} current={step} />
      </div>

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(360px,0.72fr)_minmax(690px,1.28fr)]">
        <div className="xl:sticky xl:top-4">
          <ProofPanel invoice={invoice} active={activeProof} onActive={setActiveProof} />
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          <section className="rounded-[14px] border border-line bg-card p-4 sm:p-5">
            <div className="mb-4 flex items-center justify-between gap-3">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-faint">1 · Supplier and bill</p>
                <h2 className="mt-1 text-[15px] font-extrabold text-ink">Verify what the reader found</h2>
              </div>
              <Badge appearance="muted" size="sm" className="border border-line bg-sub text-muted">
                {invoice.model ?? "Gemini 3.5 Flash Lite"}
              </Badge>
            </div>

            <WarningList invoice={invoice} />

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <Field label="Supplier" hint={!supplierId ? "No confident match — choose or create one." : undefined}>
                  <div className="flex gap-2">
                    <Combobox
                      options={supplierOptions}
                      value={supplierId || null}
                      onValueChange={(value) => setSupplierId(value ?? "")}
                      placeholder="Choose supplier"
                      searchPlaceholder="Search supplier, VAT or BRN…"
                      className="w-full"
                      aria-label="Supplier"
                    />
                    {canConfirm && (
                      <button type="button" onClick={() => setSupplierOpen(true)} className={btn("quiet", "lg")}>
                        <Plus size={14} /> New
                      </button>
                    )}
                  </div>
                </Field>
              </div>
              <Field label="Invoice number">
                <input className={inputCls} value={invoiceNumber} onChange={(event) => setInvoiceNumber(event.target.value)} />
              </Field>
              <Field label="Invoice date">
                <DateField className={inputCls} value={invoiceDate} onChange={setInvoiceDate} required />
              </Field>
              <Field label="Subtotal (Rs)" hint="VAT-exclusive">
                <input className={`${inputCls} num text-right`} inputMode="decimal" value={subtotal} onChange={(event) => setSubtotal(event.target.value)} />
              </Field>
              <Field label="VAT (Rs)">
                <input className={`${inputCls} num text-right`} inputMode="decimal" value={vat} onChange={(event) => setVat(event.target.value)} />
              </Field>
              <Field label="Total (Rs)">
                <input className={`${inputCls} num text-right`} inputMode="decimal" value={total} onChange={(event) => setTotal(event.target.value)} />
              </Field>
              <Field label="Price basis">
                <select
                  className={inputCls}
                  value={pricesIncludeVat ? "gross" : "net"}
                  onChange={(event) => setPricesIncludeVat(event.target.value === "gross")}
                >
                  <option value="net">Unit prices exclude VAT</option>
                  <option value="gross">Unit prices include VAT</option>
                </select>
              </Field>
            </div>
          </section>

          <section className="overflow-hidden rounded-[14px] border border-line bg-card">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-4 sm:px-5">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-faint">2 · Match and select</p>
                <h2 className="mt-1 text-[15px] font-extrabold text-ink">Review the catalogue consequences</h2>
              </div>
              <div className="flex items-center gap-2">
                <Badge appearance="muted" size="sm" className="border border-line bg-sub text-muted">
                  Target margin {invoice.targetMarginPct.toFixed(0)}%
                </Badge>
                <button
                  type="button"
                  onClick={() =>
                    setLines((current) =>
                      current.map((line) => {
                        const previous =
                          line.previousCost ?? (line.productId ? productsById.get(line.productId)?.costPrice : null);
                        return {
                          ...line,
                          applyCost: Boolean(line.productId && previous != null && Number(line.unitCostText) > previous),
                        };
                      }),
                    )
                  }
                  className={btn("quiet", "sm")}
                >
                  Select {increaseCount} increase{increaseCount === 1 ? "" : "s"}
                </button>
              </div>
            </div>

            <div className="hidden grid-cols-[28px_minmax(130px,1fr)_136px_82px_82px_96px] gap-3 border-b border-line bg-band px-4 py-2.5 text-[10px] font-bold uppercase tracking-[0.09em] text-th lg:grid">
              <span />
              <span>Invoice line / product</span>
              <span>Match</span>
              <span className="text-right">Previous</span>
              <span className="text-right">New cost</span>
              <span className="text-right">Margin</span>
            </div>

            <div className="divide-y divide-line">
              {lines.map((line) => {
                const product = line.productId ? productsById.get(line.productId) : undefined;
                const newCost = Number(line.unitCostText) || 0;
                const previous = line.previousCost ?? product?.costPrice ?? 0;
                const metrics = product
                  ? costAndMargin({
                      previousCost: previous,
                      newCost,
                      sellingPrice: product.sellingPrice,
                      targetMarginPct: invoice.targetMarginPct,
                    })
                  : null;
                return (
                  <div key={line.id} className="grid gap-3 px-4 py-4 lg:grid-cols-[28px_minmax(130px,1fr)_136px_82px_82px_96px] lg:items-start">
                    <DrawCheckbox
                      checked={line.applyCost}
                      disabled={!product || !canConfirm}
                      onChange={(event) => setLine(line.id, { applyCost: event.target.checked })}
                      aria-label={`Apply new cost for ${line.description}`}
                    />
                    <div className="min-w-0">
                      <input
                        className={`${inputCls} w-full`}
                        value={line.description}
                        onChange={(event) => setLine(line.id, { description: event.target.value })}
                        aria-label={`Description for line ${line.lineNo}`}
                      />
                      <div className="mt-2 grid grid-cols-[72px_minmax(0,1fr)_90px] gap-2">
                        <input
                          className={`${inputCls} num text-right`}
                          inputMode="decimal"
                          value={line.qtyText}
                          onChange={(event) => setLine(line.id, { qtyText: event.target.value })}
                          aria-label={`Quantity for line ${line.lineNo}`}
                        />
                        <span className="inline-flex h-10 items-center truncate rounded-[10px] border border-line-2 bg-sub px-3 text-[12px] text-muted">
                          {line.supplierSku ?? line.unit ?? "No supplier SKU"}
                        </span>
                        <input
                          className={`${inputCls} num text-right`}
                          inputMode="decimal"
                          value={line.lineTotalText}
                          onChange={(event) => setLine(line.id, { lineTotalText: event.target.value })}
                          aria-label={`Line total for line ${line.lineNo}`}
                        />
                      </div>
                      {metrics && (
                        <p className={`mt-2 text-[11.5px] ${metrics.belowTarget ? "text-rose" : "text-muted"}`}>
                          {metrics.belowTarget
                            ? `Margin falls below ${invoice.targetMarginPct.toFixed(0)}%. Suggested selling price: ${formatMUR(Math.round((metrics.suggestedSellingPrice ?? 0) * 100))}.`
                            : `${metrics.changePct == null ? "First recorded cost" : `${metrics.changePct >= 0 ? "+" : ""}${metrics.changePct.toFixed(1)}%`} · margin ${metrics.marginPct?.toFixed(1) ?? "—"}%`}
                        </p>
                      )}
                    </div>
                    <div className="min-w-0">
                      <Combobox
                        options={productOptions}
                        value={line.productId}
                        onValueChange={(value) => rematch(line.id, value)}
                        placeholder="No product match"
                        searchPlaceholder="Search product or SKU…"
                        className="w-full"
                        aria-label={`Product for ${line.description}`}
                      />
                      <div className="mt-1.5 flex items-center gap-1.5 text-[10.5px] text-faint">
                        <Badge appearance="muted" size="sm" className="border border-line bg-sub text-muted">
                          {line.matchMethod === "none" ? "unmatched" : line.matchMethod ?? "review"}
                        </Badge>
                        {line.matchConfidence != null && <span>{Math.round(line.matchConfidence * 100)}%</span>}
                      </div>
                    </div>
                    <div className="num text-right text-[12px] text-muted">
                      {product ? formatMURRupees(previous) : "—"}
                    </div>
                    <div>
                      <input
                        className={`${inputCls} num w-full text-right`}
                        inputMode="decimal"
                        value={line.unitCostText}
                        onChange={(event) => setLine(line.id, { unitCostText: event.target.value })}
                        aria-label={`New unit cost for line ${line.lineNo}`}
                      />
                      {metrics?.changePct != null && (
                        <p className={`mt-1 flex items-center justify-end gap-1 text-[10.5px] font-bold ${metrics.direction === "increase" ? "text-amber-ink" : "text-mint"}`}>
                          {metrics.direction === "increase" ? <TrendingUp size={11} /> : <TrendingDown size={11} />}
                          {metrics.changePct >= 0 ? "+" : ""}{metrics.changePct.toFixed(1)}%
                        </p>
                      )}
                    </div>
                    <div className="text-right">
                      {product && metrics ? (
                        <ProductPeek
                          product={product}
                          previousCost={line.previousCost}
                          newCost={newCost}
                          target={invoice.targetMarginPct}
                        />
                      ) : (
                        <span className="text-[11px] text-faint">No match</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="border-t border-line px-4 py-3">
              <SelectionBasket
                mode="inline"
                selectedCount={selectedCount}
                totalCount={lines.length}
                onClearSelection={() =>
                  setLines((current) => current.map((line) => ({ ...line, applyCost: false })))
                }
                onSelectAll={() =>
                  setLines((current) =>
                    current.map((line) => ({ ...line, applyCost: Boolean(line.productId) })),
                  )
                }
                actions={[
                  {
                    id: "apply",
                    label: `Apply ${selectedCount} cost update${selectedCount === 1 ? "" : "s"} on confirm`,
                    variant: "primary",
                    icon: <Check size={13} />,
                    onClick: () => toast.info(`${selectedCount} cost update${selectedCount === 1 ? "" : "s"} selected.`),
                  },
                ]}
              />
              <p className="mt-2 text-[11.5px] leading-5 text-muted">
                No stock is added here. Confirming records the supplier expense and changes only the selected
                catalogue costs, with an insert-only history entry linked to this proof.
              </p>
            </div>
          </section>

          <div className="flex flex-wrap items-start justify-between gap-3 rounded-[14px] border border-line bg-card p-4">
            <div className="min-w-0 flex-1">
              <FormError error={error} />
              {!error && (
                <p className="text-[11.5px] leading-5 text-muted">
                  Confirmation is available to owners and managers only. The database rechecks every selected
                  product, supplier, invoice number and duplicate before committing.
                </p>
              )}
            </div>
            <div className="flex items-center gap-2">
              <MorphingButton
                status={saveStatus}
                idleText="Save review"
                loadingText="Saving…"
                successText="Saved"
                errorText="Not saved"
                disabled={busy}
                onClick={() => saveReview(false)}
              />
              {canConfirm && (
                <MorphingButton
                  status={confirmStatus}
                  idleText="Confirm bill & costs"
                  loadingText="Confirming…"
                  successText="Confirmed"
                  errorText="Try again"
                  idleIcon={<Check size={14} />}
                  variant="primary"
                  disabled={busy || blocking}
                  onClick={() => saveReview(true)}
                  className="min-w-[176px]"
                />
              )}
            </div>
          </div>
        </div>
      </div>

      <SettleModal
        open={discardOpen}
        onClose={() => !busy && setDiscardOpen(false)}
        title="Discard this scan?"
        description="The review will be closed, but the original proof files stay in private storage."
        className="easyui-surface"
        footer={
          <>
            <button type="button" onClick={() => setDiscardOpen(false)} disabled={busy} className={btn("quiet", "lg")}>
              Keep reviewing
            </button>
            <button type="button" onClick={discard} disabled={busy} className={btn("danger", "lg")}>
              {busy ? "Discarding…" : "Discard scan"}
            </button>
          </>
        }
      >
        <div className="rounded-[12px] border border-line bg-sub p-3 text-[12.5px] text-muted">
          No expense or product cost is created. You can still find the permanent proof in storage for audit.
        </div>
      </SettleModal>

      <SettleModal
        open={supplierOpen}
        onClose={() => !supplierBusy && setSupplierOpen(false)}
        title="Create supplier"
        description="Pre-filled from the invoice. Correct the identity before it is used."
        className="easyui-surface"
        size="lg"
        footer={
          <>
            <button type="button" onClick={() => setSupplierOpen(false)} disabled={supplierBusy} className={btn("quiet", "lg")}>
              Cancel
            </button>
            <button type="button" onClick={createSupplier} disabled={supplierBusy} className={btn("primary", "lg")}>
              {supplierBusy ? "Creating…" : "Create supplier"}
            </button>
          </>
        }
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Field label="Name">
              <input className={inputCls} value={newSupplier.name} onChange={(event) => setNewSupplier((value) => ({ ...value, name: event.target.value }))} />
            </Field>
          </div>
          <Field label="BRN">
            <input className={inputCls} value={newSupplier.brn} onChange={(event) => setNewSupplier((value) => ({ ...value, brn: event.target.value }))} />
          </Field>
          <Field label="VAT number">
            <input className={inputCls} value={newSupplier.vatNumber} onChange={(event) => setNewSupplier((value) => ({ ...value, vatNumber: event.target.value }))} />
          </Field>
          <div className="sm:col-span-2">
            <Field label="Address">
              <input className={inputCls} value={newSupplier.address} onChange={(event) => setNewSupplier((value) => ({ ...value, address: event.target.value }))} />
            </Field>
          </div>
        </div>
      </SettleModal>
    </div>
  );
}

function ProofPanel({
  invoice,
  active,
  onActive,
}: {
  invoice: SupplierInvoiceDetail;
  active: number;
  onActive: (index: number) => void;
}) {
  const proof = invoice.proofs[active] ?? invoice.proofs[0];
  return (
    <section className="overflow-hidden rounded-[14px] border border-line bg-card">
      <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-faint">Permanent proof</p>
          <p className="mt-0.5 text-[12px] font-semibold text-body">
            Page {proof ? active + 1 : 0} of {invoice.proofs.length}
          </p>
        </div>
        {proof && (
          <a href={proof.url} target="_blank" rel="noreferrer" className={btn("quiet", "sm")}>
            Open document <ExternalLink size={13} />
          </a>
        )}
      </div>
      <div className="bg-band p-3">
        {!proof ? (
          <div className="grid min-h-[420px] place-items-center text-[12px] text-faint">
            Proof preview is unavailable.
          </div>
        ) : proof.isPdf ? (
          <iframe
            src={proof.url}
            title="Supplier invoice PDF"
            className="h-[640px] w-full rounded-[10px] border border-line bg-white"
          />
        ) : (
          <DensityLens lensSize={180} lensShape="square" zoomScale={2} className="mx-auto rounded-[10px] bg-white">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={proof.url} alt={`Supplier invoice page ${active + 1}`} className="block h-auto max-h-[760px] w-full object-contain" />
          </DensityLens>
        )}
      </div>
      {invoice.proofs.length > 1 && (
        <div className="flex gap-2 overflow-x-auto border-t border-line p-3">
          {invoice.proofs.map((page, index) => (
            <button
              type="button"
              key={page.path}
              onClick={() => onActive(index)}
              className={`grid h-9 min-w-9 place-items-center rounded-[8px] border text-[11px] font-bold ${
                index === active ? "border-brand bg-[rgba(43,140,255,0.1)] text-brand" : "border-line bg-sub text-muted"
              }`}
              aria-label={`Open invoice page ${index + 1}`}
            >
              {index + 1}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
