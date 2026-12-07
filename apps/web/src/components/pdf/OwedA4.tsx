/**
 * A4 "Who owes what" — the printable twin of the Reconciliation owing list: each customer with a
 * balance, the open bills behind it and how old each is, biggest debt first. Pure and
 * self-contained (inline styles) like SalesJournalA4 and StatementA4, so it renders the same in a
 * preview and in the server-side PDF. It PAGINATES (see the `paginate` option on htmlToPdf): a shop
 * with many debtors runs to several sheets, and a customer's block is kept whole where it fits.
 */

const INK = "#101a24";
const MUTED = "#5b6b7a";
const FAINT = "#8c96a1";
const LINE = "#d7dee5";
const HEAD = "#eef2f6";
const BRAND = "#0f2f5e";
const OVERDUE = "#b42339";

export interface OwedBillView {
  /** Invoice number, or a plain "Invoice" for one issued without a number. */
  ref: string;
  /** Display date, or "—" when the bill carries none. */
  date: string;
  /** "12 days", or "—" when undated. */
  age: string;
  overdue: boolean;
  amount: string;
}

export interface OwedCustomerView {
  name: string;
  /** "3 bills · Rs 4,000.00 overdue" — the quiet line under the name. */
  summary: string;
  balance: string;
  bills: OwedBillView[];
  /** The balance carried from the previous system, on its own line. */
  carried: { label: string; amount: string } | null;
}

export interface OwedA4Props {
  businessName: string;
  asAtLabel: string;
  /** Printed under the date when the sheet was narrowed by a customer search. */
  filterNote: string | null;
  totalLabel: string;
  customerCount: number;
  overdueLabel: string;
  graceDays: number;
  customers: OwedCustomerView[];
}

export function OwedA4(p: OwedA4Props) {
  const td: React.CSSProperties = { padding: "5px 8px", fontSize: 10, color: INK, borderBottom: `1px solid ${LINE}` };
  const right: React.CSSProperties = { textAlign: "right", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" };

  return (
    <div className="paper" style={{ width: "190mm", margin: "0 auto", fontFamily: "Arial, Helvetica, sans-serif", color: INK }}>
      {/* ── header ── */}
      <div style={{ borderBottom: `2px solid ${INK}`, paddingBottom: 10 }}>
        <div style={{ fontSize: 9, letterSpacing: 1.2, textTransform: "uppercase", color: MUTED, fontWeight: 700 }}>
          {p.businessName}
        </div>
        <div style={{ fontSize: 19, fontWeight: 800, marginTop: 3 }}>Who owes what</div>
        <div style={{ fontSize: 11.5, color: MUTED, marginTop: 3 }}>As at {p.asAtLabel}</div>
        {p.filterNote && <div style={{ fontSize: 10, color: FAINT, marginTop: 2 }}>{p.filterNote}</div>}
      </div>

      {/* ── KPI tiles ── */}
      <div style={{ display: "flex", gap: 8, marginTop: 12, breakInside: "avoid" }}>
        {[
          { k: "Total owed", v: p.totalLabel, tone: "brand" as const },
          { k: "Customers owing", v: String(p.customerCount), tone: "ink" as const },
          { k: `Unpaid past ${p.graceDays} days`, v: p.overdueLabel, tone: "overdue" as const },
        ].map((t) => (
          <div
            key={t.k}
            style={{
              flex: 1, border: `1px solid ${LINE}`, borderRadius: 6, padding: "9px 11px",
              background: t.tone === "brand" ? "#eef4ff" : "#fff",
            }}
          >
            <div style={{ fontSize: 9, color: MUTED, fontWeight: 600 }}>{t.k}</div>
            <div
              style={{
                fontSize: 17, fontWeight: 800, marginTop: 3, fontVariantNumeric: "tabular-nums",
                color: t.tone === "brand" ? BRAND : t.tone === "overdue" ? OVERDUE : INK,
              }}
            >
              {t.v}
            </div>
          </div>
        ))}
      </div>

      {/* ── customers ── */}
      {p.customers.length === 0 ? (
        <div style={{ marginTop: 18, border: `1px solid ${LINE}`, borderRadius: 6, padding: "28px 12px", textAlign: "center", fontSize: 11, color: FAINT }}>
          {p.filterNote ? "Nobody owing matches this search." : "Nobody owes the shop — every account is settled."}
        </div>
      ) : (
        p.customers.map((c, ci) => (
          <div key={ci} style={{ marginTop: ci === 0 ? 14 : 10, breakInside: "avoid" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", border: `1px solid ${LINE}` }}>
              <colgroup>
                <col />
                <col style={{ width: "26mm" }} />
                <col style={{ width: "20mm" }} />
                <col style={{ width: "30mm" }} />
              </colgroup>
              <thead>
                <tr style={{ background: HEAD }}>
                  <th colSpan={3} style={{ padding: "7px 8px", textAlign: "left", borderBottom: `1px solid ${LINE}` }}>
                    <div style={{ fontSize: 12, fontWeight: 800, color: INK }}>{c.name}</div>
                    <div style={{ fontSize: 9, fontWeight: 400, color: MUTED, marginTop: 2 }}>{c.summary}</div>
                  </th>
                  <th style={{ ...right, padding: "7px 8px", verticalAlign: "middle", borderBottom: `1px solid ${LINE}`, fontSize: 13, fontWeight: 800, color: BRAND }}>
                    {c.balance}
                  </th>
                </tr>
              </thead>
              <tbody>
                {c.bills.map((b, bi) => (
                  <tr key={bi}>
                    <td style={{ ...td, fontWeight: 600 }}>{b.ref}</td>
                    <td style={{ ...td, color: MUTED }}>{b.date}</td>
                    <td style={{ ...td, color: b.overdue ? OVERDUE : MUTED, fontWeight: b.overdue ? 700 : 400 }}>{b.age}</td>
                    <td style={{ ...td, ...right, fontWeight: 700 }}>{b.amount}</td>
                  </tr>
                ))}
                {c.carried && (
                  <tr>
                    <td colSpan={3} style={{ ...td, fontStyle: "italic", color: MUTED }}>{c.carried.label}</td>
                    <td style={{ ...td, ...right, fontStyle: "italic", color: MUTED, fontWeight: 700 }}>{c.carried.amount}</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        ))
      )}

      {/* ── grand total ── */}
      {p.customers.length > 0 && (
        <div
          style={{
            marginTop: 12, display: "flex", justifyContent: "space-between", alignItems: "baseline",
            borderTop: `2px solid ${INK}`, paddingTop: 8, breakInside: "avoid",
          }}
        >
          <span style={{ fontSize: 11, fontWeight: 800 }}>
            Total owed · {p.customerCount} customer{p.customerCount === 1 ? "" : "s"}
          </span>
          <span style={{ fontSize: 15, fontWeight: 800, color: BRAND, fontVariantNumeric: "tabular-nums" }}>{p.totalLabel}</span>
        </div>
      )}
    </div>
  );
}
