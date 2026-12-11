"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Check, FileSearch, Layers, Loader2, ShieldCheck, TriangleAlert, X } from "lucide-react";
import { AnimatedFileUpload, type UploadFileItem } from "@/components/easyui/animated-file-upload";
import { StepRail } from "@/components/easyui-style/step-rail";
import { StatusPill } from "@/components/easyui-style/status-pill";
import { btn } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/browser";
import { formatMUR } from "@/lib/money";
import { cn } from "@/lib/utils";
import {
  createSupplierInvoiceScanAction,
  processSupplierInvoiceAction,
  type ScanSummary,
} from "./actions";

const MAX_FILE_SIZE = 15 * 1024 * 1024;
const ACCEPTED = "image/jpeg,image/png,image/webp,image/heic,image/heif,application/pdf";
/** How many bills are read at the same time when a pile is scanned. */
const BATCH_PARALLEL = 2;

interface StoredFile {
  name: string;
  path: string;
  mimeType: "image/jpeg" | "image/png" | "image/webp" | "image/heic" | "image/heif" | "application/pdf";
  size: number;
}

async function prepareImage(file: File): Promise<{ blob: Blob; extension: string; mimeType: StoredFile["mimeType"] }> {
  if (file.type === "application/pdf") {
    return { blob: file, extension: "pdf", mimeType: "application/pdf" };
  }
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas is not available on this device.");
    context.drawImage(bitmap, 0, 0, width, height);
    bitmap.close?.();
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (result) => (result ? resolve(result) : reject(new Error("Could not encode this photo."))),
        "image/jpeg",
        0.88,
      ),
    );
    return { blob, extension: "jpg", mimeType: "image/jpeg" };
  } catch (error) {
    const originalMime = file.type as StoredFile["mimeType"];
    if (originalMime === "image/heic" || originalMime === "image/heif") {
      return {
        blob: file,
        extension: originalMime === "image/heif" ? "heif" : "heic",
        mimeType: originalMime,
      };
    }
    throw error;
  }
}

type Mode = "one" | "many";

interface BatchEntry {
  key: string;
  name: string;
  state: "waiting" | "reading" | "done" | "error";
  scanId?: string;
  summary?: ScanSummary;
  error?: string;
}

const TIMELINE = [
  "Pages stored safely",
  "Reading the printed text",
  "Matching the supplier",
  "Matching lines to products",
  "Checking the maths",
] as const;

function timelineNotes(summary: ScanSummary | null, pageCount: number): string[] {
  if (!summary) return TIMELINE.map(() => "");
  const kind = summary.kind === "credit_note" ? "credit note" : "invoice";
  const unmatched = summary.lineCount - summary.matchedLines;
  const figures =
    summary.figures === "ok" || summary.figures === "rounded"
      ? `${formatMUR(summary.subtotalCents ?? 0)} + ${formatMUR(summary.vatCents ?? 0)} VAT = ${formatMUR(summary.totalCents ?? 0)}${summary.figures === "rounded" ? " (rounding only)" : ""}`
      : summary.figures === "off"
        ? "The figures do not add up. Check them against the paper."
        : "Some figures could not be read. Fill them in on the next screen.";
  return [
    `${pageCount} page${pageCount === 1 ? "" : "s"} kept privately as proof`,
    `${summary.supplierName ?? "Supplier not found"}${summary.invoiceNumber ? `, ${kind} ${summary.invoiceNumber}` : ""}`,
    summary.supplierConfidence != null && summary.supplierName
      ? `${Math.round(summary.supplierConfidence * 100)}% match with an existing supplier`
      : "No confident match, you will choose the supplier",
    `${summary.matchedLines} matched${unmatched > 0 ? ` · ${unmatched} need a choice` : ""} of ${summary.lineCount} lines`,
    figures,
  ];
}

