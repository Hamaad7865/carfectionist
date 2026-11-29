// 2026-11-29 — TEST tyre centre (44444444-…0004) ONLY. Repairs the damage the stale-draft bug did
// ("only a draft can be split by company"): a tablet re-saved a whole two-company cart over the
// already-split tyre quote, so it took back the service company's line(s), which the service quote
// already holds. Removes exactly those duplicated lines (pinned by id + old values, and only when the
// sibling quote holds the same line), and the duplicate alignment line the job's draft bill copied.
// Paid invoices are fiscally locked and are NOT touched. Pass --commit to keep it; default rolls back.
import pg from "pg";
const T = "44444444-4444-4444-8444-000000000004";
const COMMIT = process.argv.includes("--commit");
// [quote number, line id, product id, qty, unit_price] — the other company's line on the tyre quote
const QUOTE_LINES = [
  ["TTQ-00002", "7d8f0d66-7e1b-4ebe-903d-2f3edfa3b7f8", "db3e0470-5439-4a46-893b-d766c3c53fa9", "2.000", "200.00"],
  ["TTQ-00002", "bfb4c99a-f0fd-4e63-823f-b98b27182853", "4ee18387-83ab-4e82-b40a-a45e89dac6a8", "2.000", "150.00"],
  ["TTQ-00008", "d2888ce6-eaff-4ab7-94a7-4a1665824e21", "0fdfb43b-1733-43e9-be57-64e2e573d6a6", "1.000", "800.00"],
  ["TTQ-00009", "d0148b13-406c-48c7-8035-da3e9028cd15", "0fdfb43b-1733-43e9-be57-64e2e573d6a6", "1.000", "800.00"],
  ["TTQ-00011", "d8017e6d-e1af-4e5c-accd-308e821b2a66", "0fdfb43b-1733-43e9-be57-64e2e573d6a6", "1.000", "800.00"],
];
const BILL = "64fe476b-b2a5-4306-ae1a-e333a758a9dd"; // job 182ded2b's draft bill, from TTQ-00008 + TSQ-00010
const ALIGN = "0fdfb43b-1733-43e9-be57-64e2e573d6a6";
const c = new pg.Client({ connectionString: process.env.SUPABASE_DB_URL }); await c.connect();
const one = async (s, p) => (await c.query(s, p)).rows[0];
const all = async (s, p) => (await c.query(s, p)).rows;
const totals = () => all(`select coalesce(number,'draft bill') n, status, total_incl from documents where tenant_id=$1 and (number in ('TTQ-00002','TTQ-00008','TTQ-00009','TTQ-00011') or id=$2) order by n`, [T, BILL]);
try {
  await c.query("begin"); await c.query("set local lock_timeout = '5s'");
  console.log("before"); console.table(await totals());
  for (const [num, lineId, prod, qty, price] of QUOTE_LINES) {
    const l = await one(`select l.id, d.id doc, d.checkout_group_id g, d.legal_entity_id e from document_lines l join documents d on d.id=l.document_id
      where l.id=$1 and d.tenant_id=$2 and d.number=$3 and d.doc_type='quote' and l.product_id=$4 and l.qty=$5 and l.unit_price=$6
        and l.legal_entity_id is distinct from d.legal_entity_id`, [lineId, T, num, prod, qty, price]);
    if (!l) throw new Error(`${num} line ${lineId} is not as recorded — nothing changed`);
    const twin = await one(`select l.id from document_lines l join documents s on s.id=l.document_id
      where s.tenant_id=$1 and s.checkout_group_id=$2 and s.id<>$3 and s.doc_type='quote' and s.legal_entity_id=l.legal_entity_id
        and l.product_id=$4 and l.qty=$5 and l.unit_price=$6 limit 1`, [T, l.g, l.doc, prod, qty, price]);
    if (!twin) throw new Error(`${num}: the sibling quote does not hold this line — nothing changed`);
    const d = await c.query("delete from document_lines where id=$1", [lineId]);
    if (d.rowCount !== 1) throw new Error(`${num}: delete hit ${d.rowCount} rows`);
  }
  const b = await one("select status, doc_type from documents where id=$1 and tenant_id=$2", [BILL, T]);
  if (!b || b.status !== "draft" || b.doc_type !== "invoice") throw new Error("the job's bill is no longer a draft — nothing changed");
  const al = await all("select id from document_lines where document_id=$1 and product_id=$2 and qty=1 and unit_price=800 order by sort_order desc, id", [BILL, ALIGN]);
  if (al.length !== 2) throw new Error(`expected 2 alignment lines on the draft bill, found ${al.length} — nothing changed`);
  await c.query("delete from document_lines where id=$1", [al[0].id]);
  // every split quote now holds only its own company's lines
  const left = await one(`select count(*)::int n from documents d join document_lines l on l.document_id=d.id
    where d.tenant_id=$1 and d.doc_type='quote' and d.checkout_group_id is not null and l.legal_entity_id is distinct from d.legal_entity_id`, [T]);
  if (left.n !== 0) throw new Error(`${left.n} foreign line(s) still on split quotes — nothing changed`);
  console.log("after"); console.table(await totals());
  await c.query(COMMIT ? "commit" : "rollback");
  console.log(COMMIT ? "COMMITTED" : "rolled back (dry run) — pass --commit to keep");
} catch (e) { await c.query("rollback"); console.error("ROLLED BACK:", e.message); process.exitCode = 1; }
finally { await c.end(); }
