import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requireSession } from "@/lib/auth/session";
import { isGeminiInvoiceReaderConfigured } from "@/lib/invoice-reader/gemini";
import { InvoiceCapture } from "@/features/supplier-invoices/InvoiceCapture";
import { btn } from "@/components/ui/button";

export default async function NewSupplierInvoicePage() {
  const session = await requireSession();
  return (
    <div className="flex flex-col gap-4 p-4 sm:p-6">
      <Link href="/purchases/invoices" className={btn("quiet", "sm", "w-fit")}>
        <ArrowLeft size={14} />
        Supplier invoices
      </Link>
      <InvoiceCapture tenantId={session.tenantId} readerConfigured={isGeminiInvoiceReaderConfigured()} />
    </div>
  );
}
