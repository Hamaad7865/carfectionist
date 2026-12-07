import { getStatementOfAccounts, type StatementAccountRow } from "./reports";
import { OVERDUE_GRACE_DAYS, ageDays, getOpenReceivables, type OpenReceivable } from "./reconciliation";
import { muToday } from "@/lib/mu-date";

// "Who owes what" — the Reconciliation owing list as one printable report: every customer with
// a balance, the open bills behind it, and how old each is. Nothing new is computed here: the
// balances ARE the screen's (getStatementOfAccounts) and the bills ARE its age badges
// (getOpenReceivables), so a printed sheet can never disagree with the list it was printed from.

export interface OwedBill {
  id: string;
  number: string | null;
  /** yyyy-mm-dd; null for a bill never issued with a date. */
  issueDate: string | null;
  /** Whole Mauritius days since the bill date; null when undated. */
  ageDays: number | null;
  overdue: boolean;
  outstandingCents: number;
}

export interface OwedCustomer {
  customerId: string;
  name: string;
  /** Live bills plus carried balance — the figure the screen shows as "Balance owed". */
  balanceCents: number;
  /** Net balance carried from the previous system; shown as its own line, never as a bill. */
  carriedCents: number;
  bills: OwedBill[];
  /** What is unpaid past the grace period (undated and carried money can't be aged). */
  overdueCents: number;
}

export interface OwedReport {
  /** yyyy-mm-dd, Mauritius. */
  asAt: string;
  graceDays: number;
  /** The search the printout was narrowed to; empty for everyone. */
  query: string;
  customers: OwedCustomer[];
  totalCents: number;
  overdueCents: number;
}

/** Undated bills can't be aged, so they sort last. */
const dateKey = (d: string | null) => d ?? "9999-99-99";

/**
 * Join the owing roster to its open bills, narrowed by the same name search the screen has.
 * Biggest balance first (the roster's own order); each customer's bills oldest first. Pure.
 */
export function buildOwedReport(
  accounts: Pick<StatementAccountRow, "id" | "name" | "balanceCents" | "carriedCents">[],
  receivables: OpenReceivable[],
  asAt: string,
  query = "",
  graceDays = OVERDUE_GRACE_DAYS,
): OwedReport {
  const q = query.trim().toLowerCase();
  const byCustomer = new Map<string, OpenReceivable[]>();
  for (const r of receivables) {
    const arr = byCustomer.get(r.customerId) ?? [];
    arr.push(r);
    byCustomer.set(r.customerId, arr);
  }

  const customers: OwedCustomer[] = accounts
    .filter((a) => !q || a.name.toLowerCase().includes(q))
    .map((a) => {
      const bills = (byCustomer.get(a.id) ?? [])
        .map((r): OwedBill => {
          const age = r.issueDate ? ageDays(r.issueDate, asAt) : null;
          return {
            id: r.id,
            number: r.number,
            issueDate: r.issueDate,
            ageDays: age,
            overdue: age !== null && age > graceDays,
            outstandingCents: r.outstandingCents,
          };
        })
        .sort((x, y) => dateKey(x.issueDate).localeCompare(dateKey(y.issueDate)));
      return {
        customerId: a.id,
        name: a.name,
        balanceCents: a.balanceCents,
        carriedCents: a.carriedCents,
        bills,
        overdueCents: bills.filter((b) => b.overdue).reduce((s, b) => s + b.outstandingCents, 0),
      };
    })
    .sort((a, b) => b.balanceCents - a.balanceCents);

  return {
    asAt,
    graceDays,
    query: query.trim(),
    customers,
    totalCents: customers.reduce((s, c) => s + c.balanceCents, 0),
    overdueCents: customers.reduce((s, c) => s + c.overdueCents, 0),
  };
}

export async function getOwedReport(query = "", asAt = muToday()): Promise<OwedReport> {
  const [accounts, open] = await Promise.all([getStatementOfAccounts(), getOpenReceivables()]);
  return buildOwedReport(accounts, open, asAt, query);
}
