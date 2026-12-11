"use server";

import { z } from "zod";
import { requireModule, requireRole } from "@/lib/auth/session";
import { getProductDrill, type ProductDrill } from "@/lib/supabase/queries/pnl";

const schema = z.object({
  productId: z.string().uuid(),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

type Result = { ok: true; data: ProductDrill } | { ok: false; error: string };

/** The invoices a product sold on, and its supplier cost history. Same roles as the P&L page. */
export async function getProductDrillAction(input: z.input<typeof schema>): Promise<Result> {
  await requireRole("owner", "manager", "accountant");
  await requireModule("/reports");
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Unknown product or dates." };
  const days = (Date.parse(parsed.data.to) - Date.parse(parsed.data.from)) / 86_400_000;
  if (!(days >= 0 && days <= 400)) return { ok: false, error: "Pick a period of up to a year." };
  try {
    return { ok: true, data: await getProductDrill(parsed.data.productId, parsed.data.from, parsed.data.to) };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Could not load the detail." };
  }
}
