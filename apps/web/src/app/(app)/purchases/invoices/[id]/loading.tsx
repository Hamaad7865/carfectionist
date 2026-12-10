import { Skeleton } from "@/components/ui/skeleton";

export default function SupplierInvoiceDetailLoading() {
  return (
    <div className="mx-auto grid max-w-[1500px] gap-4 p-4 sm:p-6 xl:grid-cols-[minmax(420px,0.88fr)_minmax(620px,1.12fr)]">
      <Skeleton className="h-[720px] rounded-[14px]" />
      <div className="space-y-4">
        <Skeleton className="h-[260px] rounded-[14px]" />
        <Skeleton className="h-[440px] rounded-[14px]" />
        <Skeleton className="h-24 rounded-[14px]" />
      </div>
    </div>
  );
}
