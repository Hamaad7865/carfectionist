"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getSessionContext, requireModule, requireRole } from "@/lib/auth/session";
import { logAudit } from "@/lib/supabase/audit";
import { createClient } from "@/lib/supabase/server";
import { getDueBills } from "@/lib/supabase/queries/bills";
import { suggestBillsForBankLine, type BillSuggestion } from "@/lib/purchasing/bank-suggest";
import { muToday } from "@/lib/mu-date";

const ROLES = ["owner", "manager", "accountant"] as const;

const paySchema = z.object({
  ids: z.array(z.string().uuid()).min(1).max(1000),
  paidAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((v) => new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v, "Enter a real date."),
});

type Result<T = undefined> = { ok: true; data: T } | { ok: false; error: string };

/**
 * Mark one or many supplier bills paid on a date. This is the same write the expense form's "Paid" status
 * makes (status + paid_at on the expense row, allowed by the exp_update policy); a bill that was already paid
 * is left alone, so pressing twice cannot move a payment date.
 */
export async function payBillsAction(input: z.input<typeof paySchema>): Promise<Result<{ paid: number; skipped: number; totalCents: number }>> {
  const ctx = await requireRole(...ROLES);
  await requireModule("/purchases");
  const parsed = paySchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Pick between 1 and 1,000 bills and a real payment date." };
  if (parsed.data.paidAt > muToday()) return { ok: false, error: "The payment date cannot be in the future." };
  const ids = [...new Set(parsed.data.ids)];

  const sb = await createClient();
  // paying before the bill existed is a typo: refuse it
  const dated: { id: string; expense_date: string }[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    const { data: rows, error: readError } = await sb.from("expenses").select("id, expense_date").in("id", ids.slice(i, i + 100)).eq("tenant_id", ctx.tenantId).eq("status", "due");
    if (readError) return { ok: false, error: readError.message };
    dated.push(...((rows ?? []) as { id: string; expense_date: string }[]));
  }
  const newest = dated.reduce((m, r) => (r.expense_date > m ? r.expense_date : m), "");
  if (newest && parsed.data.paidAt < newest) return { ok: false, error: `A bill dated ${newest} cannot have been paid on ${parsed.data.paidAt}.` };

  const done: { id: string; amount: unknown; vat_amount: unknown }[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await sb
      .from("expenses")
      .update({ status: "paid", paid_at: parsed.data.paidAt })
      .in("id", ids.slice(i, i + 100))
      .eq("tenant_id", ctx.tenantId)
      .eq("status", "due")
      .select("id, amount, vat_amount");
    if (error) return { ok: false, error: `${done.length ? `${done.length} bills were marked paid before this stopped. ` : ""}${error.message}` };
    done.push(...(data ?? []));
  }
  const totalCents = done.reduce((s, r) => s + Math.round(Number(r.amount) * 100) + Math.round(Number(r.vat_amount) * 100), 0);

  const session = await getSessionContext();
  if (session && done.length) {
    const { data: actor } = await sb.from("app_users").select("id").eq("auth_user_id", session.userId).maybeSingle();
    await logAudit(sb, {
      tenantId: ctx.tenantId,
      actorId: (actor?.id as string | undefined) ?? null,
      eventType: "expenses.paid",
      refType: "expense",
      refId: done.length === 1 ? (done[0].id as string) : null,
      payload: { ids: done.map((r) => r.id), paid_at: parsed.data.paidAt, total_cents: totalCents },
      deviceId: "back-office",
    });
  }
  revalidatePath("/purchases");
  revalidatePath("/purchases/bills");
  revalidatePath("/reports");
  return { ok: true, data: { paid: done.length, skipped: ids.length - done.length, totalCents } };
}

const bankSchema = z.object({
  amountCents: z.number().int().positive().max(99_999_999_999),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  text: z.string().max(300),
});

/**
 * Hook for bank reconciliation: which unpaid supplier bills does this bank payment probably settle?
 * Read-only. No screen calls it yet (the app has no bank-statement import); it is here, tested, for that.
 */
export async function suggestBillsAction(input: z.input<typeof bankSchema>): Promise<Result<BillSuggestion[]>> {
  await requireRole(...ROLES);
  await requireModule("/purchases");
  const parsed = bankSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Enter the amount, date and bank text." };
  return { ok: true, data: suggestBillsForBankLine(parsed.data, await getDueBills()) };
}
