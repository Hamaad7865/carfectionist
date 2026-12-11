import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { requireRole } from "@/lib/auth/session";
import { getWaitingPriceTags } from "@/lib/supabase/queries/price-tags";
import { PriceTagQueue } from "@/features/pricing/PriceTagQueue";

export const metadata = { title: "Price tags to print" };

export default async function PriceTagsPage() {
  const session = await requireRole("owner", "manager", "cashier");
  const tags = await getWaitingPriceTags();
  return (
    <div className="p-4 sm:p-6">
      <div className="mx-auto flex w-full max-w-[900px] flex-col gap-5">
        <header>
          <Link href="/products" className="inline-flex min-h-9 items-center gap-1.5 text-[13px] font-bold text-muted hover:text-ink">
            <ChevronLeft size={15} aria-hidden /> Products
          </Link>
          <h1 className="mt-1 font-display text-[28px] font-extrabold tracking-[-0.02em] text-ink">Price tags to print</h1>
          <p className="mt-1 max-w-[560px] text-[13.5px] leading-6 text-muted">
            Products whose selling price changed. Print the tags, put them on the shelf, then mark them as printed.
          </p>
        </header>
        <PriceTagQueue tags={tags} canManage={session.role !== "cashier"} />
      </div>
    </div>
  );
}
