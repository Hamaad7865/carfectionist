import { describe, expect, it } from "vitest";
import { ExpenseAlreadyExists, confirmCreditNote, creditNoteExpense, type CreditNoteBill, type CreditNotePorts } from "./credit-note-confirm";

const bill: CreditNoteBill = { id: "b1", supplierId: "s1", invoiceNumber: "CN-7", invoiceDate: "2026-12-01", subtotalCents: 100_000, vatCents: 15_000, receiptPath: "t/x.jpg" };

/** An in-memory stand-in for the database, with switches to break each step. */
function fakeDb(over: { insertFails?: boolean; flipFails?: boolean; flipChangesNothing?: boolean; raceOnInsert?: boolean } = {}) {
  const db = { status: "needs_review" as string, expenses: [] as { id: string; billId: string; amountCents: number; vatCents: number }[], inserts: 0, flips: 0, flipFailsLeft: over.flipFails ? 1 : 0, insertFailsLeft: over.insertFails ? 1 : 0 };
  const ports: CreditNotePorts = {
    async billStatus() { return db.status; },
    async findExpense(billId) { return db.expenses.find((e) => e.billId === billId)?.id ?? null; },
    async insertExpense(e) {
      if (db.insertFailsLeft > 0) { db.insertFailsLeft -= 1; throw new Error("network down"); }
      if (over.raceOnInsert && !db.expenses.length) {
        db.expenses.push({ id: "other-click", billId: e.billId, amountCents: e.amountCents, vatCents: e.vatCents });
        throw new ExpenseAlreadyExists();
      }
      if (db.expenses.some((x) => x.billId === e.billId)) throw new ExpenseAlreadyExists();
      db.inserts += 1;
      const id = `e${db.inserts}`;
      db.expenses.push({ id, billId: e.billId, amountCents: e.amountCents, vatCents: e.vatCents });
      return id;
    },
    async markConfirmed() {
      if (db.flipFailsLeft > 0) { db.flipFailsLeft -= 1; throw new Error("timeout"); }
      if (over.flipChangesNothing || db.status !== "needs_review") return false;
      db.status = "confirmed";
      db.flips += 1;
      return true;
    },
  };
  return { db, ports };
}

describe("creditNoteExpense", () => {
  it("is negative however the credit note's figures were typed, and carries the bill's number", () => {
    expect(creditNoteExpense(bill)).toMatchObject({ amountCents: -100_000, vatCents: -15_000, description: "Supplier credit note CN-7", billId: "b1" });
    expect(creditNoteExpense({ ...bill, subtotalCents: -100_000, vatCents: -15_000 })).toMatchObject({ amountCents: -100_000, vatCents: -15_000 });
    expect(Object.is(creditNoteExpense({ ...bill, vatCents: 0 }).vatCents, -0) || creditNoteExpense({ ...bill, vatCents: 0 }).vatCents === 0).toBe(true);
  });
});

describe("confirmCreditNote", () => {
  it("records one negative expense, then flips the bill last", async () => {
    const { db, ports } = fakeDb();
    const r = await confirmCreditNote(ports, bill);
    expect(r).toEqual({ kind: "confirmed", expenseId: "e1", resumed: false });
    expect(db.expenses).toHaveLength(1);
    expect(db.expenses[0].amountCents).toBe(-100_000);
    expect(db.status).toBe("confirmed");
  });

  it("failure writing the expense: nothing changed, the bill stays reviewable, and a retry succeeds", async () => {
    const { db, ports } = fakeDb({ insertFails: true });
    const first = await confirmCreditNote(ports, bill);
    expect(first).toMatchObject({ kind: "failed", step: "expense" });
    expect(db.expenses).toHaveLength(0);
    expect(db.status).toBe("needs_review");
    expect(await confirmCreditNote(ports, bill)).toMatchObject({ kind: "confirmed" });
    expect(db.expenses).toHaveLength(1);
  });

  it("failure flipping the bill AFTER the expense exists: the retry reuses that expense and never records the credit twice", async () => {
    const { db, ports } = fakeDb({ flipFails: true });
    const first = await confirmCreditNote(ports, bill);
    expect(first).toMatchObject({ kind: "failed", step: "confirm" });
    expect((first as { message: string }).message).toMatch(/will not record the credit twice/);
    expect(db.expenses).toHaveLength(1);
    expect(db.status).toBe("needs_review");

    const second = await confirmCreditNote(ports, bill);
    expect(second).toEqual({ kind: "confirmed", expenseId: "e1", resumed: true });
    expect(db.expenses).toHaveLength(1);
    expect(db.inserts).toBe(1);
  });

  it("pressing Confirm after it is confirmed does nothing", async () => {
    const { db, ports } = fakeDb();
    await confirmCreditNote(ports, bill);
    expect(await confirmCreditNote(ports, bill)).toEqual({ kind: "already_confirmed" });
    expect(db.expenses).toHaveLength(1);
  });

  it("two presses at once: the loser picks up the winner's expense", async () => {
    const { db, ports } = fakeDb({ raceOnInsert: true });
    expect(await confirmCreditNote(ports, bill)).toEqual({ kind: "confirmed", expenseId: "other-click", resumed: true });
    expect(db.expenses).toHaveLength(1);
  });

  it("refuses a bill that is not waiting for review", async () => {
    const { ports, db } = fakeDb();
    db.status = "discarded";
    expect(await confirmCreditNote(ports, bill)).toMatchObject({ kind: "failed", step: "check" });
    expect(db.expenses).toHaveLength(0);
  });

  it("a flip that changes nothing because another click confirmed it is reported as already confirmed", async () => {
    const { db, ports } = fakeDb({ flipChangesNothing: true });
    const confirmedMeanwhile: CreditNotePorts = { ...ports, async markConfirmed() { db.status = "confirmed"; return false; } };
    expect(await confirmCreditNote(confirmedMeanwhile, bill)).toEqual({ kind: "already_confirmed" });
  });

  it("a flip that changes nothing and leaves the bill unconfirmed is a failure to look at", async () => {
    const { ports } = fakeDb({ flipChangesNothing: true });
    expect(await confirmCreditNote(ports, bill)).toMatchObject({ kind: "failed", step: "confirm" });
  });
});