export function InvoiceCapture({
  tenantId,
  readerConfigured,
}: {
  tenantId: string;
  readerConfigured: boolean;
}) {
  const uploads = useRef(new Map<string, StoredFile>());
  const [mode, setMode] = useState<Mode>("one");
  const [uploadedCount, setUploadedCount] = useState(0);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [scanId, setScanId] = useState<string | null>(null);
  const [summary, setSummary] = useState<ScanSummary | null>(null);
  const [activeStep, setActiveStep] = useState(-1);
  const [batch, setBatch] = useState<BatchEntry[]>([]);
  const finished = !reading && (summary != null || (batch.length > 0 && batch.every((b) => b.state === "done" || b.state === "error")));
  const idle = !reading && !finished;

  // The reader runs as one request, so the steps below move on a timer while it works and
  // switch to the real results the moment they arrive. Nothing is claimed before then.
  useEffect(() => {
    if (!reading || mode !== "one") return;
    const timer = window.setInterval(() => setActiveStep((step) => Math.min(step + 1, 3)), 2200);
    return () => window.clearInterval(timer);
  }, [reading, mode]);

  async function uploadFile(item: UploadFileItem, onProgress: (progress: number) => void) {
    const file = item.rawFile;
    if (!file) throw new Error("The selected file could not be opened.");
    onProgress(12);
    const prepared = await prepareImage(file);
    if (prepared.blob.size > MAX_FILE_SIZE) throw new Error("The prepared page is still over 15 MB.");
    onProgress(35);
    const path = `${tenantId}/${crypto.randomUUID()}/${crypto.randomUUID()}.${prepared.extension}`;
    const sb = createClient();
    const { error: uploadError } = await sb.storage
      .from("supplier-invoices")
      .upload(path, prepared.blob, { contentType: prepared.mimeType, upsert: false });
    if (uploadError) throw uploadError;
    uploads.current.set(item.id, { name: file.name, path, mimeType: prepared.mimeType, size: prepared.blob.size });
    onProgress(100);
  }

  function onRemoved(item: UploadFileItem) {
    uploads.current.delete(item.id);
    setUploadedCount(uploads.current.size);
  }

  async function readOne(files: StoredFile[], existingScanId?: string | null) {
    let id = existingScanId ?? null;
    if (!id) {
      const created = await createSupplierInvoiceScanAction({
        files: files.map(({ path, mimeType, size }) => ({ path, mimeType, size })),
      });
      if (!created.ok) throw new Error(created.error);
      id = created.data.id;
    }
    setScanId(id);
    const processed = await processSupplierInvoiceAction(id);
    return { id, processed };
  }

  async function read() {
    if (!readerConfigured || !uploads.current.size) {
      if (!uploads.current.size) setError("Add at least one photo or PDF first.");
      return;
    }
    setError(null);
    setSummary(null);
    setBatch([]);
    setActiveStep(0);
    setReading(true);
    const files = [...uploads.current.values()];
    try {
      if (mode === "one") {
        // A retry after a failed read reuses the same scan instead of creating a second one.
        const { id, processed } = await readOne(files, scanId);
        if (!processed.ok) {
          setScanId(id);
          throw new Error(processed.error);
        }
        setSummary(processed.data);
        setActiveStep(5);
      } else {
        const entries: BatchEntry[] = files.map((file, index) => ({
          key: `${index}-${file.path}`,
          name: file.name,
          state: "waiting",
        }));
        setBatch(entries);
        let cursor = 0;
        const patch = (index: number, change: Partial<BatchEntry>) =>
          setBatch((current) => current.map((entry, i) => (i === index ? { ...entry, ...change } : entry)));
        const worker = async () => {
          while (cursor < files.length) {
            const index = cursor++;
            patch(index, { state: "reading" });
            try {
              const { id, processed } = await readOne([files[index]]);
              if (!processed.ok) patch(index, { state: "error", scanId: id, error: processed.error });
              else patch(index, { state: "done", scanId: id, summary: processed.data });
            } catch (batchError) {
              patch(index, { state: "error", error: batchError instanceof Error ? batchError.message : "Could not read this file." });
            }
          }
        };
        await Promise.all(Array.from({ length: Math.min(BATCH_PARALLEL, files.length) }, worker));
      }
    } catch (readError) {
      setError(readError instanceof Error ? readError.message : "The bill could not be read.");
    } finally {
      setReading(false);
    }
  }

  const notes = timelineNotes(summary, summary?.proofCount ?? uploadedCount);
  const doneBatch = batch.filter((b) => b.state === "done");
  const firstToReview = doneBatch.find((b) => b.summary?.status === "needs_review");
  const heading = idle
    ? "About 20 seconds, then you check it"
    : reading
      ? mode === "many"
        ? "Reading your bills"
        : "Hang on, reading the pages"
      : mode === "many"
        ? `${doneBatch.length} of ${batch.length} bills are ready to check`
        : summary && summary.status === "needs_review"
          ? "Everything is ready to check"
          : "This does not look like a supplier bill";

  return (
    <div className="mx-auto flex w-full max-w-[1160px] flex-col gap-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <Link href="/purchases/invoices" className="inline-flex min-h-9 items-center gap-1.5 text-[13px] font-bold text-muted hover:text-ink">
            <ArrowLeft size={15} aria-hidden /> Supplier invoices
          </Link>
          <h1 className="mt-1.5 font-display text-[28px] font-extrabold tracking-[-0.02em] text-ink sm:text-[30px]">
            Scan supplier bills
          </h1>
        </div>
        <StepRail steps={["Scan", "Check", "Confirm"]} current={finished ? 1 : 0} />
      </header>

      {!readerConfigured && (
        <div role="alert" className="flex items-start gap-3 rounded-[14px] border border-line-2 bg-warn-soft px-4 py-3">
          <TriangleAlert size={16} aria-hidden className="mt-0.5 shrink-0 text-warn-ink" />
          <p className="text-[13px] leading-5 text-warn-ink">
            <strong>The reading engine is not switched on.</strong> The owner needs to add the{" "}
            <code className="font-mono text-[12px]">GEMINI_API_KEY</code> secret to the server and redeploy. Uploading is paused until then.
          </p>
        </div>
      )}

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <section className="flex flex-col gap-5 rounded-3xl border border-line bg-card p-5 sm:p-6" data-easyui-scope>
          <fieldset disabled={reading || finished} className="min-w-0">
            <legend className="mb-2 text-[12px] font-bold text-muted">What are you adding?</legend>
            <div role="radiogroup" aria-label="What are you adding?" className="grid grid-cols-2 gap-1 rounded-xl bg-sub p-1">
              {(
                [
                  ["one", "One bill", "Several pages of the same bill"],
                  ["many", "A pile of bills", "Each file is its own bill"],
                ] as const
              ).map(([value, label, hint]) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={mode === value}
                  onClick={() => setMode(value)}
                  className={cn(
                    "flex min-h-[52px] flex-col items-start justify-center rounded-[9px] px-3.5 text-left transition-colors disabled:opacity-60",
                    mode === value ? "bg-card shadow-[0_1px_3px_rgba(15,23,32,0.12)]" : "hover:bg-band",
                  )}
                >
                  <span className="flex items-center gap-1.5 text-[13px] font-extrabold text-ink">
                    {value === "many" && <Layers size={13} aria-hidden />} {label}
                  </span>
                  <span className="text-[11.5px] text-muted">{hint}</span>
                </button>
              ))}
            </div>
          </fieldset>

          <AnimatedFileUpload
            accept={ACCEPTED}
            capture="environment"
            maxSize={MAX_FILE_SIZE}
            maxFiles={mode === "many" ? 30 : 10}
            disabled={!readerConfigured || reading || finished}
            dropTitle={mode === "many" ? "Drop all the bills here" : "Drop the bill's pages here"}
            dropSubtitle="JPG, PNG, HEIC or PDF · or use the camera"
            uploadHandler={uploadFile}
            onUploadComplete={() => setUploadedCount(uploads.current.size)}
            onFileRemoved={onRemoved}
            className="rounded-[16px]"
          />

          {error && (
            <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-bad-soft px-3.5 py-3 text-[13px] text-bad-ink">
              <span>{error}</span>
              {scanId && (
                <Link href={`/purchases/invoices/${scanId}`} className={btn("subtle", "sm")}>
                  Open this scan
                </Link>
              )}
            </div>
          )}

          {!finished && (
            <button
              type="button"
              onClick={read}
              disabled={!readerConfigured || uploadedCount === 0 || reading}
              className={btn("primary", "lg", "!h-[50px] w-full !rounded-[14px] !text-[15px]")}
            >
              {reading ? <Loader2 size={17} className="animate-spin motion-reduce:animate-none" aria-hidden /> : <FileSearch size={17} aria-hidden />}
              {reading
                ? "Reading…"
                : mode === "many"
                  ? `Read ${uploadedCount || ""} ${uploadedCount === 1 ? "bill" : "bills"}`.replace("  ", " ")
                  : "Read this bill"}
              {!reading && <ArrowRight size={17} aria-hidden />}
            </button>
          )}
        </section>

        <section className="rounded-3xl border border-line bg-card p-6 sm:p-7" aria-live="polite">
          <p className="text-[11px] font-extrabold uppercase tracking-[0.14em] text-link">
            {idle ? "What happens next" : reading ? "Reading" : "Read complete"}
          </p>
          <h2 className="mt-1.5 font-display text-[22px] font-bold tracking-[-0.01em] text-ink">{heading}</h2>
          <p className="mt-2 text-[13.5px] leading-6 text-muted">
            {idle
              ? "The reader pulls out the supplier, the figures and every line, then proposes catalogue matches. You stay in control of every change."
              : reading
                ? "You can leave this page. The scan keeps going and waits in your list."
                : mode === "many"
                  ? "Open each bill from the list below. Nothing has been saved to your catalogue yet."
                  : "Take a look before anything is saved."}
          </p>

          {mode === "one" || idle ? (
            <ol className="mt-6 flex flex-col">
              {TIMELINE.map((title, i) => {
                const complete = !idle && !reading ? summary != null : activeStep > i;
                const active = reading && activeStep === i;
                return (
                  <li key={title} className="flex gap-4">
                    <div className="flex flex-col items-center">
                      <span
                        aria-hidden
                        className={cn(
                          "grid size-7 place-items-center rounded-full text-[12px] font-extrabold",
                          complete && "bg-mint text-white",
                          active && "bg-link text-card shadow-[0_0_0_5px_color-mix(in_oklab,var(--color-link)_22%,transparent)]",
                          !complete && !active && "bg-sub text-muted",
                        )}
                      >
                        {complete ? <Check size={14} strokeWidth={3} /> : i + 1}
                      </span>
                      {i < TIMELINE.length - 1 && <span aria-hidden className={cn("mt-1 min-h-3.5 w-0.5 flex-1", complete ? "bg-mint" : "bg-line-2")} />}
                    </div>
                    <div className="min-w-0 flex-1 pb-5">
                      <p className={cn("text-[14.5px] font-extrabold leading-7", complete || active ? "text-ink" : "text-muted")}>{title}</p>
                      <p className={cn("text-[12.5px] leading-5", active ? "italic text-muted" : complete ? "text-body" : "text-muted")}>
                        {idle ? "Waiting to start" : complete ? notes[i] || "Done" : active ? "Working on it…" : "Up next"}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ol>
          ) : (
            <ul className="mt-6 flex flex-col gap-2">
              {batch.map((entry) => (
                <li key={entry.key} className="flex min-h-[52px] items-center gap-3 rounded-xl border border-line bg-sub px-3.5 py-2.5">
                  <span aria-hidden className="grid size-6 shrink-0 place-items-center">
                    {entry.state === "reading" && <Loader2 size={16} className="animate-spin text-link motion-reduce:animate-none" />}
                    {entry.state === "done" && <Check size={16} className="text-good-ink" />}
                    {entry.state === "error" && <X size={16} className="text-bad-ink" />}
                    {entry.state === "waiting" && <span className="size-2 rounded-full bg-faint" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-bold text-ink">
                      {entry.summary?.supplierName ?? entry.name}
                      {entry.summary?.invoiceNumber ? ` · ${entry.summary.invoiceNumber}` : ""}
                    </span>
                    <span className="block truncate text-[12px] text-muted">
                      {entry.state === "waiting" && "Waiting"}
                      {entry.state === "reading" && "Reading…"}
                      {entry.state === "done" && entry.summary && `${entry.summary.lineCount} lines · ${entry.summary.matchedLines} matched${entry.summary.duplicate ? " · already recorded" : ""}`}
                      {entry.state === "error" && (entry.error ?? "Could not be read")}
                    </span>
                  </span>
                  {entry.summary?.duplicate && <StatusPill tone="bad">Duplicate</StatusPill>}
                  {entry.scanId && (
                    <Link href={`/purchases/invoices/${entry.scanId}`} className={btn("subtle", "sm")}>
                      Open
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          )}

          {finished && mode === "one" && summary && (
            <Link
              href={`/purchases/invoices/${scanId}`}
              className={btn("primary", "lg", "mt-1 !h-[50px] w-full !rounded-[14px] !text-[15px]")}
            >
              {summary.status === "needs_review" ? "Open the bill for review" : "See what was found"} <ArrowRight size={17} aria-hidden />
            </Link>
          )}
          {finished && mode === "many" && (
            <div className="mt-4 flex flex-wrap gap-2">
              {firstToReview?.scanId && (
                <Link href={`/purchases/invoices/${firstToReview.scanId}`} className={btn("primary", "lg")}>
                  Review the first bill <ArrowRight size={16} aria-hidden />
                </Link>
              )}
              <Link href="/purchases/invoices" className={btn("subtle", "lg")}>
                Go to the list
              </Link>
            </div>
          )}

          <p className="mt-5 flex items-center gap-2 text-[12px] text-muted">
            <ShieldCheck size={14} aria-hidden className="shrink-0" /> Nothing changes in your catalogue until you confirm.
          </p>
        </section>
      </div>
    </div>
  );
}
