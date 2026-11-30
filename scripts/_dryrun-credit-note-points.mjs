// Dry run for 20261130000030_credit_note_returns_points.sql: refunds a bill paid partly in points,
// first on the installed function (the bug), then with the migration applied — and ROLLS BACK
// everything. Runs on a tenant whose points programme is switched on.
// Usage: node scripts/_dryrun-credit-note-points.mjs
import fs from "node:fs";
import pg from "pg";
import { DB_URL, requireEnv } from "./_env.mjs";

requireEnv("SUPABASE_DB_URL", DB_URL);
const MIGRATION = new URL("../supabase/migrations/20261130000030_credit_note_returns_points.sql", import.meta.url);

let failures = 0;
const check = (label, got, want) => {
  const ok = String(got) === String(want);
  if (!ok) failures++;
  console.log(`  ${ok ? "✓" : "✗"} ${label}: got ${got}${ok ? "" : ` (expected ${want})`}`);
};

const client = new pg.Client({ connectionString: DB_URL });
const q = (sql, args) => client.query(sql, args);
const asOwner = (sub) => q("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub, role: "authenticated" })]);
const asConnection = () => q("select set_config('request.jwt.claims', '', true)");

try {
  await client.connect();
  await q("begin");

  const { rows: [owner] } = await q(
    `select u.auth_user_id, u.tenant_id from public.app_users u
       join public.business_settings b on b.id = u.tenant_id
      where u.role = 'owner' and u.is_active and u.auth_user_id is not null
        and b.points_enabled and b.points_per_100 = 1 and b.point_value_rupees = 1
        -- a sandbox left with an old till open refuses new money; pick one that is clean
        and not exists (select 1 from public.cash_sessions s where s.tenant_id = u.tenant_id and s.status = 'open')
      order by u.created_at limit 1`);
  if (!owner) throw new Error("no tenant with points switched on (1 per Rs 100, Rs 1 each)");
  const { rows: [customer] } = await q(
    `select id from public.customers where tenant_id = $1
        and (nullif(btrim(phone), '') is not null or nullif(btrim(email), '') is not null)
      order by created_at, id limit 1`, [owner.tenant_id]);
  const { rows: [service] } = await q(
    `select id from public.products p where p.tenant_id = $1 and p.is_active and not p.is_stocked
      order by created_at, id limit 1`, [owner.tenant_id]);
  // Give the customer points to spend (rolled back with everything else).
  await q(`insert into public.customer_points_ledger (tenant_id, customer_id, delta, reason, note)
           values ($1, $2, 100, 'adjusted', 'dry run')`, [owner.tenant_id, customer.id]);
  const balance = async () => Number((await q("select points_balance from public.customers where id = $1", [customer.id])).rows[0].points_balance);

  await asOwner(owner.auth_user_id);
  // The desk's till: rolls a stale one forward if the sandbox left yesterday's open — all of it
  // inside this transaction, so nothing is kept.
  const { rows: [till] } = await q("select id from public.back_office_till()");

  // Rs 1,000 (+ VAT where the company charges it): Rs 50 in points, the rest by card.
  const { rows: [d] } = await q("select id from public.save_draft($1::jsonb, $2::jsonb, null)", [
    JSON.stringify({ doc_type: "invoice", customer_id: customer.id }),
    JSON.stringify([{ product_id: service.id, title: "Dry run", qty: 1, unit_price: 1000, vat_rate: 15 }]),
  ]);
  const { rows: [inv] } = await q("select total_incl from public.issue_document($1::uuid, null, null, $2::uuid)", [d.id, till.id]);
  const start = await balance();
  await q("select 1 from public.record_payment($1::uuid, 'points'::payment_method, 50, null, null, $2::uuid, null, null)", [d.id, till.id]);
  await q("select 1 from public.record_payment($1::uuid, 'card'::payment_method, $3::numeric - 50, null, 'DRY-RUN', $2::uuid, null, null)", [d.id, till.id, inv.total_incl]);
  const paid = await balance();
  console.log(`▸ paid Rs ${inv.total_incl}: balance ${start} → ${paid} (−50 spent, + what the card part earned)`);

  const refund = async () => {
    await q("savepoint cn");
    try {
      await q("select 1 from public.create_and_issue_credit_note($1::uuid, null, false, $2::uuid)", [d.id, till.id]);
      return await balance();
    } finally {
      await q("rollback to savepoint cn");
    }
  };

  console.log("▸ before: credit note on the installed function");
  const before = await refund();
  console.log(`    balance after refund: ${before} (the bug: still ${paid - start} from where it started)`);

  console.log("▸ apply migration");
  await asConnection();
  await q(fs.readFileSync(MIGRATION, "utf8"));
  await asOwner(owner.auth_user_id);

  console.log("▸ after: the same credit note");
  check("balance back where it started", await refund(), start);

  await q("rollback");
  console.log(`\n${failures === 0 ? "✓ ALL CHECKS PASSED" : `✗ ${failures} CHECK(S) FAILED`} (rolled back — nothing kept)`);
  process.exitCode = failures === 0 ? 0 : 1;
} catch (err) {
  try { await q("rollback"); } catch {}
  console.error("✗ dry run error:", err.message);
  process.exitCode = 1;
} finally {
  await client.end();
}
