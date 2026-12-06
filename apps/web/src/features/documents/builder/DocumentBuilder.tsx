"use client";

import { attrLabel, pickerMatches } from "@/lib/products/attrs-row";
import { useCallback, useEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore, Fragment } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { renderToStaticMarkup } from "react-dom/server";
import dynamic from "next/dynamic";
import { ChevronLeft, ArrowRight, Search, Plus, X, FileDown, PanelRightClose, PanelRightOpen, ZoomIn, ZoomOut, Maximize2, ExternalLink, ChevronUp, ChevronDown, Copy, AlignLeft, KeyRound, Check, Car } from "lucide-react";
import { richToPlainText } from "@/lib/rich/plain";

/**
 * ProseMirror builds against a real DOM at construction time and the Workers
 * runtime has no DOM, so the editor must never be part of the SSR pass — being
 * inside a "use client" file is not enough, Next still prerenders client trees on
 * the server. `next dev` will not catch this; the OpenNext preview will.
 */
const RichEditor = dynamic(() => import("./RichEditor"), {
  ssr: false,
  loading: () => (
    <div className="rounded-[9px] border border-line-2 bg-sub px-3 py-4 text-[12px] text-faint">Loading editor…</div>
  ),
});
import { computeTotals, computeLineTotals, computeAllowance, lineAllowanceCents, policyOf, formatMUR, parseMoneyInput, shelfCents } from "@/lib/money";
import { DocumentA4 } from "@/components/pdf/DocumentA4";
import { StatusPill } from "@/components/ui/StatusPill";
import { saveDraftAction, issueDocumentAction, convertQuoteToInvoiceAction } from "@/features/documents/actions";
import { DeleteDraftButton } from "@/features/documents/DeleteDraftButton";
import { DocumentShareBar } from "@/features/documents/DocumentShareBar";
import type { SaveDraftInput } from "@/features/documents/payload";
import type { BuilderContext, BuilderCustomer, BuilderVehicle } from "@/lib/supabase/queries/builder";
import { reducer, toSaveDraftLines, groupBuilderLines, lineVatMode, nextLineVat, moveLineToCompany, type BuilderState, type BuilderLine, type BuilderCar } from "./state";
import { toDocumentProps } from "./toDocumentProps";
import { billToAddress } from "@/lib/pdf/fiscal-lock";
import { muToday } from "@/lib/mu-date";
import { NewCustomerButton } from "./NewCustomerButton";
import { OwnerOverrideDialog } from "@/features/documents/OwnerOverrideDialog";
import { checkoutBillIdAction } from "@/features/tyrecentre/sale-actions";
import { saveVehicleAction, saveCustomerAddressAction } from "@/features/contacts/actions";
import { btn } from "@/components/ui/button";
import { splitByCompany, lineCompanyId, orderCompanies, KEEP_QUOTE_TOGETHER_KEY } from "@/lib/documents/company-split";
import { CompanySplitPanel, CompanyChip, type SplitPart } from "./CompanySplitPanel";

// UUID keys so the builder's line keys can never collide with those minted
// server-side in state.ts (both previously used an l<N> counter from 0).
const newKey = () => crypto.randomUUID();

const toBuilderCar = (v: BuilderVehicle): BuilderCar => ({
  id: v.id,
  plate: v.plate,
  label: [v.make, v.model].filter(Boolean).join(" ") || "Vehicle",
});

/**
 * The plate band that heads a car's charges in the editor, with that car's
 * ex-VAT subtotal — the same grouping (and the same basis) the printed A4
 * draws. Presentation only: the money lives on the lines.
 */
function CarSectionHead({ plate, label, subtotal, hint }: { plate: string | null; label: string; subtotal: string | null; hint?: string }) {
  return (
    <div className="flex items-center gap-2.5 rounded-[10px] border border-line bg-sub px-3 py-2">
      {plate ? (
        <span className="num rounded-[6px] border border-line-2 bg-card px-2 py-0.5 text-[12px] font-bold text-ink">{plate}</span>
      ) : (
        <Car size={15} className="shrink-0 text-faint" />
      )}
      <span className="min-w-0 flex-1 truncate text-[12.5px] font-bold text-body">
        {label}
        {hint && <span className="ml-2 font-medium text-faint">{hint}</span>}
      </span>
      {subtotal && <span className="num text-[12.5px] font-bold text-ink">{subtotal}</span>}
    </div>
  );
}

// Signature of the editable content — used to detect edits made WHILE a save is
// in flight, so saveOk doesn't clear dirty and silently drop them.
const editSig = (st: BuilderState) =>
  JSON.stringify({ l: st.lines, c: st.customerId, d: st.docType, sc: st.sectionConfig, cf: st.customFields, cm: st.comment, dk: st.docDiscountKind, dv: st.docDiscountValue, dr: st.docDiscountReason, cd: st.companyDiscounts, kt: st.keepQuoteTogether });

/**
 * A money text field that keeps a local editing buffer so a transient "1500."
 * survives (a controlled value re-derived from cents rounds the dot away, making
 * fractional rates impossible to type). Commits parsed cents (clamped ≥ 0) up to
 * the parent, and re-syncs only when the cents value changes from OUTSIDE.
 */
/**
 * A money input whose TYPED TEXT is the source of truth.
 *
 * `cents` seeds it and nothing more: the re-sync deliberately watches [syncKey], never [cents].
 * When this field fed a VAT-inclusive box, watching `cents` corrupted prices — the parent echoed
 * back grossCents(netFromGrossCents(typed)), which is not the typed figure for ~13% of values, so
 * the effect fired mid-keystroke and rewrote the operator's input. Typing "1500" became "149.990"
 * and saved a unit price of 130.43. Pass a syncKey that changes only when something OTHER than
 * typing sets the price (picking a catalogue product), and the round trip can never reach the text.
 * This is the shape the tablet's quote builder uses (QuoteViewModel.priceText).
 */
function MoneyField({ cents, onCents, className, placeholder, syncKey }: { cents: number; onCents: (c: number) => void; className: string; placeholder?: string; syncKey?: string | number }) {
  const [text, setText] = useState(cents ? String(cents / 100) : "");
  const seeded = useRef(syncKey);
  useEffect(() => {
    if (syncKey !== seeded.current) { setText(cents ? String(cents / 100) : ""); seeded.current = syncKey; }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syncKey]);
  return (
    <input
      value={text}
      onChange={(e) => {
        const t = e.target.value;
        setText(t);
        onCents(Math.max(0, parseMoneyInput(t) ?? 0));
      }}
      inputMode="decimal"
      placeholder={placeholder}
      className={className}
    />
  );
}

const NARROW_QUERY = "(max-width: 1023.98px)";
const CATALOGUE_PICKER_LIMIT = 12;
function subscribeNarrow(cb: () => void) {
  const mq = window.matchMedia(NARROW_QUERY);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}
function isNarrowNow() {
  return window.matchMedia(NARROW_QUERY).matches;
}

