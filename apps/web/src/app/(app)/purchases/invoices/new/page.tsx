import { requireSession } from "@/lib/auth/session";
import { isGeminiInvoiceReaderConfigured } from "@/lib/invoice-reader/gemini";
import { InvoiceCapture } from "@/features/supplier-invoices/InvoiceCapture";

export default async function NewSupplierInvoicePage() {
  const session = await requireSession();
  return (
    <div className="p-4 sm:p-6">
      <InvoiceCapture tenantId={session.tenantId} readerConfigured={isGeminiInvoiceReaderConfigured()} />
    </div>
  );
}
