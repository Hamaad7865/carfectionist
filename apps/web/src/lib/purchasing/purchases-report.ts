// Purchases by supplier / product category, and input VAT by company, for the VAT return. Pure rows in, rows out.

export interface PurchaseExpense {
  id: string;
  /** "yyyy-mm-dd" bill date */
  date: string;
  supplierId: string | null;
  supplierName: string;
  companyId: string | null;
  /** Ex-VAT and VAT, both signed (a credit note is negative). */
  netCents: number;
  vatCents: number;
}

export interface PurchaseLine {
  /** Product category of a confirmed bill line, "Uncategorised" when none. */
  category: string;
  /** Ex-VAT line total, signed like its bill. */
  netCents: number;
}

export interface Company {
  id: string;
  name: string;
  vatRegistered: boolean;
}

export interface SpendRow {
  key: string;
  label: string;
  netCents: number;
  vatCents: number;
  grossCents: number;
  bills: number;
}

export interface CompanyVat {
  companyId: string | null;
  name: string;
  vatRegistered: boolean;
  netCents: number;
  /** Input VAT paid on the bills. */
  vatCents: number;
  /** Input VAT the company may claim: the VAT if it is VAT-registered, else 0 (for it VAT is just a cost).
   *  null when the bills are not tagged to a company in a shop with several: it cannot be said whose VAT it is. */
  claimableCents: number | null;
  /** Bills with no company in a multi-company shop. Allocate them before claiming. */
  companyNotSet: boolean;
  bills: number;
}

export interface PurchasesReport {
  netCents: number;
  vatCents: number;
  grossCents: number;
  bills: number;
  bySupplier: SpendRow[];
  byCategory: SpendRow[];
  byCompany: CompanyVat[];
}

export function purchasesReport(from: string, to: string, expenses: PurchaseExpense[], lines: PurchaseLine[], companies: Company[]): PurchasesReport {
  const inRange = expenses.filter((e) => e.date >= from && e.date <= to);
  const supplier = new Map<string, SpendRow>();
  const company = new Map<string, CompanyVat>();
  const defaultCompanyName = companies.length === 1 ? companies[0].name : "Company not set";
  let net = 0;
  let vat = 0;
  for (const e of inRange) {
    net += e.netCents;
    vat += e.vatCents;
    const sKey = e.supplierId ?? "none";
    const s = supplier.get(sKey) ?? { key: sKey, label: e.supplierId ? e.supplierName : "No supplier (typed in)", netCents: 0, vatCents: 0, grossCents: 0, bills: 0 };
    s.netCents += e.netCents;
    s.vatCents += e.vatCents;
    s.grossCents += e.netCents + e.vatCents;
    s.bills += 1;
    supplier.set(sKey, s);

    const cKey = e.companyId ?? "none";
    const meta = companies.find((c) => c.id === e.companyId);
    const c = company.get(cKey) ?? {
      companyId: e.companyId,
      name: meta?.name ?? defaultCompanyName,
      vatRegistered: meta ? meta.vatRegistered : companies.length === 1 ? companies[0].vatRegistered : false,
      netCents: 0,
      vatCents: 0,
      claimableCents: 0 as number | null,
      companyNotSet: !meta && companies.length !== 1,
      bills: 0,
    };
    c.netCents += e.netCents;
    c.vatCents += e.vatCents;
    c.bills += 1;
    company.set(cKey, c);
  }
  for (const c of company.values()) c.claimableCents = c.companyNotSet ? null : c.vatRegistered ? c.vatCents : 0;

  const category = new Map<string, SpendRow>();
  for (const l of lines) {
    const row = category.get(l.category) ?? { key: l.category, label: l.category, netCents: 0, vatCents: 0, grossCents: 0, bills: 0 };
    row.netCents += l.netCents;
    row.grossCents += l.netCents;
    row.bills += 1;
    category.set(l.category, row);
  }
  const byNet = (a: SpendRow, b: SpendRow) => b.netCents - a.netCents || a.label.localeCompare(b.label);
  return {
    netCents: net,
    vatCents: vat,
    grossCents: net + vat,
    bills: inRange.length,
    bySupplier: [...supplier.values()].sort(byNet),
    byCategory: [...category.values()].sort(byNet),
    byCompany: [...company.values()].sort((a, b) => b.netCents - a.netCents || a.name.localeCompare(b.name)),
  };
}
