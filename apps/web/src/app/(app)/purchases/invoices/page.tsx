import { requireSession } from "@/lib/auth/session";
import { getSupplierInvoices } from "@/lib/supabase/queries/supplier-invoices";
import { isGeminiInvoiceReaderConfigured } from "@/lib/invoice-reader/gemini";
import { SupplierInvoicesPanel } from "@/features/supplier-invoices/SupplierInvoicesPanel";

export default async function SupplierInvoicesPage() {
  await requireSession();
  const data = await getSupplierInvoices();
  return (
    <div className="p-4 sm:p-6">
      <SupplierInvoicesPanel data={data} readerConfigured={isGeminiInvoiceReaderConfigured()} />
    </div>
  );
}
