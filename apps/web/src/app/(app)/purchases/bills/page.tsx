import { requireSession } from "@/lib/auth/session";
import { getBillsDesk } from "@/lib/supabase/queries/bills";
import { BillsDesk } from "@/features/purchases/BillsDesk";

export const metadata = { title: "Bills to pay" };

export default async function BillsToPayPage() {
  await requireSession(); // the purchases layout already limits this to owner, manager and accountant
  const { aged, today } = await getBillsDesk();
  return (
    <div className="p-4 sm:p-6">
      <BillsDesk aged={aged} today={today} />
    </div>
  );
}
