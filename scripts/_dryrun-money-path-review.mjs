// Dry run for 20261130000020_money_path_review_guards.sql: shows each bug on the installed
// functions, applies the migration, shows it fixed, then ROLLS BACK everything (series untouched).
// Usage: node scripts/_dryrun-money-path-review.mjs
import fs from "node:fs";
import pg from "pg";
import { DB_URL, requireEnv } from "./_env.mjs";

requireEnv("SUPABASE_DB_URL", DB_URL);
const MIGRATION = new URL("../supabase/migrations/20261130000020_money_path_review_guards.sql", import.meta.url);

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
    `select auth_user_id, tenant_id from public.app_users
      where role = 'owner' and is_active and auth_user_id is not null order by created_at limit 1`);
  const { rows: [customer] } = await q(
    "select id from public.customers where tenant_id = $1 order by created_at, id limit 1", [owner.tenant_id]);
  const { rows: [service] } = await q(
    `select id from public.products where tenant_id = $1 and is_active and not is_stocked
      order by created_at, id limit 1`, [owner.tenant_id]);

  await asOwner(owner.auth_user_id);
  const { rows: [till] } = await q("select id from public.open_cash_session('TAB-VERIFY', 0)");
  const invoice = async () => {
    const { rows: [d] } = await q("select id from public.save_draft($1::jsonb, $2::jsonb, null)", [
      JSON.stringify({ doc_type: "invoice", customer_id: customer.id }),
      JSON.stringify([{ product_id: service.id, title: "Dry run", qty: 1, unit_price: 100, vat_rate: 15 }]),
    ]);
    await q("select 1 from public.issue_document($1::uuid, null, null, $2::uuid)", [d.id, till.id]);
    return d.id;
  };

  // Four equal open bills, Rs 0.02: three shares of round(0.005) = 0.01 overshoot the payment.
  const ids = [await invoice(), await invoice(), await invoice(), await invoice()];
  const pay002 = async () => {
    await q("savepoint pay");
    try {
      const { rows: [g] } = await q(
        `select payment_ids from public.record_checkout_payment($1::uuid[], 'card'::payment_method, 0.02, null,
                'DRY-RUN', $2::uuid, 'proportional', null)`, [ids, till.id]);
      const { rows: [s] } = await q("select coalesce(sum(amount), 0) as total, count(*) as n from public.payments where id = any($1::uuid[])", [g.payment_ids]);
      return s;
    } finally {
      await q("rollback to savepoint pay");
    }
  };

  console.log("▸ before: record_checkout_payment, 4 equal bills, Rs 0.02 proportional");
  const before = await pay002();
  console.log(`    payments recorded: ${before.n}, summing to ${before.total} (bug when > 0.02)`);

  // A credited, unpaid bill.
  const credited = await invoice();
  await q("select 1 from public.create_and_issue_credit_note($1::uuid, null, false, $2::uuid)", [credited, till.id]);
  console.log("▸ before: record_payment on a credited invoice");
  await q("savepoint cn");
  try {
    await q("select 1 from public.record_payment($1::uuid, 'card'::payment_method, 1, null, 'DRY-RUN', $2::uuid, null, null)", [credited, till.id]);
    console.log("    accepted (the bug)");
  } catch (e) {
    console.log(`    refused: ${e.message}`);
  }
  await q("rollback to savepoint cn");

  console.log("▸ apply migration");
  await asConnection();
  await q(fs.readFileSync(MIGRATION, "utf8"));
  await asOwner(owner.auth_user_id);

  console.log("▸ after: same Rs 0.02 payment");
  const after = await pay002();
  check("payments sum to the payment", after.total, "0.02");

  console.log("▸ after: record_payment on the credited invoice");
  try {
    await q("select 1 from public.record_payment($1::uuid, 'card'::payment_method, 1, null, 'DRY-RUN', $2::uuid, null, null)", [credited, till.id]);
    check("credited invoice refused", "accepted", "refused");
  } catch (e) {
    check("credited invoice refused", /not open for payment/.test(e.message) ? "refused" : e.message, "refused");
  }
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
