import { Skeleton } from "@/components/ui/skeleton";

export default function NewSupplierInvoiceLoading() {
  return (
    <div className="mx-auto flex max-w-[980px] flex-col gap-5 p-4 sm:p-6">
      <Skeleton className="h-9 w-36" />
      <Skeleton className="h-[520px] rounded-[16px]" />
    </div>
  );
}
