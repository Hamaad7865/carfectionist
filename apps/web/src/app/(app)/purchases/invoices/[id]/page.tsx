import { notFound } from "next/navigation";
import { z } from "zod";
import { requireSession } from "@/lib/auth/session";
import { getSupplierInvoiceDetail } from "@/lib/supabase/queries/supplier-invoices";
import { isGeminiInvoiceReaderConfigured } from "@/lib/invoice-reader/gemini";
import { SupplierInvoiceReview } from "@/features/supplier-invoices/SupplierInvoiceReview";

export default async function SupplierInvoiceDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await requireSession();
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) notFound();
  const invoice = await getSupplierInvoiceDetail(id);
  if (!invoice) notFound();
  return (
    <div className="p-4 sm:p-6">
      {/* keyed by status: after the reader finishes (or a confirm) the form starts again from the saved values */}
      <SupplierInvoiceReview
        key={`${invoice.id}:${invoice.status}`}
        invoice={invoice}
        canConfirm={session.role === "owner" || session.role === "manager"}
        isOwner={session.role === "owner"}
        readerConfigured={isGeminiInvoiceReaderConfigured()}
      />
    </div>
  );
}
