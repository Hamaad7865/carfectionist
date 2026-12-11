// Confirming a supplier CREDIT NOTE, written in TypeScript on purpose (the database holds no logic for it).
//
// What confirming does: record a NEGATIVE due expense (it takes money off what the shop owes the supplier and off the
// profit), then mark the bill confirmed. The Supabase client cannot run several writes as one transaction, so the order
// and the recovery are deliberate:
//
//   1. look first (read only): is it already confirmed? is there already an expense for this bill?
//   2. write the expense. It carries the bill's id, and the database allows only ONE expense per bill (unique), so a
//      retry cannot record the credit twice: it finds the expense the first try made.
//   3. flip the bill to "confirmed". This is the LAST step. If it fails, nothing is lost: the bill is still
//      "needs review", the expense is attached on the next try, and the person just presses Confirm again.
//
// The steps are small functions over a "ports" object so tests can break each step and prove the retry is safe.

export interface CreditNoteBill {
  id: string;
  supplierId: string;
  invoiceNumber: string;
  invoiceDate: string;
  /** Ex-VAT and VAT of the credit note as printed (positive numbers), in cents. */
  subtotalCents: number;
  vatCents: number;
  receiptPath: string | null;
}

export interface NewCreditExpense {
  billId: string;
  supplierId: string;
  description: string;
  /** NEGATIVE cents: a credit note takes money off what is owed. */
  amountCents: number;
  vatCents: number;
  date: string;
  receiptPath: string | null;
}

export interface CreditNotePorts {
  /** The bill's current status, or null when it cannot be found. */
  billStatus(billId: string): Promise<string | null>;
  /** The expense already recorded for this bill, if any. */
  findExpense(billId: string): Promise<string | null>;
  /** Insert the expense; returns its id. Throws ExpenseAlreadyExists when the unique key is hit. */
  insertExpense(expense: NewCreditExpense): Promise<string>;
  /** needs_review -> confirmed with the expense attached. false = nothing changed (someone else got there first). */
  markConfirmed(billId: string, expenseId: string): Promise<boolean>;
}

export class ExpenseAlreadyExists extends Error {
  constructor() {
    super("An expense already exists for this bill.");
    this.name = "ExpenseAlreadyExists";
  }
}

export type CreditNoteOutcome =
  | { kind: "confirmed"; expenseId: string; resumed: boolean }
  | { kind: "already_confirmed" }
  | { kind: "failed"; step: "check" | "expense" | "confirm"; message: string };

/** What the expense for a credit note looks like. Pure, so the sign and the wording are tested. */
export function creditNoteExpense(bill: CreditNoteBill): NewCreditExpense {
  return {
    billId: bill.id,
    supplierId: bill.supplierId,
    description: `Supplier credit note ${bill.invoiceNumber}`,
    amountCents: -Math.abs(bill.subtotalCents),
    vatCents: -Math.abs(bill.vatCents),
    date: bill.invoiceDate,
    receiptPath: bill.receiptPath,
  };
}

const text = (error: unknown) => (error instanceof Error ? error.message : "unknown error");

/** Step 2: the expense for this bill: the one already there, else a new one. */
async function ensureExpense(ports: CreditNotePorts, bill: CreditNoteBill): Promise<{ id: string; resumed: boolean }> {
  const existing = await ports.findExpense(bill.id);
  if (existing) return { id: existing, resumed: true };
  try {
    return { id: await ports.insertExpense(creditNoteExpense(bill)), resumed: false };
  } catch (error) {
    if (!(error instanceof ExpenseAlreadyExists)) throw error;
    // two presses at once: the other one made it. Use that one.
    const winner = await ports.findExpense(bill.id);
    if (!winner) throw error;
    return { id: winner, resumed: true };
  }
}

export async function confirmCreditNote(ports: CreditNotePorts, bill: CreditNoteBill): Promise<CreditNoteOutcome> {
  let status: string | null;
  try {
    status = await ports.billStatus(bill.id);
  } catch (error) {
    return { kind: "failed", step: "check", message: `Could not check the bill: ${text(error)}. Nothing was changed.` };
  }
  if (status === "confirmed") return { kind: "already_confirmed" };
  if (status !== "needs_review") return { kind: "failed", step: "check", message: "This credit note is not waiting for review any more." };

  let expense: { id: string; resumed: boolean };
  try {
    expense = await ensureExpense(ports, bill);
  } catch (error) {
    return { kind: "failed", step: "expense", message: `The credit was not recorded: ${text(error)}. Nothing was changed. Try again.` };
  }

  try {
    const changed = await ports.markConfirmed(bill.id, expense.id);
    if (!changed) {
      // nothing flipped: either someone confirmed it between our check and now, or it is no longer reviewable
      return (await ports.billStatus(bill.id)) === "confirmed"
        ? { kind: "already_confirmed" }
        : { kind: "failed", step: "confirm", message: "The credit note could not be confirmed. Reload the page and look at its status." };
    }
  } catch (error) {
    return {
      kind: "failed",
      step: "confirm",
      message: `The credit was recorded but the bill is not marked confirmed yet: ${text(error)}. Press Confirm again: it will not record the credit twice.`,
    };
  }
  return { kind: "confirmed", expenseId: expense.id, resumed: expense.resumed };
}
