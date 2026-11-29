// A typed line keeps the company the cashier picked (20261130000010), against the live database,
// as the TEST tyre-centre owner. ALWAYS ROLLS BACK — nothing is kept, no number is spent.
//
//   node --env-file=C:/Projects/Carfection/.env scripts/_verify-typed-line-company.mjs
//
// Applies the migration inside the transaction when it is not pushed yet. Proves: save_draft
// stores a typed line's company (and the non-VAT company's line goes VAT 0); a services-only draft
// moves to the services company; a catalogue line still follows its product; another shop's
// company is ignored; a mixed bill splits into TTINV + TSINV with the typed line on TSINV; a quote's
// typed line keeps its company through convert_quote_to_invoice and duplicate_document; a payload
// with no company behaves exactly as before.
import fs from "node:fs";
import pg from "pg";

const OWNER = "2f6a42e9-e2aa-4cd5-badd-cdf26ff1e35c"; // TEST Tyre Owner (auth user)
const TYRE = "865ff849-fcdc-4bd1-87cc-6fd425ebc1c6"; // VAT, default
const SERV = "78480b4b-8269-417d-8340-ba4f395e275f"; // no VAT
const FOREIGN = "45689e09-3a8b-49fe-96eb-70026f3a8f90"; // another shop's company
const CUSTOMER = "4842742d-4338-472c-849b-582479a650ab"; // TEST tyre "Test customer"
const TYRE_PRODUCT = "7761cf76-6f36-4ec3-bb9b-ad8ce9370d72"; // TEST Tyre 175/65 R14 (TYRE)
const MIGRATION = "supabase/migrations/20261130000010_typed_line_keeps_its_company.sql";

let failures = 0;
const check = (label, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) failures++;
  console.log(`  ${ok ? "✓" : "✗"} ${label}: ${JSON.stringify(got)}${ok ? "" : `  (want ${JSON.stringify(want)})`}`);
};

const c = new pg.Client({ connectionString: process.env.SUPABASE_DB_URL });
await c.connect();
const rows = async (text, params) => (await c.query(text, params)).rows;
const asOwner = async () => {
  await c.query("set local role authenticated");
  await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: OWNER, role: "authenticated" })]);
};

const typed = (title, price, company) => ({
  product_id: null, title, qty: 1, unit_price: price, discount_pct: 0, discount_kind: "percent", discount_amount: 0,
  vat_rate: 15, price_includes_vat: false, line_kind: "service", ...(company === undefined ? {} : { legal_entity_id: company }),
});
const tyre = (company) => ({
  product_id: TYRE_PRODUCT, title: "TEST Tyre 175/65 R14", qty: 1, unit_price: 2600, discount_pct: 0, discount_kind: "percent",
  discount_amount: 0, vat_rate: 15, price_includes_vat: false, ...(company === undefined ? {} : { legal_entity_id: company }),
});
const save = async (docType, lines, id = null) =>
  (await rows("select (public.save_draft($1::jsonb, $2::jsonb)).*", [
    JSON.stringify({ ...(id ? { id } : {}), doc_type: docType, customer_id: CUSTOMER }), JSON.stringify(lines),
  ]))[0];
const linesOf = async (docId) =>
  rows("select title, legal_entity_id, vat_rate::float as vat from public.document_lines where document_id = $1 order by sort_order", [docId]);

await c.query("begin");
await c.query("set local lock_timeout = '5s'");
try {
  const live = (await rows("select pg_get_functiondef('public.save_draft'::regproc) d"))[0].d.includes("legal_entity_id");
  if (!live) {
    console.log("Migration not pushed — applying it inside the transaction (rolled back).");
    await c.query(fs.readFileSync(MIGRATION, "utf8"));
  } else console.log("Migration already pushed.");
  await asOwner();

  console.log("\nA typed line saved with the services company:");
  const a = await save("invoice", [typed("Wheel alignment", 800, SERV)]);
  check("line company / VAT", await linesOf(a.id), [{ title: "Wheel alignment", legal_entity_id: SERV, vat: 0 }]);
  check("the draft follows its only company", (await rows("select legal_entity_id from public.documents where id=$1", [a.id]))[0].legal_entity_id, SERV);

  console.log("\nA catalogue line sent with another company still follows its product:");
  const b = await save("invoice", [tyre(SERV)]);
  check("tyre line company", (await linesOf(b.id))[0].legal_entity_id, TYRE);

  console.log("\nAnother shop's company is ignored; no company = as before (the draft's):");
  const f = await save("invoice", [typed("Foreign", 100, FOREIGN), typed("Plain", 100)]);
  check("both on the main company", (await linesOf(f.id)).map((l) => l.legal_entity_id), [TYRE, TYRE]);

  console.log("\nA mixed bill splits with the typed line on the services bill:");
  const m = await save("invoice", [tyre(), typed("Fitting", 150, SERV)]);
  // Issue first, read after: rows the function creates are invisible to its own statement.
  const ids = (await rows("select id from public.issue_checkout($1, null, $2, null, '[]'::jsonb)", [m.id, `verify-typed:${m.id}`])).map((r) => r.id);
  const bills = await rows(
    "select d.legal_entity_id, d.total_incl::float as total, (select array_agg(title order by sort_order) from public.document_lines where document_id = d.id) as titles from public.documents d where d.id = any($1) order by d.legal_entity_id = $2 desc",
    [ids, TYRE],
  );
  check("bills", bills.map((x) => [x.legal_entity_id, x.total, x.titles]), [[TYRE, 2990, ["TEST Tyre 175/65 R14"]], [SERV, 150, ["Fitting"]]]);

  console.log("\nA quote's typed line keeps its company into the bill and a duplicate:");
  const q = await save("quote", [tyre(), typed("Balancing", 200, SERV)]);
  await rows("select public.issue_document($1, null, $2, null)", [q.id, `verify-typed-q:${q.id}`]);
  const inv = (await rows("select (public.convert_quote_to_invoice($1)).id", [q.id]))[0].id;
  check("invoice lines", (await linesOf(inv)).map((l) => [l.title, l.legal_entity_id]), [["TEST Tyre 175/65 R14", TYRE], ["Balancing", SERV]]);
  const dup = (await rows("select (public.duplicate_document($1)).id", [q.id]))[0].id;
  check("duplicate lines", (await linesOf(dup)).map((l) => [l.title, l.legal_entity_id]), [["TEST Tyre 175/65 R14", TYRE], ["Balancing", SERV]]);

  console.log("\nRe-saving without the field falls back to the draft's company (why clients must send it):");
  const g = await save("invoice", [tyre(), typed("Wheel alignment", 800, SERV)]);
  await save("invoice", [tyre(), typed("Wheel alignment", 800)], g.id);
  check("typed line after a save without it", (await linesOf(g.id))[1].legal_entity_id, TYRE);
} catch (e) {
  failures++;
  console.error("  ✗ threw:", e.message);
} finally {
  await c.query("rollback");
  await c.end();
}
console.log(failures ? `\n${failures} FAILED (rolled back)` : "\nAll checks passed (rolled back).");
process.exit(failures ? 1 : 0);