export function DocumentBuilder({
  ctx,
  initial,
  frozenBillToAddress,
}: {
  ctx: BuilderContext;
  initial: BuilderState;
  /** The address issue_document froze onto an already-issued document (null = issued
   *  without one). Undefined for a draft, which has no snapshot yet. */
  frozenBillToAddress?: string | null;
}) {
  const router = useRouter();
  const [state, dispatch] = useReducer(reducer, initial);
  const [busy, setBusy] = useState(false);
  // Below lg the form and the preview stack in one column, and a phone has no room
  // for both: open on the form, and let "Preview" swap the whole pane to the A4.
  // null = the user has not toggled yet, so follow the screen size.
  const narrow = useSyncExternalStore(subscribeNarrow, isNarrowNow, () => false);
  const [previewChoice, setPreviewChoice] = useState<boolean | null>(null);
  const showPreview = previewChoice ?? !narrow;
  const [catQuery, setCatQuery] = useState("");
  const [catOpen, setCatOpen] = useState(false);
  const [catActive, setCatActive] = useState(0);
  const catInputRef = useRef<HTMLInputElement>(null);
  const [openDesc, setOpenDesc] = useState<string | null>(null); // which line's description is being edited
  const [catKind, setCatKind] = useState<"all" | "service" | "product">("all");
  const [custQuery, setCustQuery] = useState("");
  // Customers created from the "New" button live here until a reload folds them
  // into ctx.customers — so the one just made is selectable and shows in the preview.
  const [createdCustomers, setCreatedCustomers] = useState<BuilderCustomer[]>([]);
  // Cars registered from the builder's own "+ New car" row live here until a
  // reload folds them into ctx.vehicles — same pattern as createdCustomers.
  const [createdVehicles, setCreatedVehicles] = useState<BuilderVehicle[]>([]);
  const [newPlate, setNewPlate] = useState("");
  const [newMake, setNewMake] = useState("");
  const [vehError, setVehError] = useState<string | null>(null);
  const [vehBusy, setVehBusy] = useState(false);
  const [adName, setAdName] = useState("");
  const [adPrice, setAdPrice] = useState("");
  // Work or goods — asked every time a line is typed by hand, because nothing else can
  // say what it is, and the answer decides whether an accepted quote raises a job.
  const [adKind, setAdKind] = useState<"service" | "product">("service");
  // "Billed by" for the next typed line, on a shop with several companies; "" = where a typed
  // line goes by default (the draft's company, else the main one).
  const [adCompany, setAdCompany] = useState("");
  const [zoom, setZoom] = useState(1);
  const [fitMode, setFitMode] = useState(true);
  const [issueKey] = useState(() => crypto.randomUUID()); // idempotent Issue (per document mount)
  // The owner's on-the-spot approval for THIS document only. Plain state, not a
  // ref or anything persisted — <DocumentBuilder key={docId|"new"}> remounts on
  // every document (see sales/new and sales/[id]/edit), so navigating to a
  // different document starts this at null again with no extra plumbing.
  const [approvedMaxCents, setApprovedMaxCents] = useState<number | null>(null);
  const [approvedByCompany, setApprovedByCompany] = useState<Record<string, number>>({});
  // A split draft: which company's quote the A4 preview shows (null = the first).
  const [previewCo, setPreviewCo] = useState<string | null>(null);
  const [overrideFor, setOverrideFor] = useState<{ companyId: string | null; documentId: string; requestedCents: number } | null>(null);
  const [askOwnerBusy, setAskOwnerBusy] = useState(false);
  const paneRef = useRef<HTMLDivElement>(null);
  const stateRef = useRef(state);
  stateRef.current = state;
  // Serialize saves and track the server's authoritative (docId, revision) in a
  // ref, so chained autosaves can't race the optimistic-lock counter (the cause
  // of the spurious "document was modified elsewhere" error). Seeded from the
  // mount's initial — the per-document `key` on <DocumentBuilder> guarantees a
  // fresh mount (and fresh ref) whenever the document identity changes.
  const saveChain = useRef<Promise<string | null>>(Promise.resolve(null));
  const serverRef = useRef<{ docId: string | null; revision: number }>({ docId: initial.docId, revision: initial.revision });

  // Amend mode (20260910000110): an issued/accepted quote reopened by Revise is
  // editable in place on its own row and number — readOnly here means "not a
  // draft and not amending". Structural moves stay draft-only at each control
  // below (and the server freezes them too); content edits unlock.
  const readOnly = state.status !== "draft" && !state.amending;
  // Structural identity — frozen once issued (the server refuses these on a
  // non-draft quote, so the controls must not offer them): customer, document
  // type, delete. Cars may still gain lines for the same customer.
  const structLocked = state.status !== "draft";
  // Merge in customers created this session, newest first, without duplicating any
  // that a later reload has already pulled into ctx.customers.
  const allCustomers = useMemo(() => {
    const known = new Set(ctx.customers.map((c) => c.id));
    return [...createdCustomers.filter((c) => !known.has(c.id)), ...ctx.customers];
  }, [ctx.customers, createdCustomers]);
  const customer = allCustomers.find((c) => c.id === state.customerId);
  // The bill-to address is the CUSTOMER's, not the document's: typing it here saves it on
  // their record (so it prefills next time), and issue_document freezes that onto the
  // document. Kept per customer id so swapping customers never carries one's text to another.
  const [addrTyped, setAddrTyped] = useState<Record<string, string>>({});
  // Tagged with the customer it is about, so swapping customers can't show one's "Saved" under another.
  const [addrSave, setAddrSave] = useState<{ id: string; status: "saving" | "saved" | "error"; error?: string } | null>(null);
  const addrSaved = useRef<Record<string, string>>({}); // the last text the server took, per customer
  const addrChain = useRef<Promise<boolean>>(Promise.resolve(true));
  const typedAddress = customer ? (addrTyped[customer.id] ?? customer.address ?? "") : "";
  // What the document shows. While it is a draft that is the box as typed; once issued it is
  // whatever the print route will print (lib/pdf/fiscal-lock), so the two can never disagree.
  // A document issued in this very session has no snapshot prop yet — it was stamped with
  // what is in the box.
  const billAddress =
    structLocked && frozenBillToAddress !== undefined
      ? billToAddress({ docType: state.docType, status: state.status, frozen: frozenBillToAddress }, customer?.address)
      : typedAddress;
  const addrStatus = customer && addrSave?.id === customer.id ? addrSave.status : "idle";
  // Customer and text are captured at CALL time — a blur that fires because the customer is
  // being swapped out must still save against the customer the text was typed for.
  const saveAddress = (): Promise<boolean> => {
    const c = customer;
    if (!c) return addrChain.current;
    const text = typedAddress.trim();
    const run = async (): Promise<boolean> => {
      if (text === (addrSaved.current[c.id] ?? c.address ?? "").trim()) return true;
      setAddrSave({ id: c.id, status: "saving" });
      // A thrown action (network drop, Worker error) must read as a failed save, not as a
      // rejection — Issue awaits this, and a rejection would leave its button stuck on "Working…".
      let res: Awaited<ReturnType<typeof saveCustomerAddressAction>>;
      try {
        res = await saveCustomerAddressAction({ id: c.id, address: text });
      } catch {
        res = { ok: false, error: "No connection — try again." };
      }
      if (!res.ok) {
        setAddrSave({ id: c.id, status: "error", error: res.error });
        return false;
      }
      addrSaved.current[c.id] = text;
      setAddrSave({ id: c.id, status: "saved" });
      return true;
    };
    const next = addrChain.current.then(run, run);
    addrChain.current = next.catch(() => false);
    return next;
  };
  const allVehicles = useMemo(() => {
    const known = new Set(ctx.vehicles.map((v) => v.id));
    return [...createdVehicles.filter((v) => !known.has(v.id)), ...ctx.vehicles];
  }, [ctx.vehicles, createdVehicles]);
  const customerVehicles = useMemo(
    () => (state.customerId ? allVehicles.filter((v) => v.customerId === state.customerId) : []),
    [allVehicles, state.customerId],
  );
  // The editor lists charges under the same car sections the printout draws:
  // ticked order, no-car bucket last. With no cars picked this is one flat list.
  const grouped = state.cars.length > 0;
  const sections = useMemo(() => groupBuilderLines(state.lines, state.cars), [state.lines, state.cars]);
  const ordered = useMemo(() => sections.flatMap((s) => s.lines), [sections]);

  // A two-company shop (tyre centre): which company sells each line — the product's company,
  // else the default (app.lines_stamp_entity). A one-company shop never reaches any of this.
  const multiCompany = ctx.companies.length > 1;
  const productCompany = useMemo(() => new Map(ctx.products.map((p) => [p.id, p.companyId ?? null])), [ctx.products]);
  // A hand-typed line goes to the draft's stored company (lines_stamp_entity), which the last save returned.
  const docCompanyId = state.docCompanyId ?? null;
  const companyOf = useCallback(
    (l: { productId: string | null; companyId?: string | null }) =>
      lineCompanyId(l.productId, productCompany, ctx.companies, docCompanyId, l.companyId ?? null),
    [productCompany, ctx.companies, docCompanyId],
  );
  const companyIndex = useMemo(() => new Map(orderCompanies(ctx.companies).map((c, i) => [c.id, i] as const)), [ctx.companies]);
  const companyById = useMemo(() => new Map(ctx.companies.map((c) => [c.id, c] as const)), [ctx.companies]);
  const groupKeyOf = useCallback(
    (l: BuilderLine) => (l.vehicleId && state.cars.some((c) => c.id === l.vehicleId) ? l.vehicleId : ""),
    [state.cars],
  );
  // Per-car ex-VAT subtotal for the section headings — the A4's basis, so the
  // editor and the preview can never disagree about a car's figure.
  const subtotalByCar = useMemo(() => {
    const m = new Map<string, number>();
    for (const l of state.lines) {
      const lt = computeLineTotals({ qty: l.qty, unitCents: l.unitCents, discountPct: l.discountPct, discountKind: l.discountKind, discountAmountCents: l.discountAmountCents, vatRatePct: l.vatRatePct, priceInclusive: l.priceInclusive });
      const k = groupKeyOf(l);
      m.set(k, (m.get(k) ?? 0) + lt.exclCents);
    }
    return m;
  }, [state.lines, groupKeyOf]);
  const emptyCars = useMemo(
    () => (grouped ? state.cars.filter((c) => !state.lines.some((l) => l.vehicleId === c.id)) : []),
    [grouped, state.cars, state.lines],
  );

  async function addNewCar() {
    if (readOnly || !state.customerId || !newPlate.trim() || vehBusy) return;
    setVehBusy(true);
    setVehError(null);
    const res = await saveVehicleAction({ customerId: state.customerId, plate: newPlate.trim(), make: newMake.trim() || undefined });
    setVehBusy(false);
    if (!res.ok || !res.data) {
      setVehError(!res.ok ? res.error : "Couldn't add that car.");
      return;
    }
    const v: BuilderVehicle = { id: res.data.id, customerId: state.customerId, plate: newPlate.trim(), make: newMake.trim() || null, model: null };
    setCreatedVehicles((cs) => [v, ...cs]);
    dispatch({ type: "addCar", car: toBuilderCar(v) });
    setNewPlate("");
    setNewMake("");
  }

  const doSave = useCallback((): Promise<string | null> => {
    const run = async (): Promise<string | null> => {
      const s = stateRef.current;
      // Drafts and amends persist through save_draft; anything else (an issued
      // invoice opened here, a void) is display-only — the server would refuse.
      if (s.status !== "draft" && !s.amending) return serverRef.current.docId;
      const startSig = editSig(s);
      dispatch({ type: "saveStart" });
      // A draft spanning two companies cannot carry one bill discount (split_by_company refuses
      // it) — each company's own discount rides in template_overrides instead.
      const spanning = multiCompany && s.status === "draft" && new Set(s.lines.map((l) => companyOf(l))).size > 1;
      const companyDiscounts = s.companyDiscounts && Object.keys(s.companyDiscounts).length > 0 ? { companyDiscounts: s.companyDiscounts } : {};
      const payload: SaveDraftInput = {
        doc: {
          id: serverRef.current.docId,
          docType: s.docType,
          customerId: s.customerId,
          templateOverrides: {
            ...s.sectionConfig,
            customFields: s.customFields,
            ...companyDiscounts,
            ...(s.docType === "quote" && s.keepQuoteTogether ? { [KEEP_QUOTE_TOGETHER_KEY]: true } : {}),
          } as Record<string, unknown>,
          comment: s.comment,
          discountKind: spanning ? null : s.docDiscountKind,
          discountValue: spanning ? 0 : s.docDiscountValue,
          discountReason: s.docDiscountReason,
        },
        lines: toSaveDraftLines(s.lines),
        expectedRev: serverRef.current.docId ? serverRef.current.revision : null,
      };
      const res = await saveDraftAction(payload);
      if (res.ok) {
        serverRef.current = { docId: res.data.id, revision: res.data.revision };
        dispatch({ type: "saveOk", docId: res.data.id, revision: res.data.revision, stillDirty: editSig(stateRef.current) !== startSig, companyId: res.data.legal_entity_id ?? null });
        return res.data.id;
      }
      dispatch({ type: "saveError", error: res.error });
      return null;
    };
    // Chain after any in-flight save so each run reads the fresh revision.
    const next = saveChain.current.then(run, run);
    saveChain.current = next.catch(() => null);
    return next;
  }, [multiCompany, companyOf]);

  useEffect(() => {
    if ((state.status !== "draft" && !state.amending) || !state.dirty) return;
    const t = setTimeout(() => void doSave(), 1200);
    return () => clearTimeout(t);
  }, [state.dirty, state.lines, state.customerId, state.docType, state.sectionConfig, state.customFields, state.comment, state.status, state.amending, state.docDiscountKind, state.docDiscountValue, state.docDiscountReason, state.companyDiscounts, state.keepQuoteTogether, doSave]);

  async function onIssue() {
    const s = stateRef.current;
    if (s.lines.length === 0) return dispatch({ type: "saveError", error: "Add at least one line before issuing." });
    if (s.docType === "invoice" && !s.customerId) return dispatch({ type: "saveError", error: "An invoice requires a customer." });
    if (discountBlockReason) return dispatch({ type: "saveError", error: discountBlockReason });
    setBusy(true);
    // Issuing freezes the customer's address onto the document, so an address still being
    // typed (or mid-save) has to land first — otherwise the invoice is stamped without it.
    if (!(await saveAddress())) {
      setBusy(false);
      return dispatch({ type: "saveError", error: "Couldn't save the customer's address — check it and try again." });
    }
    const id = await doSave();
    if (!id) return setBusy(false);
    const res = await issueDocumentAction({ documentId: id, idempotencyKey: issueKey });
    if (res.ok && res.data.parts.length > 1) {
      // Split into one document per company: this draft now holds only the first company's
      // lines, so show the issued set side by side instead of a builder that no longer matches.
      router.push(`/sales/${res.data.parts[0].id}`);
      return;
    }
    if (res.ok) {
      dispatch({ type: "issued", number: res.data.number ?? "", status: res.data.status });
      router.refresh();
    } else dispatch({ type: "saveError", error: res.error });
    setBusy(false);
  }

  async function onConvert() {
    const s = stateRef.current;
    if (!s.docId) return;
    setBusy(true);
    const res = await convertQuoteToInvoiceAction(s.docId);
    setBusy(false);
    if (res.ok) router.push(`/sales/${res.data.id}/edit`);
    else dispatch({ type: "saveError", error: res.error });
  }

  // "Ask the owner": the way out of the disabled-Issue dead end. The override
  // the RPC records is pinned to a document id (app.assert_discount_allowed
  // re-reads it by ref_id), so a never-yet-saved draft needs a real one before
  // the dialog can open — flush the same doSave() chain Issue itself uses, so
  // this can't race an in-flight autosave or hand the dialog a stale id. An
  // amend already has its id, and its save may be exactly what the allowance
  // refuses — so it opens straight on the id instead of saving first.
  async function askOwner(companyId?: string) {
    setAskOwnerBusy(true);
    try {
      const id = stateRef.current.docId ?? await doSave();
      if (!id) return;
      if (!companyId) {
        setOverrideFor({ companyId: null, documentId: id, requestedCents: allowance.actualCents });
        return;
      }
      const at = parts.findIndex((p) => p.company.id === companyId);
      const part = parts[at];
      if (!part || part.approvalCents == null) return;
      const billId = await checkoutBillIdAction(id, companyId, at === 0);
      setOverrideFor({ companyId, documentId: billId, requestedCents: part.approvalCents });
    } catch (e) {
      dispatch({ type: "saveError", error: (e as Error).message });
    } finally {
      setAskOwnerBusy(false);
    }
  }

  // One assembly, shared by the totals and the discount-allowance math below — a line's
  // policy rides beside the fields computeTotals already wanted.
  // A non-VAT company's line carries no VAT whatever it says (lines_stamp_entity forces 0) — so a
  // hand-typed line on its quote must not show 15% on screen that the database will not store.
  const vatFreeLine = (l: { productId: string | null; companyId?: string | null }) => multiCompany && companyById.get(companyOf(l) ?? "")?.vatRegistered === false;
  const lineInputs = state.lines.map((l) => ({
    qty: l.qty,
    unitCents: l.unitCents,
    discountPct: l.discountPct,
    discountKind: l.discountKind,
    discountAmountCents: l.discountAmountCents,
    vatRatePct: vatFreeLine(l) ? 0 : l.vatRatePct,
    policy: l.discountPolicy,
    priceInclusive: l.priceInclusive,
  }));
  // The quotes this draft becomes, one per company (a two-company shop only). Each carries its
  // own discount; the database re-checks every allowance when issue_checkout issues them.
  const isDraft = state.status === "draft";
  const plannedParts: SplitPart[] = useMemo(() => !multiCompany || !isDraft ? [] : splitByCompany(
        state.lines.map((l) => ({
          key: l.key, title: l.title, productId: l.productId,
          qty: l.qty, unitCents: l.unitCents, discountPct: l.discountPct, discountKind: l.discountKind,
          discountAmountCents: l.discountAmountCents, vatRatePct: l.vatRatePct, policy: l.discountPolicy, priceInclusive: l.priceInclusive,
        })),
        (l) => companyOf(l),
        ctx.companies,
        state.companyDiscounts ?? {},
      ).map((p) => {
        const priced = p.company.vatRegistered ? p.lines : p.lines.map((l) => ({ ...l, vatRatePct: 0 }));
        const approved = approvedByCompany[p.company.id] ?? null;
        const a = computeAllowance(priced, p.discount, approved, ctx.posRules.carwashPct);
        const blockReason = a.overCeiling
          ? `Over the ${formatMUR(a.ceilingCents)} allowed on ${p.company.name}'s ${state.docType} — ask the owner.`
          : a.reasonRequired && !p.discount?.reason?.trim()
            ? `Add a reason for ${p.company.name}'s discount.`
            : null;
        return { ...p, blockReason, approvalCents: a.overCeiling ? a.actualCents : null };
      }), [multiCompany, isDraft, state.lines, state.companyDiscounts, state.docType, companyOf, ctx.companies, ctx.posRules.carwashPct, approvedByCompany]);
  const mixedQuoteTogether = state.docType === "quote" && state.keepQuoteTogether === true && plannedParts.length > 1;
  const parts = mixedQuoteTogether ? [] : plannedParts;
  const spanning = parts.length > 1;
  // A split visit's bill that lost the other company's lines is one company again, but its stored
  // discount still stands — the issue applies it (discountsForIssue), so it is shown and edited as
  // that company's, not hidden behind an empty whole-document field.
  const soleStored = parts.length === 1 && parts[0].discount != null && !(state.docDiscountKind && state.docDiscountValue > 0);
  const perCompany = spanning || soleStored;
  // The whole-document discount pauses while the draft spans companies (each quote has its own).
  const docDiscount = !perCompany && !mixedQuoteTogether && state.docDiscountKind ? { kind: state.docDiscountKind, value: state.docDiscountValue } : null;
  const totals = computeTotals(lineInputs, docDiscount);
  // The database is the authority (app.assert_discount_allowed, raised from inside
  // issue_document) — this mirrors it so the builder can clamp an input and explain
  // the limit before the cashier fills a basket they will not be allowed to issue.
  // approvedMaxCents comes from the "Ask the owner" dialog below: an owner's PIN,
  // checked server-side, raises the ceiling for this document only — see askOwner().
  const allowance = computeAllowance(lineInputs, docDiscount, approvedMaxCents, ctx.posRules.carwashPct);
  const discountBlockReason = mixedQuoteTogether && state.docDiscountKind && state.docDiscountValue > 0
    ? "One quote covering both companies can't carry a bill discount."
    : perCompany
    ? parts.find((p) => p.blockReason)?.blockReason ?? null
    : allowance.overCeiling
    ? `This discount is over the ${formatMUR(allowance.ceilingCents)} allowed on this ${state.docType} — ask the owner.`
    : allowance.reasonRequired && !state.docDiscountReason.trim()
      ? "Add a reason for this discount before issuing."
      : null;
  // Ex-VAT footer (owner decision, 2026-08-14): Subtotal and Discount are taxable figures, VAT
  // is its own row, and Subtotal − Discount + VAT = Total — the total the typed prices land on.
  const subtotalShown = totals.grossSubtotalCents;
  const discountShown = totals.grossSubtotalCents - totals.subtotalCents;

  // Render the A4 markup only when the document changes; zoom is a cheap wrapper
  // applied on top, so dragging the zoom control never re-runs renderToStaticMarkup.
  // A two-company shop previews each quote on its own company's paper: that company's lines,
  // letterhead, VAT status and discount. One company (Carfectionist) keeps the shop's own.
  const previewCompanyId = (parts.find((p) => p.company.id === previewCo) ?? parts[0])?.company.id ?? null;
  const innerMarkup = useMemo(() => {
    const co = previewCompanyId ? companyById.get(previewCompanyId) : undefined;
    const cd = co ? state.companyDiscounts?.[co.id] : undefined;
    const shown: BuilderState = co
      ? {
          ...state,
          lines: state.lines.filter((l) => companyOf(l) === co.id).map((l) => (co.vatRegistered ? l : { ...l, vatRatePct: 0 })),
          ...(perCompany ? { docDiscountKind: cd?.kind ?? null, docDiscountValue: cd?.value ?? 0 } : {}),
        }
      : mixedQuoteTogether
        ? { ...state, lines: state.lines.map((l) => (vatFreeLine(l) ? { ...l, vatRatePct: 0 } : l)) }
        : state;
    const base = toDocumentProps(shown, co ? co.business : ctx.business, {
      createdBy: ctx.createdBy,
      customerName: customer?.name ?? "",
      customerCountry: customer?.country ?? "Mauritius",
      customerAddress: billAddress,
      customerBrn: customer?.brn ?? "",
      customerVatNo: customer?.vatNo ?? "",
      terms: ctx.templateTerms,
      assets: ctx.assets,
      number: state.number,
      issueDate: readOnly ? state.issueDate ?? muToday() : null,
      cars: state.cars,
    });
    const props = co ? { ...base, vatRegistered: co.vatRegistered } : base;
    return renderToStaticMarkup(<DocumentA4 {...props} />);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, ctx, customer, billAddress, readOnly, previewCompanyId, perCompany, companyOf, companyById, mixedQuoteTogether]);

  const previewHtml = useMemo(
    () =>
      `<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0;background:#e2e7ee;padding:12px 0"><div style="zoom:${zoom}">${innerMarkup}</div></body></html>`,
    [innerMarkup, zoom],
  );

  // A4 body width is 210mm ≈ 794px; fit = scale it to the preview pane width.
  const computeFit = useCallback(() => {
    const w = paneRef.current?.clientWidth ?? 0;
    return w ? Math.min(1.5, Math.max(0.3, (w - 8) / 794)) : 1;
  }, []);

  useEffect(() => {
    if (!showPreview) return;
    const el = paneRef.current;
    if (!el) return;
    if (fitMode) setZoom(computeFit());
    const ro = new ResizeObserver(() => { if (fitMode) setZoom(computeFit()); });
    ro.observe(el);
    return () => ro.disconnect();
  }, [showPreview, fitMode, computeFit]);

  const zoomBy = (d: number) => { setFitMode(false); setZoom((z) => Math.min(2, Math.max(0.3, +(z + d).toFixed(2)))); };
  const fitWidth = () => { setFitMode(true); setZoom(computeFit()); };
  const resetZoom = () => { setFitMode(false); setZoom(1); };

  // Catalogue picker: filter by kind as well as text. With ~800 products and only
  // ~70 services, "show me the services" is the common ask at the desk — searching
  // by name first meant knowing the name.
  const catalogueMatches = ctx.products.filter(
    (p) => (catKind === "all" || p.kind === catKind) && pickerMatches(catQuery, [p.name], p),
  );
  const filtered = catalogueMatches.slice(0, CATALOGUE_PICKER_LIMIT);
  const activeCatalogueIndex = filtered.length > 0 ? Math.min(catActive, filtered.length - 1) : -1;
  const custFiltered = allCustomers.filter((c) => c.name.toLowerCase().includes(custQuery.toLowerCase())).slice(0, 8);

  function addCatalogueProduct(p: BuilderContext["products"][number]) {
    // From the catalogue: the product's own kind answers, so this stays null.
    // Under gross quoting the figure ON SCREEN is the price: the shelf gross is
    // stored as shown with price_includes_vat, so the ledger extracts the VAT
    // and the line lands on the displayed number.
    dispatch({
      type: "addLine",
      line: {
        key: newKey(),
        productId: p.id,
        vehicleId: state.activeCarId,
        title: p.name,
        description: "",
        rich: null,
        unitLabel: "",
        qty: 1,
        unitCents: shelfCents(p.unitCents, p.vatRatePct, ctx.pricesInclVat, p.priceIncludesVat),
        priceInclusive: p.priceIncludesVat || ctx.pricesInclVat,
        discountPct: 0,
        discountKind: "percent",
        discountAmountCents: 0,
        discountPolicy: policyOf(p.discountPolicy, p.kind, ctx.posRules.policyDefaults),
        vatRatePct: p.vatRatePct,
        lineKind: null,
      },
    });
    setCatQuery("");
    setCatActive(0);
    setCatOpen(false);
  }

  function addAdhoc() {
    // Clamp at zero like MoneyField — a typed "-500" must not build a negative-total
    // invoice (audit #10). The schema and a DB CHECK back this up.
    const typed = Math.max(0, parseMoneyInput(adPrice) ?? 0);
    if (!adName.trim()) return;
    // Typed as the shelf price when the shop quotes gross — stored AS TYPED with
    // price_includes_vat, so the ledger extracts the VAT and a typed 1000 stays
    // 1000.00. Squashing it to a 2dp net (869.57) re-grossed a cent off — the
    // 1000.01 the owner reported (20260812000020).
    // No product to ask, so the row's own Service/Product control decides the allowance too.
    // A new line lands in the open car section (products included — each stays its
    // own line, attributed to the car it was added for; the "No car" tab is the
    // counter-goods bucket that prints unheaded at the end).
    dispatch({ type: "addLine", line: { key: newKey(), productId: null, vehicleId: state.activeCarId, title: adName.trim(), description: "", rich: null, unitLabel: "", qty: 1, unitCents: typed, priceInclusive: ctx.pricesInclVat, discountPct: 0, discountKind: "percent", discountAmountCents: 0, discountPolicy: policyOf(null, adKind, ctx.posRules.policyDefaults), vatRatePct: 15, lineKind: adKind, companyId: multiCompany ? (adCompany || companyOf({ productId: null })) : null } });
    setAdName("");
    setAdPrice("");
    setAdKind("service");
  }

  const label = "text-[11px] font-bold uppercase tracking-[0.12em] text-faint";
  const inputCls = "h-11 w-full rounded-[11px] border border-line-2 bg-sub px-3.5 text-[13.5px] font-medium text-ink outline-none placeholder:text-faint focus:border-brand";

  return (
    <div className="flex h-full flex-col bg-app">
      {/* Toolbar */}
      <div className="flex min-h-14 shrink-0 flex-wrap items-center gap-2 border-b border-line bg-sub px-4 py-2 md:gap-3 md:px-[22px]">
        <Link href="/sales" className={btn()}>
          <ChevronLeft size={15} /> Back
        </Link>
        <span className="font-display text-[15px] font-extrabold text-ink-strong">Document builder</span>
        <span className="hidden text-[12px] text-faint lg:inline">· live preview updates as you build</span>
        <span className="num text-[12px] text-muted">{state.number ?? ""}</span>
        {(readOnly || state.amending) && <StatusPill status={state.status} />}
        <span className="text-[11px] text-faint">
          {state.save === "saving" ? "Saving…" : state.save === "saved" ? (state.amending ? "Saved — same quote, same number" : "Saved") : ""}
        </span>
        {/* Delete stays draft-only: discarding an issued quote is refused
            server-side, so amending must not offer it. */}
        {state.status === "draft" && state.docId && <DeleteDraftButton documentId={state.docId} docType={state.docType} />}
        <div className="flex-1" />
        <button
          onClick={() => setPreviewChoice(!showPreview)}
          title={showPreview ? "Hide preview" : "Show preview"}
          aria-pressed={showPreview}
          className="flex h-[38px] items-center gap-1.5 rounded-[10px] border border-line-2 bg-card px-3 text-[12.5px] font-semibold text-body hover:border-brand"
        >
          {showPreview ? <PanelRightClose size={16} /> : <PanelRightOpen size={16} />}
          {showPreview ? (
            <>
              <span className="lg:hidden">Edit</span>
              <span className="hidden lg:inline">Hide preview</span>
            </>
          ) : (
            "Preview"
          )}
        </button>
        {/* A quotation is sent BEFORE it is agreed — the customer has to read the price
            to accept it. Sending issues the draft on the way out, so this sits beside
            Issue rather than behind it, and it is the SAME element from draft through
            issued: swapping in the read-only bar below would tear the send sheet down
            in the middle of its "sent ✓". The save is flushed first — the autosave
            debounce means the newest line may not have reached the server yet. */}
        {state.docType === "quote" && state.docId && (!readOnly || state.number) && (
          !readOnly && discountBlockReason ? (
            // Sending a draft quote issues it on the way out (same path as the Issue
            // button), so it hits the same DB refusal — block it here instead.
            <span
              title={discountBlockReason}
              className="flex h-[38px] items-center gap-1.5 rounded-[10px] border border-line-2 bg-card px-3 text-[12.5px] font-semibold text-faint"
            >
              Can&rsquo;t send — {discountBlockReason}
            </span>
          ) : (
            <DocumentShareBar
              documentId={state.docId}
              number={state.number}
              // The address first: sending a draft quotation issues it, which freezes the
              // customer's address onto it — one still mid-save would be left off.
              onBeforeSend={async () => (await saveAddress()) && !!(await doSave())}
              onSent={(issued) => {
                if (!issued) return;
                if ((issued.parts ?? 1) > 1 && state.docId) {
                  router.push(`/sales/${state.docId}`);
                  return;
                }
                dispatch({ type: "issued", number: issued.number, status: issued.status });
                router.refresh();
              }}
              // Issued, then the delivery failed: the builder must stop autosaving a draft the
              // server has frozen (and, for a two-company quote, already split) — saving it would
              // write the whole cart back over the first company's quote. The dialog keeps the error.
              onIssued={(issued) => {
                dispatch({ type: "issued", number: issued.number, status: issued.status });
                router.refresh();
              }}
            />
          )
        )}
        {/* The disabled Issue button below explains the ceiling; this is the way
            out of it — an owner's PIN, checked server-side, without signing the
            cashier out or anyone becoming an owner. Also clears the quote-send
            block above, since both read the same discountBlockReason. */}
        {!readOnly && !perCompany && allowance.overCeiling && (
          <button
            onClick={() => void askOwner()}
            disabled={askOwnerBusy}
            title="An owner's PIN can approve this discount for this document"
            className="flex h-[38px] items-center gap-1.5 rounded-[10px] border border-line-2 bg-card px-3 text-[12.5px] font-semibold text-link hover:border-brand disabled:opacity-60"
          >
            <KeyRound size={15} /> {askOwnerBusy ? "Saving…" : "Ask the owner"}
          </button>
        )}
        {!readOnly && state.status === "draft" && (
          <button
            onClick={onIssue}
            disabled={busy || !!discountBlockReason}
            title={discountBlockReason ?? undefined}
            className="grad-brand shadow-brand flex h-[38px] items-center gap-2 rounded-[10px] px-[18px] font-display text-[13px] font-extrabold text-white disabled:opacity-60"
          >
            {busy ? "Working…" : spanning ? `Issue ${parts.length} ${state.docType}s` : `Issue ${state.docType}`}
            <ArrowRight size={16} />
          </button>
        )}
        {/* Quotes are served by the bar above, from draft onwards. */}
        {readOnly && state.docType !== "quote" && state.docId && state.number && (
          <DocumentShareBar
            documentId={state.docId}
            number={state.number}
            defaultEmail={customer?.email ?? null}
            defaultPhone={customer?.phone ?? null}
          />
        )}
        {/* Nothing to share: a void quote never got a number. */}
        {readOnly && state.docId && !state.number && (
          <a href={`/print/doc/${state.docId}`} target="_blank" rel="noreferrer" className="flex h-[38px] items-center gap-1.5 rounded-[10px] border border-line-2 bg-card px-3 text-[13px] font-semibold text-body">
            <FileDown size={15} /> Print / PDF
          </a>
        )}
        {(readOnly || state.amending) && state.docType === "quote" && (
          <button onClick={onConvert} disabled={busy} className="grad-brand shadow-brand flex h-[38px] items-center justify-center rounded-[10px] px-4 font-display text-[13px] font-extrabold text-white disabled:opacity-60">
            Convert to invoice
          </button>
        )}
        {readOnly && state.docType === "invoice" && state.docId && (
          <Link href={`/sales/${state.docId}`} className="grad-brand shadow-brand flex h-[38px] items-center rounded-[10px] px-4 font-display text-[13px] font-extrabold text-white">
            Record payment
          </Link>
        )}
      </div>

      {state.saveError && <div className="border-b border-[rgba(214,59,80,.3)] bg-[rgba(214,59,80,.08)] px-[22px] py-2 text-[13px] text-rose">{state.saveError}</div>}

      <div className={`grid min-h-0 flex-1 grid-cols-1 ${showPreview ? "lg:grid-cols-2" : ""}`}>
        {/* CONTROLS */}
        <div className={`${showPreview ? "hidden lg:flex" : "flex"} flex-col gap-4 overflow-y-auto p-4 md:p-[22px]`}>
          {/* doc type + bill to */}
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div>
              <div className={`${label} mb-2.5`}>Document type</div>
              <div className="flex gap-0 rounded-[11px] border border-line-2 bg-sub p-1">
                {(["invoice", "quote"] as const).map((t) => (
                  <button
                    key={t}
                    // Type is frozen once issued (the server refuses the flip) —
                    // amending edits the lines, never what the document is.
                    onClick={() => !readOnly && !state.amending && dispatch({ type: "setDocType", docType: t })}
                    className={`inline-flex h-[38px] flex-1 items-center justify-center rounded-lg text-[13px] font-bold capitalize ${state.docType === t ? "bg-card text-ink shadow-sm" : "text-muted"}`}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <div className={`${label} mb-2.5`}>Bill to</div>
              {customer ? (
                <>
                  <div className="flex h-11 items-center gap-2 rounded-[11px] border border-link bg-[rgba(43,140,255,0.08)] px-3.5">
                    <span className="flex-1 truncate text-[13.5px] font-semibold text-link">{customer.name}</span>
                    {/* The customer is frozen once issued (the server refuses the
                        re-point) — amending edits what they were quoted, not who. */}
                    {!structLocked && (
                      <button
                        onClick={() => { dispatch({ type: "setCustomer", customerId: null }); setCustQuery(""); }}
                        title="Change customer"
                        className="grid size-6 place-items-center rounded-[7px] text-link hover:bg-[rgba(43,140,255,0.16)]"
                      >
                        <X size={14} strokeWidth={2.6} />
                      </button>
                    )}
                  </div>
                  {/* The customer's address, printed under their name in the "For" box. It is
                      theirs rather than this document's: editing it here updates their record.
                      Frozen with the customer once issued — the document carries the address
                      it was issued with, so a later edit belongs in Contacts. */}
                  <input
                    aria-label="Customer address"
                    value={billAddress}
                    onChange={(e) => {
                      const v = e.target.value;
                      setAddrTyped((m) => ({ ...m, [customer.id]: v }));
                      setAddrSave(null);
                    }}
                    onBlur={() => void saveAddress()}
                    onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
                    disabled={structLocked}
                    placeholder={structLocked ? "No address on file" : "Address — street, town"}
                    className={`${inputCls} mt-2`}
                  />
                  {!structLocked && (
                    <p className={`mt-1.5 text-[11px] ${addrStatus === "error" ? "font-semibold text-rose" : "text-faint"}`}>
                      {addrStatus === "saving" ? "Saving address…"
                        : addrStatus === "saved" ? (billAddress.trim() ? `Saved to ${customer.name} — prints on this ${state.docType}.` : `Address removed from ${customer.name}.`)
                        : addrStatus === "error" ? `Couldn't save the address: ${addrSave?.error}`
                        : `Prints under the name on the ${state.docType}. Saved to ${customer.name} for next time.`}
                    </p>
                  )}
                </>
              ) : (
                <>
                  <div className="flex gap-2">
                    <div className="relative flex-1">
                      <Search size={16} className="absolute left-3.5 top-3.5 text-faint" />
                      <input
                        value={custQuery}
                        onChange={(e) => setCustQuery(e.target.value)}
                        disabled={structLocked}
                        placeholder="Search customer by name…"
                        className={`${inputCls} pl-[38px]`}
                      />
                    </div>
                    {!structLocked && (
                      <NewCustomerButton
                        defaultName={custQuery}
                        onCreated={(c) => {
                          setCreatedCustomers((cs) => [c, ...cs]);
                          dispatch({ type: "setCustomer", customerId: c.id });
                          setCustQuery("");
                        }}
                      />
                    )}
                  </div>
                  {custQuery && (
                    <div className="mt-2 flex flex-col gap-1.5">
                      {custFiltered.map((c) => (
                        <button
                          key={c.id}
                          onClick={() => { dispatch({ type: "setCustomer", customerId: c.id }); setCustQuery(""); }}
                          className="flex items-center gap-2.5 rounded-[10px] border border-line bg-sub px-3 py-2.5 text-left hover:border-brand"
                        >
                          <span className="flex-1 text-[13px] font-semibold text-body">{c.name}</span>
                          <span className="grid size-6 place-items-center rounded-[7px] bg-[rgba(43,140,255,0.14)] text-link"><Plus size={14} strokeWidth={2.6} /></span>
                        </button>
                      ))}
                      {custFiltered.length === 0 && <div className="px-3 py-2 text-[12px] text-faint">No match — tap “New” to add “{custQuery}”.</div>}
                    </div>
                  )}
                </>
              )}
            </div>
          </div>

          {/* cars — one quotation can cover several of the customer's cars */}
          <div>
            <div className={`${label} mb-2.5`}>Cars{state.cars.length > 0 ? ` · ${state.cars.length}` : ""}</div>
            {!customer ? (
              <p className="text-[12.5px] text-faint">Pick a customer first — their cars list here to tick onto this {state.docType}.</p>
            ) : readOnly ? (
              state.cars.length === 0 ? (
                <p className="text-[12.5px] text-faint">No car recorded on this {state.docType}.</p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {state.cars.map((c) => (
                    <span key={c.id} className="num inline-flex items-center gap-1.5 rounded-[8px] border border-line-2 bg-sub px-2.5 py-1 text-[12px] font-bold text-body">
                      {c.plate || c.label}
                    </span>
                  ))}
                </div>
              )
            ) : (
              <>
                {customerVehicles.length === 0 ? (
                  <p className="mb-2 text-[12.5px] text-faint">No cars on file for {customer.name} yet — add the first below.</p>
                ) : (
                  <div className="mb-2 flex flex-col gap-1.5">
                    {customerVehicles.map((v) => {
                      const ticked = state.cars.some((c) => c.id === v.id);
                      return (
                        <button
                          key={v.id}
                          onClick={() => (ticked ? dispatch({ type: "removeCar", id: v.id }) : dispatch({ type: "addCar", car: toBuilderCar(v) }))}
                          aria-pressed={ticked}
                          title={ticked ? "Untick — its charges move to No car" : "Tick onto this document"}
                          className={`flex items-center gap-2.5 rounded-[10px] border px-3 py-2 text-left ${ticked ? "border-link bg-[rgba(43,140,255,0.08)]" : "border-line bg-sub hover:border-brand"}`}
                        >
                          <span className="num rounded-[6px] border border-line-2 bg-card px-2 py-0.5 text-[12px] font-bold text-ink">{v.plate}</span>
                          <span className="flex-1 truncate text-[13px] font-medium text-body">{[v.make, v.model].filter(Boolean).join(" ") || "Vehicle"}</span>
                          {ticked && <Check size={15} className="ml-auto shrink-0 text-link" strokeWidth={2.8} />}
                        </button>
                      );
                    })}
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  <input value={newPlate} onChange={(e) => setNewPlate(e.target.value)} placeholder="Plate — e.g. 2211 MR 23" className="h-9 min-w-[150px] flex-1 rounded-[9px] border border-line-2 bg-sub px-2.5 text-[13px] font-semibold text-ink outline-none placeholder:font-medium placeholder:text-faint focus:border-brand" />
                  <input value={newMake} onChange={(e) => setNewMake(e.target.value)} placeholder="Make (optional)" className="h-9 w-[130px] rounded-[9px] border border-line-2 bg-sub px-2.5 text-[13px] text-ink outline-none placeholder:text-faint focus:border-brand" />
                  <button onClick={addNewCar} disabled={!newPlate.trim() || vehBusy} className="inline-flex h-9 items-center gap-1.5 rounded-[9px] border border-line-2 bg-card px-3 text-[13px] font-bold text-body hover:border-brand disabled:opacity-50">
                    <Plus size={14} strokeWidth={2.6} /> {vehBusy ? "Adding…" : "New car"}
                  </button>
                </div>
                {vehError && <p className="mt-1.5 text-[12px] font-semibold text-rose">{vehError}</p>}
              </>
            )}
          </div>

          {/* line items */}
          <div className="border-t border-line pt-4">
            <div className={`${label} mb-2.5`}>Line items</div>
            {!readOnly && (
              <>
                <div
                  className="relative mb-3.5"
                  onBlur={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setCatOpen(false);
                  }}
                >
                  <div className="relative mb-2">
                    <Search size={16} className="pointer-events-none absolute left-3.5 top-3.5 text-faint" />
                    <input
                      ref={catInputRef}
                      value={catQuery}
                      role="combobox"
                      aria-label="Search catalogue"
                      aria-autocomplete="list"
                      aria-expanded={catOpen}
                      aria-controls={catOpen ? "builder-catalogue-results" : undefined}
                      aria-activedescendant={
                        catOpen && activeCatalogueIndex >= 0
                          ? `builder-catalogue-option-${filtered[activeCatalogueIndex].id}`
                          : undefined
                      }
                      autoComplete="off"
                      spellCheck={false}
                      onFocus={() => {
                        setCatOpen(true);
                        setCatActive(0);
                      }}
                      onClick={() => setCatOpen(true)}
                      onChange={(e) => {
                        setCatQuery(e.target.value);
                        setCatActive(0);
                        setCatOpen(true);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Escape") {
                          setCatOpen(false);
                          return;
                        }
                        if (!catOpen || filtered.length === 0) return;
                        if (e.key === "ArrowDown") {
                          e.preventDefault();
                          setCatActive((active) => {
                            const next = Math.min(active + 1, filtered.length - 1);
                            requestAnimationFrame(() =>
                              document.getElementById(`builder-catalogue-option-${filtered[next].id}`)
                                ?.scrollIntoView({ block: "nearest" }),
                            );
                            return next;
                          });
                        } else if (e.key === "ArrowUp") {
                          e.preventDefault();
                          setCatActive((active) => {
                            const next = Math.max(active - 1, 0);
                            requestAnimationFrame(() =>
                              document.getElementById(`builder-catalogue-option-${filtered[next].id}`)
                                ?.scrollIntoView({ block: "nearest" }),
                            );
                            return next;
                          });
                        } else if (e.key === "Enter") {
                          e.preventDefault();
                          addCatalogueProduct(filtered[activeCatalogueIndex]);
                        }
                      }}
                      placeholder={`Search ${catalogueMatches.length > 100 ? `${catalogueMatches.length} ` : ""}services and products…`}
                      className={`${inputCls} pl-[38px] pr-10`}
                    />
                    {catQuery && (
                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => {
                          setCatQuery("");
                          setCatActive(0);
                          setCatOpen(true);
                        }}
                        className="absolute right-3 top-1/2 grid size-5 -translate-y-1/2 place-items-center rounded-[5px] text-faint hover:bg-sub hover:text-body"
                        aria-label="Clear catalogue search"
                      >
                        <X size={14} strokeWidth={2.4} />
                      </button>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    {([["all", "All"], ["service", "Services"], ["product", "Products"]] as const).map(([k, label]) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() => {
                          setCatKind(k);
                          setCatActive(0);
                          setCatOpen(true);
                          catInputRef.current?.focus();
                        }}
                        className={`h-7 rounded-[8px] px-2.5 text-[11.5px] font-bold ${catKind === k ? "grad-brand text-white" : "border border-line-2 bg-sub text-body hover:border-brand"}`}
                      >
                        {label}
                      </button>
                    ))}
                    <span className="ml-auto text-[11px] text-faint">
                      {ctx.products.filter((p) => catKind === "all" || p.kind === catKind).length} in catalogue
                    </span>
                  </div>
                  {catOpen && (
                    <div
                      id="builder-catalogue-results"
                      role="listbox"
                      aria-label="Catalogue results"
                      className="absolute left-0 right-0 top-full z-30 mt-2 overflow-hidden rounded-[12px] border border-line-2 bg-card p-1.5 shadow-[0_16px_40px_rgba(15,23,32,0.18)]"
                    >
                      {filtered.length > 0 ? (
                        <>
                          <div className="max-h-72 overflow-y-auto">
                            {filtered.map((p, index) => (
                              <button
                                key={p.id}
                                id={`builder-catalogue-option-${p.id}`}
                                type="button"
                                role="option"
                                aria-selected={index === activeCatalogueIndex}
                                onMouseEnter={() => setCatActive(index)}
                                onMouseDown={(e) => e.preventDefault()}
                                onClick={() => addCatalogueProduct(p)}
                                className={`flex w-full items-center gap-2.5 rounded-[9px] px-2.5 py-2.5 text-left ${
                                  index === activeCatalogueIndex
                                    ? "bg-[rgba(43,140,255,0.10)] ring-1 ring-[rgba(43,140,255,0.22)]"
                                    : "hover:bg-sub"
                                }`}
                              >
                                {p.photoUrl ? (
                                  // eslint-disable-next-line @next/next/no-img-element
                                  <img src={p.photoUrl} alt="" className="size-8 shrink-0 rounded-[7px] object-cover" />
                                ) : (
                                  <span className="grid size-8 shrink-0 place-items-center rounded-[7px] bg-sub text-faint">
                                    <Plus size={14} />
                                  </span>
                                )}
                                <span className="w-14 shrink-0 text-[9px] font-bold uppercase tracking-wide text-link">{p.kind}</span>
                                <span className="min-w-0 flex-1">
                                  <span className="block truncate text-[13px] font-semibold text-body">{p.name}</span>
                                  {attrLabel(p) && <span className="block truncate text-[11px] font-semibold text-muted">{attrLabel(p)}</span>}
                                </span>
                                <span className="num shrink-0 text-[12.5px] font-bold text-muted">
                                  {formatMUR(shelfCents(p.unitCents, p.vatRatePct, ctx.pricesInclVat, p.priceIncludesVat))}
                                </span>
                                <span className="grid size-6 shrink-0 place-items-center rounded-[7px] bg-[rgba(43,140,255,0.14)] text-link">
                                  <Plus size={14} strokeWidth={2.6} />
                                </span>
                              </button>
                            ))}
                          </div>
                          <div className="flex items-center justify-between border-t border-line px-2.5 py-2 text-[10.5px] text-faint">
                            <span>↑↓ choose · Enter add</span>
                            <span>
                              {filtered.length} of {catalogueMatches.length}
                              {catalogueMatches.length > CATALOGUE_PICKER_LIMIT ? " — keep typing to narrow" : ""}
                            </span>
                          </div>
                        </>
                      ) : (
                        <div className="px-3 py-7 text-center text-[12.5px] text-faint">
                          No {catQuery.trim() ? `match for “${catQuery.trim()}”` : `${catKind === "all" ? "items" : catKind + "s"} in the catalogue`}.
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <div className="mb-3.5 flex flex-wrap gap-2 rounded-[11px] border border-dashed border-line-2 bg-sub p-2.5">
                  <input value={adName} onChange={(e) => setAdName(e.target.value)} placeholder="Type an ad-hoc line — e.g. Headlight restoration" className="h-[42px] min-w-[180px] flex-1 rounded-[9px] border border-line-2 bg-sub px-3 text-[13px] font-medium text-ink outline-none placeholder:text-faint" />
                  <div className="relative w-[120px]">
                    <span className="num absolute left-3 top-3 text-[13px] text-faint">Rs</span>
                    <input value={adPrice} onChange={(e) => setAdPrice(e.target.value)} inputMode="numeric" placeholder="0" className="num h-[42px] w-full rounded-[9px] border border-line-2 bg-sub pl-9 pr-3 text-[13px] font-semibold text-ink outline-none" />
                  </div>
                  {/* Work or goods. A catalogue line is answered by its product; a line
                      typed by hand has nothing to ask, and the answer is what decides
                      whether accepting the quote puts the car on the jobs board. */}
                  <div className="flex h-[42px] items-center gap-0 rounded-[9px] border border-line-2 bg-card p-1">
                    {(["service", "product"] as const).map((k) => (
                      <button
                        key={k}
                        type="button"
                        aria-pressed={adKind === k}
                        onClick={() => setAdKind(k)}
                        title={k === "service" ? "Work on the car — an accepted quote can raise a job" : "Goods sold — no job of its own"}
                        className={`h-[34px] rounded-[7px] px-3 text-[12px] font-bold capitalize ${adKind === k ? "bg-brand-wash text-link" : "text-muted"}`}
                      >
                        {k}
                      </button>
                    ))}
                  </div>
                  {multiCompany && (
                    <select
                      value={adCompany || companyOf({ productId: null }) || ""}
                      onChange={(e) => setAdCompany(e.target.value)}
                      title="Which company bills this line"
                      aria-label="Billed by"
                      className="h-[42px] max-w-[200px] truncate rounded-[9px] border border-line-2 bg-card px-2.5 text-[12.5px] font-semibold text-body outline-none focus:border-brand"
                    >
                      {orderCompanies(ctx.companies).map((c) => (
                        <option key={c.id} value={c.id}>Billed by {c.name}{c.vatRegistered ? "" : " (no VAT)"}</option>
                      ))}
                    </select>
                  )}
                  <button onClick={addAdhoc} className="inline-flex h-[42px] items-center justify-center rounded-[9px] bg-band px-4 text-[13px] font-bold text-body">Add</button>
                </div>
              </>
            )}

            {state.lines.length === 0 ? (
              <div className="rounded-[11px] border border-dashed border-line-2 p-6 text-center text-[12.5px] font-semibold text-faint">No lines yet — add from the catalogue or type an ad-hoc line</div>
            ) : (
              <>
                {grouped && !readOnly && (
                  <div className="mb-2 flex flex-wrap gap-1.5" role="tablist" aria-label="Which car new lines belong to">
                    {state.cars.map((c) => {
                      const on = state.activeCarId === c.id;
                      return (
                        <button
                          key={c.id}
                          role="tab"
                          aria-selected={on}
                          title="New lines land here"
                          onClick={() => dispatch({ type: "setActiveCar", id: c.id })}
                          className={`num h-8 rounded-[9px] border px-3 text-[12.5px] font-bold ${on ? "border-link bg-[rgba(43,140,255,0.12)] text-link" : "border-line-2 bg-card text-muted hover:text-body"}`}
                        >
                          {c.plate || c.label}
                        </button>
                      );
                    })}
                    <button
                      role="tab"
                      aria-selected={state.activeCarId === null}
                      title="Counter goods and fees — printed unheaded at the end"
                      onClick={() => dispatch({ type: "setActiveCar", id: null })}
                      className={`h-8 rounded-[9px] border px-3 text-[12.5px] font-bold ${state.activeCarId === null ? "border-link bg-[rgba(43,140,255,0.12)] text-link" : "border-line-2 bg-card text-muted hover:text-body"}`}
                    >
                      No car
                    </button>
                  </div>
                )}
              <div className="flex flex-col gap-2">
                {ordered.map((l, li) => {
                  const lt = computeLineTotals({ qty: l.qty, unitCents: l.unitCents, discountPct: l.discountPct, discountKind: l.discountKind, discountAmountCents: l.discountAmountCents, vatRatePct: l.vatRatePct, priceInclusive: l.priceInclusive });
                  const net = lt.exclCents;
                  const descOpen = openDesc === l.key;
                  const summary = l.rich ? richToPlainText(l.rich) : l.description;
                  // What this line's own discount control may give away — the database's
                  // app.document_discount_limits computes the same ceiling from the product join.
                  const lineDiscountDisabled = l.discountPolicy === "none";
                  const linePctMax = l.discountPolicy === "carwash" ? ctx.posRules.carwashPct : 100;
                  const lineAmtMax = l.discountPolicy === "carwash"
                    ? lineAllowanceCents({ qty: l.qty, unitCents: l.unitCents, vatRatePct: l.vatRatePct, policy: l.discountPolicy, discountKind: l.discountKind, discountPct: l.discountPct, discountAmountCents: l.discountAmountCents, priceInclusive: l.priceInclusive }, ctx.posRules.carwashPct)
                    : Infinity;
                  // A plate band before the first charge of each car — the same
                  // transitions the printed A4 draws its headings on.
                  const gk = groupKeyOf(l);
                  const showHead = grouped && (li === 0 || groupKeyOf(ordered[li - 1]) !== gk);
                  const headCar = gk ? state.cars.find((c) => c.id === gk) : undefined;
                  return (
                    <Fragment key={l.key}>
                    {showHead && (
                      <CarSectionHead
                        plate={headCar?.plate ?? null}
                        label={headCar ? `${headCar.label}` : "No car — counter items"}
                        subtotal={formatMUR(subtotalByCar.get(gk) ?? 0)}
                      />
                    )}
                    <div className="rounded-[11px] border border-line bg-card">
                    <div className="flex flex-wrap items-center gap-2.5 px-3 py-2.5">
                      {!readOnly && (
                        /* The rail sits BESIDE the row, not as icons on top of the
                           content — Refrens hides these behind a hover on the row
                           itself, which is unfindable on a tablet. */
                        <div className="flex shrink-0 flex-col gap-px" title="Move this line">
                          <button
                            onClick={() => dispatch({ type: "moveLine", key: l.key, by: -1 })}
                            disabled={li === 0}
                            aria-label="Move line up"
                            className="grid h-3.5 w-5 place-items-center rounded-t-[5px] border border-line-2 text-faint hover:text-ink disabled:opacity-30"
                          >
                            <ChevronUp size={11} />
                          </button>
                          <button
                            onClick={() => dispatch({ type: "moveLine", key: l.key, by: 1 })}
                            disabled={li === state.lines.length - 1}
                            aria-label="Move line down"
                            className="grid h-3.5 w-5 place-items-center rounded-b-[5px] border border-line-2 text-faint hover:text-ink disabled:opacity-30"
                          >
                            <ChevronDown size={11} />
                          </button>
                        </div>
                      )}
                      <div className="min-w-0 flex-1 basis-full overflow-hidden sm:min-w-[180px] sm:basis-[180px]">
                        <div className="truncate text-[13px] font-semibold text-ink">{l.title || "—"}</div>
                        {l.productId === null && <span className="text-[8.5px] font-bold tracking-[0.1em] text-[#6a55d6]">AD-HOC</span>}
                        {multiCompany && (() => {
                          const co = companyById.get(companyOf(l) ?? "");
                          // A typed line is billed by whichever company was picked — switchable here.
                          if (l.productId === null && !readOnly) {
                            return (
                              <select
                                value={co?.id ?? ""}
                                onChange={(e) => {
                                  const to = e.target.value || null;
                                  dispatch({ type: "patchLine", key: l.key, patch: moveLineToCompany(l, to, companyById.get(to ?? "")?.vatRegistered !== false) });
                                }}
                                title="Which company bills this line"
                                aria-label={`Company billing ${l.title || "line"}`}
                                className="mt-1 h-7 max-w-[170px] truncate rounded-[7px] border border-line-2 bg-sub px-1.5 text-[11px] font-semibold text-body outline-none focus:border-brand"
                              >
                                {orderCompanies(ctx.companies).map((c) => (
                                  <option key={c.id} value={c.id}>{c.name}{c.vatRegistered ? "" : " · no VAT"}</option>
                                ))}
                              </select>
                            );
                          }
                          return co ? (
                            <div className="mt-1 max-w-[150px] overflow-hidden">
                              <CompanyChip name={co.name} index={companyIndex.get(co.id) ?? 0} />
                            </div>
                          ) : null;
                        })()}
                        {!descOpen && summary && (
                          <div className="truncate text-[11px] text-faint" title={summary}>{summary.replace(/\n/g, " · ")}</div>
                        )}
                      </div>
                      {grouped && !readOnly && (
                        <select
                          value={groupKeyOf(l)}
                          onChange={(e) => dispatch({ type: "patchLine", key: l.key, patch: { vehicleId: e.target.value || null } })}
                          title="Which car this charge is for"
                          aria-label={`Car for ${l.title || "line"}`}
                          className="h-7 max-w-[122px] shrink-0 truncate rounded-[7px] border border-line-2 bg-sub px-1.5 text-[11px] font-semibold text-body outline-none focus:border-brand"
                        >
                          <option value="">No car</option>
                          {state.cars.map((c) => (
                            <option key={c.id} value={c.id}>{c.plate || c.label}</option>
                          ))}
                        </select>
                      )}
                      {/* Incl. VAT → + VAT → No VAT: what the typed rate means (nextLineVat). */}
                      {(() => {
                        // A company that is not VAT-registered charges none on any line — the
                        // database forces the rate to 0, so the toggle would only mislead.
                        const co = multiCompany ? companyById.get(companyOf(l) ?? "") : undefined;
                        if (co && !co.vatRegistered) {
                          return (
                            <span title={`${co.name} is not VAT registered`} className="flex h-7 shrink-0 items-center whitespace-nowrap rounded-[7px] bg-shade/[0.06] px-2.5 text-[10.5px] font-bold text-faint">
                              No VAT
                            </span>
                          );
                        }
                        const mode = lineVatMode(l);
                        return (
                          <button
                            onClick={() => !readOnly && dispatch({ type: "patchLine", key: l.key, patch: nextLineVat(l) })}
                            title={mode === "incl" ? "The price already includes VAT — click to add VAT on top" : mode === "plus" ? "VAT is added on top of the price — click to make this line VAT-free" : "No VAT on this line — click if the price includes VAT"}
                            className={`h-7 shrink-0 whitespace-nowrap rounded-[7px] px-2.5 text-[10.5px] font-bold ${mode === "incl" ? "bg-[rgba(43,140,255,0.14)] text-link" : mode === "plus" ? "bg-amber/15 text-amber-ink" : "bg-shade/[0.06] text-faint"}`}
                          >
                            {mode === "incl" ? "Incl. VAT" : mode === "plus" ? "+ VAT" : "No VAT"}
                          </button>
                        );
                      })()}
                      {!readOnly && (
                        <div
                          className={`flex shrink-0 items-center rounded-[7px] border border-line-2 bg-sub ${lineDiscountDisabled ? "opacity-50" : ""}`}
                          title={lineDiscountDisabled ? "This service is not discounted — ask the owner" : "Line discount (% or Rs off)"}
                        >
                          <button
                            disabled={lineDiscountDisabled}
                            onClick={() => dispatch({ type: "patchLine", key: l.key, patch: { discountKind: l.discountKind === "amount" ? "percent" : "amount", discountPct: 0, discountAmountCents: 0 } })}
                            className="grid h-7 w-6 place-items-center text-[10px] font-bold text-faint disabled:cursor-not-allowed"
                          >
                            {l.discountKind === "amount" ? "Rs" : "%"}
                          </button>
                          <input
                            disabled={lineDiscountDisabled}
                            value={l.discountKind === "amount" ? (l.discountAmountCents ? String(l.discountAmountCents / 100) : "") : (l.discountPct || "")}
                            onChange={(e) =>
                              l.discountKind === "amount"
                                ? dispatch({ type: "patchLine", key: l.key, patch: { discountAmountCents: Math.min(lineAmtMax, Math.max(0, parseMoneyInput(e.target.value) ?? 0)) } })
                                : dispatch({ type: "patchLine", key: l.key, patch: { discountPct: Math.min(linePctMax, Math.max(0, parseFloat(e.target.value) || 0)) } })
                            }
                            inputMode="decimal"
                            placeholder="disc"
                            className="h-7 w-11 bg-transparent pr-1.5 text-right text-[11px] text-body outline-none placeholder:text-faint disabled:cursor-not-allowed"
                          />
                        </div>
                      )}
                      {!readOnly && (
                        /* The one box that keeps the SHELF figure: type what the customer pays, and the
                           typed text is never derived back from unitCents (gross→net→gross is not an
                           identity — ~13% of values land a cent out, so a round-trip rewrote the field
                           under the cursor and saved a mangled rate). The line amount and the printed
                           document state the ex-VAT price; this box is entry, not presentation. */
                        <div className="relative w-[96px] shrink-0" title={l.priceInclusive ? "Unit rate (incl. VAT)" : "Unit rate (excl. VAT)"}>
                          <span className="num absolute left-2 top-1/2 -translate-y-1/2 text-[11px] text-faint">Rs</span>
                          <MoneyField
                            // Gross in, net stored — ONE WAY. The typed text is never derived back
                            // from unitCents (see MoneyField), so the conversion cannot round a
                            // price out from under the person entering it. The tablet's quote box
                            // takes gross too; this box used to take net, so the same typed 1500
                            // billed Rs 1,725.00 here and Rs 1,500.00 there.
                            syncKey={l.productId ?? l.key}
                            // The box always shows the stored unit verbatim; the line's VAT button says
                            // what it means (ON = incl. VAT, the ledger extracts it per
                            // 20260812000020; OFF = ex-VAT, VAT added on top). Typing never converts,
                            // so no rounding can move the figure, and toggling VAT keeps it as typed.
                            cents={l.unitCents}
                            onCents={(c) => dispatch({ type: "patchLine", key: l.key, patch: { unitCents: c } })}
                            placeholder="rate"
                            className="num h-7 w-full rounded-[7px] border border-line-2 bg-sub pl-6 pr-2 text-right text-[12px] font-semibold text-ink outline-none placeholder:text-faint focus:border-brand"
                          />
                        </div>
                      )}
                      {!readOnly && (
                        <div className="flex shrink-0 items-center gap-1.5">
                          <button onClick={() => dispatch({ type: "patchLine", key: l.key, patch: { qty: Math.max(1, l.qty - 1) } })} className="grid size-[26px] place-items-center rounded-[7px] border border-line-2 bg-band text-[14px] font-bold text-body">−</button>
                          <span className="num min-w-4 text-center text-[13px] font-bold text-ink">{l.qty}</span>
                          <button onClick={() => dispatch({ type: "patchLine", key: l.key, patch: { qty: l.qty + 1 } })} className="grid size-[26px] place-items-center rounded-[7px] border border-line-2 bg-band text-[14px] font-bold text-body">+</button>
                          <input
                            value={l.unitLabel}
                            onChange={(e) => dispatch({ type: "patchLine", key: l.key, patch: { unitLabel: e.target.value.slice(0, 24) } })}
                            placeholder="unit"
                            title={'Unit shown beside the quantity — "panels", "hrs". Leave blank for none.'}
                            className="h-7 w-[58px] rounded-[7px] border border-line-2 bg-sub px-2 text-[11.5px] text-ink outline-none placeholder:text-faint focus:border-brand"
                          />
                        </div>
                      )}
                      {readOnly && l.unitLabel && <span className="text-[12px] text-muted">{l.unitLabel}</span>}
                      {/* The line amount is the ledger's ex-VAT figure (owner decision, 2026-08-14):
                          the price shows without VAT, the footer's VAT row carries the tax, and the
                          TOTAL still lands on the typed gross. The rate box above keeps the typed
                          shelf figure — that is entry, not presentation. */}
                      <span className="num min-w-[78px] shrink-0 text-right text-[13px] font-bold text-ink">{formatMUR(net)}</span>
                      {!readOnly && (
                        <>
                          <button
                            onClick={() => setOpenDesc(descOpen ? null : l.key)}
                            aria-expanded={descOpen}
                            title={summary ? "Edit this line's description" : "Add a description to this line"}
                            className={`grid size-[26px] shrink-0 place-items-center rounded-[7px] border ${descOpen || summary ? "border-brand bg-[rgba(43,140,255,0.12)] text-link" : "border-line-2 bg-sub text-faint hover:text-body"}`}
                          >
                            <AlignLeft size={13} />
                          </button>
                          <button
                            onClick={() => dispatch({ type: "duplicateLine", key: l.key })}
                            title="Duplicate this line"
                            aria-label="Duplicate line"
                            className="grid size-[26px] shrink-0 place-items-center rounded-[7px] border border-line-2 bg-sub text-faint hover:text-body"
                          >
                            <Copy size={13} />
                          </button>
                          <button onClick={() => dispatch({ type: "removeLine", key: l.key })} aria-label="Remove line" className="grid size-[26px] shrink-0 place-items-center rounded-[7px] bg-[rgba(255,84,104,0.12)] text-rose"><X size={13} strokeWidth={2.6} /></button>
                        </>
                      )}
                    </div>
                    {!readOnly && descOpen && (
                      <div className="px-3 pb-3">
                        <RichEditor
                          value={l.rich}
                          onChange={(doc) => dispatch({ type: "patchLine", key: l.key, patch: { rich: doc } })}
                          onClose={() => setOpenDesc(null)}
                        />
                        {!l.rich && l.description && (
                          <p className="mt-1.5 text-[11px] text-faint">
                            This line has an older plain-text description: &ldquo;{l.description}&rdquo;. Typing above replaces it.
                          </p>
                        )}
                      </div>
                    )}
                    </div>
                    </Fragment>
                  );
                })}
                {/* Picked cars with no charges yet keep their section, so a car on
                    the quote reads as on the quote before anything is typed. */}
                {emptyCars.map((c) => (
                  <div key={`empty-${c.id}`} className="flex flex-col gap-2">
                    <CarSectionHead plate={c.plate || null} label={c.label} subtotal={null} hint="No charges yet" />
                  </div>
                ))}
              </div>
              </>
            )}
          </div>

          {/* sections */}
          {!readOnly && (
            <div className="border-t border-line pt-4">
              <div className={`${label} mb-2.5`}>Sections</div>
              <div className="grid grid-cols-2 gap-2">
                {([["bankDetails", "Bank details"], ["terms", "Terms & conditions"], ["signature", "Signature line"]] as const).map(([k, lbl]) => {
                  const on = state.sectionConfig[k] ?? k !== "signature";
                  return (
                    <button key={k} onClick={() => dispatch({ type: "setSection", key: k, value: !on })} className="flex items-center gap-2.5 rounded-[10px] border border-line bg-card px-3 py-2.5 text-left">
                      <span className="relative h-[22px] w-[38px] shrink-0 rounded-full transition-colors" style={{ background: on ? "#2b8cff" : "#c9d2dc" }}>
                        <span className="absolute top-0.5 size-[18px] rounded-full bg-white transition-all" style={{ left: on ? "18px" : "2px" }} />
                      </span>
                      <span className="text-[12.5px] font-semibold text-body">{lbl}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* custom fields */}
          {!readOnly && (
            <div className="border-t border-line pt-4">
              <div className={`${label} mb-2.5`}>Custom fields</div>
              {ctx.customFieldDefs.length > 0 && (
                <select
                  value=""
                  onChange={(e) => {
                    const def = ctx.customFieldDefs.find((d) => d.label === e.target.value);
                    if (def) dispatch({ type: "addCustomField", field: { label: def.label, value: def.value } });
                  }}
                  className="mb-2.5 h-9 w-full rounded-[10px] border border-line-2 bg-sub px-2.5 text-[13px] font-medium text-body outline-none focus:border-brand"
                >
                  <option value="">+ Add a saved field…</option>
                  {ctx.customFieldDefs.map((d) => {
                    const used = state.customFields.some((f) => f.label.trim().toLowerCase() === d.label.trim().toLowerCase());
                    return (
                      <option key={d.label} value={d.label} disabled={used}>
                        {d.label}{used ? " · added" : ""}
                      </option>
                    );
                  })}
                </select>
              )}
              {state.customFields.length > 0 && (
                <div className="mb-2 flex flex-col gap-2">
                  {state.customFields.map((f, i) => (
                    <div key={i} className="flex items-center gap-2">
                      <input value={f.label} onChange={(e) => dispatch({ type: "patchCustomField", index: i, patch: { label: e.target.value } })} placeholder="Label — e.g. PO number" className="h-9 w-[42%] rounded-[9px] border border-line-2 bg-sub px-2.5 text-[13px] text-ink outline-none focus:border-brand" />
                      <input value={f.value} onChange={(e) => dispatch({ type: "patchCustomField", index: i, patch: { value: e.target.value } })} placeholder="Value" className="h-9 flex-1 rounded-[9px] border border-line-2 bg-sub px-2.5 text-[13px] text-ink outline-none focus:border-brand" />
                      <button onClick={() => dispatch({ type: "removeCustomField", index: i })} className="grid size-9 place-items-center rounded-[9px] text-faint hover:text-rose"><X size={15} /></button>
                    </div>
                  ))}
                </div>
              )}
              <button onClick={() => dispatch({ type: "addCustomField" })} className={btn("subtle")}>
                <Plus size={14} /> Add field
              </button>
              <p className="mt-1.5 text-[11px] text-faint">Extra label/value details shown in the document header. Save reusable ones in Settings → Templates to get one-click buttons here.</p>
            </div>
          )}

          {/* internal comment — back-office only, never printed on a receipt/PDF */}
          {(!readOnly || state.comment) && (
            <div className="border-t border-line pt-4">
              <div className={`${label} mb-2.5`}>Internal comment</div>
              {readOnly ? (
                <p className="whitespace-pre-wrap rounded-[11px] border border-line bg-sub px-3.5 py-2.5 text-[13px] text-body">{state.comment}</p>
              ) : (
                <>
                  <textarea
                    value={state.comment}
                    onChange={(e) => dispatch({ type: "setComment", comment: e.target.value })}
                    rows={2}
                    placeholder="A note for the shop — e.g. staff discount approved, collect Friday PM"
                    className="w-full resize-y rounded-[11px] border border-line-2 bg-sub px-3.5 py-2.5 text-[13px] font-medium text-ink outline-none placeholder:text-faint focus:border-brand"
                  />
                  <p className="mt-1.5 text-[11px] text-faint">Shown on the Sales list and the invoice screen. Never printed on the customer&rsquo;s receipt or invoice PDF.</p>
                </>
              )}
            </div>
          )}

          {mixedQuoteTogether && (
            <div className="flex gap-2.5 rounded-[12px] border border-[rgba(43,140,255,0.22)] bg-[rgba(43,140,255,0.08)] px-3.5 py-3">
              <span aria-hidden="true" className="grid size-5 flex-none place-items-center rounded-full border-[1.5px] border-link text-[12px] font-extrabold text-link">i</span>
              <span className="text-[12.5px] leading-[1.5] text-body">
                This visit stays on <b className="text-ink-strong">one quotation</b>, numbered by the main company. A later invoice still becomes one bill per company.
              </span>
            </div>
          )}

          {perCompany && (
            <>
              {spanning && <div className="flex gap-2.5 rounded-[12px] border border-[rgba(43,140,255,0.22)] bg-[rgba(43,140,255,0.08)] px-3.5 py-3">
                <span aria-hidden="true" className="grid size-5 flex-none place-items-center rounded-full border-[1.5px] border-link text-[12px] font-extrabold text-link">i</span>
                <span className="text-[12.5px] leading-[1.5] text-body">
                  These lines are sold by {parts.length === 2 ? "two" : parts.length} companies, so this becomes{" "}
                  <b className="text-ink-strong">{parts.length} {state.docType}s</b> when you issue or send it. Nothing to choose: each line goes to its company. Discounts are per {state.docType}
                  {state.docDiscountKind && state.docDiscountValue > 0 ? " — the whole-document discount is paused while it is split." : "."}
                </span>
              </div>}
              <CompanySplitPanel
                parts={parts}
                docType={state.docType}
                readOnly={readOnly}
                onDiscount={(companyId, discount) => dispatch({ type: "setCompanyDiscount", companyId, discount })}
                onAskOwner={(companyId) => void askOwner(companyId)}
              />
            </>
          )}

          {/* totals */}
          {!perCompany && (
          <div className="ml-auto w-64 border-t border-line pt-4 text-[13px]">
            {!readOnly && !mixedQuoteTogether && (
              <div className="mb-2 flex items-center gap-2">
                <span className="flex-1 text-muted">Discount (whole {state.docType})</span>
                <div className="flex items-center rounded-[8px] border border-line-2 bg-sub" title="Order discount (% or Rs off the total)">
                  <button
                    onClick={() => dispatch({ type: "setDocDiscount", kind: (state.docDiscountKind ?? "percent") === "amount" ? "percent" : "amount", value: 0 })}
                    className="grid h-8 w-7 place-items-center text-[11px] font-bold text-faint"
                  >
                    {state.docDiscountKind === "amount" ? "Rs" : "%"}
                  </button>
                  <input
                    value={state.docDiscountKind === "amount" ? (state.docDiscountValue ? String(state.docDiscountValue / 100) : "") : (state.docDiscountValue || "")}
                    onChange={(e) =>
                      (state.docDiscountKind ?? "percent") === "amount"
                        ? dispatch({ type: "setDocDiscount", kind: "amount", value: Math.max(0, parseMoneyInput(e.target.value) ?? 0) })
                        : dispatch({ type: "setDocDiscount", kind: "percent", value: Math.min(100, Math.max(0, parseFloat(e.target.value) || 0)) })
                    }
                    inputMode="decimal"
                    placeholder="0"
                    className="h-8 w-16 bg-transparent px-2 text-right text-[12.5px] text-body outline-none placeholder:text-faint"
                  />
                </div>
              </div>
            )}
            {!readOnly && allowance.actualCents > 0 && (
              <p className="mb-2 text-[11px] text-faint">
                Up to {formatMUR(allowance.ceilingCents)} may be discounted on this bill.
              </p>
            )}
            {!readOnly && allowance.reasonRequired && (
              <input
                value={state.docDiscountReason}
                onChange={(e) => dispatch({ type: "setDiscountReason", reason: e.target.value })}
                required
                placeholder="Why — e.g. regular customer, repeat wash"
                className="mb-2 h-9 w-full rounded-[9px] border border-line-2 bg-sub px-2.5 text-[12.5px] text-ink outline-none placeholder:text-faint focus:border-brand"
              />
            )}
            {!readOnly && discountBlockReason && (
              <p className="mb-2 text-[11px] font-semibold text-rose">{discountBlockReason}</p>
            )}
            <div className="flex justify-between py-1 text-muted"><span>Subtotal</span><span className="num text-ink">{formatMUR(subtotalShown)}</span></div>
            {discountShown > 0 && (
              <div className="flex justify-between py-1 text-amber-ink"><span>Discount</span><span className="num">−{formatMUR(discountShown)}</span></div>
            )}
            {multiCompany && state.lines.length > 0 && state.lines.every((l) => vatFreeLine(l)) ? (
              <div className="flex justify-between py-1 text-muted"><span>VAT</span><span className="text-[12px] font-bold text-body">VAT exempt</span></div>
            ) : (
              <div className="flex justify-between py-1 text-muted"><span>VAT (15%)</span><span className="num text-ink">{formatMUR(totals.vatCents)}</span></div>
            )}
            <div className="mt-1 flex justify-between rounded-[10px] bg-sub px-3 py-2 font-bold"><span className="text-ink">Total (MUR)</span><span className="num text-brand">{formatMUR(totals.totalCents)}</span></div>
          </div>
          )}
        </div>

        {/* PREVIEW */}
        {showPreview && (
          <div className="flex min-h-0 flex-col border-line bg-band lg:border-l">
            <div className="flex h-10 shrink-0 items-center gap-1 border-b border-line bg-sub px-3">
              <span className={`${spanning ? "" : "mr-auto "}text-[11px] font-bold uppercase tracking-[0.12em] text-faint`}>Preview</span>
              {spanning && (
                <div role="tablist" aria-label="Which quote to preview" className="ml-2 mr-auto flex min-w-0 rounded-full border border-line-2 bg-card p-0.5">
                  {parts.map((p) => {
                    const on = p.company.id === previewCompanyId;
                    return (
                      <button
                        key={p.company.id}
                        role="tab"
                        aria-selected={on}
                        onClick={() => setPreviewCo(p.company.id)}
                        className={`h-6 max-w-[140px] truncate rounded-full px-2.5 text-[11.5px] ${on ? "bg-band font-bold text-ink-strong" : "font-semibold text-muted hover:text-body"}`}
                      >
                        {p.company.name}
                      </button>
                    );
                  })}
                </div>
              )}
              <button onClick={() => zoomBy(-0.1)} title="Zoom out" className="grid size-7 place-items-center rounded-[8px] border border-line-2 bg-card text-body hover:border-brand">
                <ZoomOut size={15} />
              </button>
              <button onClick={resetZoom} title="Reset to 100%" className="num h-7 min-w-[48px] rounded-[8px] border border-line-2 bg-card px-1 text-[12px] font-bold text-body hover:border-brand">
                {Math.round(zoom * 100)}%
              </button>
              <button onClick={() => zoomBy(0.1)} title="Zoom in" className="grid size-7 place-items-center rounded-[8px] border border-line-2 bg-card text-body hover:border-brand">
                <ZoomIn size={15} />
              </button>
              <button
                onClick={fitWidth}
                title="Fit to width"
                className={`ml-0.5 grid size-7 place-items-center rounded-[8px] border bg-card hover:border-brand ${fitMode ? "border-brand text-brand" : "border-line-2 text-body"}`}
              >
                <Maximize2 size={14} />
              </button>
              {state.docId && (
                <a
                  href={`/print/doc/${state.docId}`}
                  target="_blank"
                  rel="noreferrer"
                  title="Open full page in a new tab"
                  className="ml-0.5 grid size-7 place-items-center rounded-[8px] border border-line-2 bg-card text-body hover:border-brand"
                >
                  <ExternalLink size={14} />
                </a>
              )}
            </div>
            <div ref={paneRef} className="min-h-0 flex-1 overflow-hidden">
              <iframe title="Preview" srcDoc={previewHtml} className="h-full w-full border-0" />
            </div>
          </div>
        )}
      </div>

      {overrideFor && (
        <OwnerOverrideDialog
          documentId={overrideFor.documentId}
          docType={state.docType}
          requestedCents={overrideFor.requestedCents}
          onClose={() => setOverrideFor(null)}
          onApproved={(cents) => {
            if (overrideFor.companyId) {
              setApprovedByCompany((m) => ({ ...m, [overrideFor.companyId!]: cents }));
            } else {
              setApprovedMaxCents(cents);
            }
            setOverrideFor(null);
          }}
        />
      )}
    </div>
  );
}
