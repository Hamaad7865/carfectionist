"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Camera, FileSearch, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { AnimatedFileUpload, type UploadFileItem } from "@/components/easyui/animated-file-upload";
import { Stepper } from "@/components/easyui/stepper";
import { AIAgentActivity, type AgentActivityItemData } from "@/components/easyui/ai-agent-activity";
import { Loader } from "@/components/easyui/loader";
import { MorphingButton, type ButtonStatusState } from "@/components/ui/morphing-button";
import { btn } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/browser";
import {
  createSupplierInvoiceScanAction,
  processSupplierInvoiceAction,
} from "./actions";

const MAX_FILE_SIZE = 15 * 1024 * 1024;
const ACCEPTED = "image/jpeg,image/png,image/webp,image/heic,image/heif,application/pdf";
const STEPS = [
  { title: "Upload", description: "Pages or PDF" },
  { title: "Read", description: "Gemini extraction" },
  { title: "Match", description: "Supplier and products" },
  { title: "Review", description: "Verify figures" },
  { title: "Confirm", description: "Bill and cost" },
];

interface StoredFile {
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

export function InvoiceCapture({
  tenantId,
  readerConfigured,
}: {
  tenantId: string;
  readerConfigured: boolean;
}) {
  const router = useRouter();
  const uploads = useRef(new Map<string, StoredFile>());
  const [completeCount, setCompleteCount] = useState(0);
  const [reading, setReading] = useState(false);
  const [buttonStatus, setButtonStatus] = useState<ButtonStatusState>("idle");
  const [error, setError] = useState<string | null>(null);
  const [scanId, setScanId] = useState<string | null>(null);
  const [step, setStep] = useState(0);
  const disabled = !readerConfigured || reading;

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
    uploads.current.set(item.id, {
      path,
      mimeType: prepared.mimeType,
      size: prepared.blob.size,
    });
    onProgress(100);
  }

  function onRemoved(item: UploadFileItem) {
    uploads.current.delete(item.id);
    setCompleteCount(uploads.current.size);
  }

  async function read() {
    if (!readerConfigured) return;
    if (!uploads.current.size) {
      setError("Add at least one invoice photo or PDF.");
      return;
    }
    setError(null);
    setReading(true);
    setButtonStatus("loading");
    setStep(1);
    try {
      const created = await createSupplierInvoiceScanAction({
        files: [...uploads.current.values()],
      });
      if (!created.ok) throw new Error(created.error);
      setScanId(created.data.id);
      const processed = await processSupplierInvoiceAction(created.data.id);
      if (!processed.ok) throw new Error(processed.error);
      setButtonStatus("success");
      toast.success(
        processed.data.status === "rejected"
          ? "Document read — it is not a supplier invoice."
          : "Invoice read — ready for your review.",
      );
      router.push(`/purchases/invoices/${created.data.id}`);
    } catch (readError) {
      setButtonStatus("error");
      setError(readError instanceof Error ? readError.message : "The invoice could not be read.");
    } finally {
      setReading(false);
    }
  }

  const activities: AgentActivityItemData[] = [
    {
      id: "proof",
      type: "database_query",
      title: "Store permanent proof",
      description: `${completeCount} page${completeCount === 1 ? "" : "s"} in the private supplier-invoices bucket`,
      status: completeCount ? "success" : "pending",
    },
    {
      id: "read",
      type: "reading",
      title: "Read supplier figures",
      description: "Gemini 3.5 Flash Lite extracts only the visible fields",
      status: reading ? "running" : error && step > 0 ? "error" : "pending",
    },
    {
      id: "match",
      type: "searching",
      title: "Match supplier and products",
      description: "VAT number, learned aliases, SKU and name similarity",
      status: "pending",
    },
  ];

  return (
    <div data-easyui-scope className="mx-auto flex w-full max-w-[980px] flex-col gap-5">
      <div className="overflow-hidden rounded-[16px] border border-line bg-card p-4 shadow-[0_18px_50px_rgba(15,23,32,0.06)] sm:p-6">
        <div className="mb-6 flex items-start gap-3">
          <div className="grid size-10 shrink-0 place-items-center rounded-[12px] bg-[rgba(43,140,255,0.1)] text-brand">
            <Camera size={19} />
          </div>
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-brand">Supplier proof desk</p>
            <h1 className="mt-1 font-display text-[22px] font-extrabold tracking-[-0.025em] text-ink">
              Turn a supplier bill into reviewed costs
            </h1>
            <p className="mt-1 max-w-2xl text-[12.5px] leading-5 text-muted">
              Every photo or PDF becomes one permanent document. Nothing changes in your catalogue until you
              confirm the matches and tick the costs to apply.
            </p>
          </div>
        </div>

        <Stepper steps={STEPS} current={step} className="mb-7" />

        {!readerConfigured && (
          <div className="mb-5 flex items-start gap-3 rounded-[12px] border border-[rgba(245,166,35,0.3)] bg-[rgba(245,166,35,0.08)] px-4 py-3">
            <FileSearch size={17} className="mt-0.5 shrink-0 text-amber-ink" />
            <div>
              <p className="text-[12.5px] font-bold text-body">Reading engine not configured</p>
              <p className="mt-0.5 text-[12px] text-muted">
                Add the server-only <code className="font-mono text-[11px]">GEMINI_API_KEY</code> and redeploy.
                Your production key is never sent to the browser.
              </p>
            </div>
          </div>
        )}

        <AnimatedFileUpload
          accept={ACCEPTED}
          capture="environment"
          maxSize={MAX_FILE_SIZE}
          maxFiles={10}
          disabled={disabled}
          dropTitle="Drop every page of one invoice here"
          dropSubtitle="or use the camera / browse"
          uploadHandler={uploadFile}
          onUploadComplete={() => setCompleteCount(uploads.current.size)}
          onFileRemoved={onRemoved}
          className="rounded-[12px]"
        />

        <div className="mt-5 flex flex-wrap items-center gap-3">
          <div className="flex min-w-0 flex-1 items-center gap-2 text-[11.5px] text-faint">
            <ShieldCheck size={14} className="shrink-0 text-mint" />
            Private storage · tenant-scoped · retained as proof after confirmation
          </div>
          <MorphingButton
            status={buttonStatus}
            idleText={readerConfigured ? "Read invoice" : "Engine not configured"}
            loadingText="Reading pages…"
            successText="Ready to review"
            errorText="Try again"
            idleIcon={<FileSearch size={14} />}
            variant="primary"
            disabled={!readerConfigured || completeCount === 0 || reading}
            onClick={read}
          />
        </div>
      </div>

      {(reading || error) && (
        <div className="rounded-[16px] border border-line bg-card p-2 sm:p-4">
          {reading && !scanId && <Loader variant="dots" label="Starting the invoice reader" className="sr-only" />}
          <AIAgentActivity
            title="Reading this invoice"
            agentName="Gemini 3.5 Flash Lite"
            activities={activities}
            isRunning={reading}
          />
          {error && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-[rgba(214,59,80,0.2)] bg-[rgba(214,59,80,0.06)] px-3 py-2.5">
              <p className="text-[12px] text-rose">{error}</p>
              {scanId && (
                <Link href={`/purchases/invoices/${scanId}`} className={btn("quiet", "sm")}>
                  Open scan
                </Link>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
