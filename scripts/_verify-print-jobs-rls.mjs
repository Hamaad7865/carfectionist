// Read-only proof for "Print on laptop" (migration 20261202000010), rolled back:
//   * a sandbox owner can queue a print job for their own issued invoice,
//   * they cannot queue one for another shop, nor forge station/status columns,
//   * they cannot read a station's key hash,
//   * anon reads nothing.
// node --env-file=.env scripts/_verify-print-jobs-rls.mjs
import pg from "pg";

const c = new pg.Client({ connectionString: process.env.SUPABASE_DB_URL });
await c.connect();
const SANDBOX_OWNER_AUTH = "b729191b-1159-4d46-88c7-3c9aceb5e664"; // TEST Sandbox (owner)
const { rows: [t] } = await c.query("select tenant_id from app_users where auth_user_id = $1", [SANDBOX_OWNER_AUTH]);
const SANDBOX = t.tenant_id;
let failures = 0;
const check = (ok, what) => { console.log(`${ok ? "PASS" : "FAIL"}  ${what}`); if (!ok) failures++; };

async function as(sub, fn) {
  await c.query("savepoint s");
  await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub, role: "authenticated" })]);
  await c.query("set local role authenticated");
  try { return await fn(); } catch (e) { return e; } finally { await c.query("rollback to savepoint s"); }
}

try {
  await c.query("begin");
  const { rows: [owner] } = await c.query(
    `select id, auth_user_id from app_users where auth_user_id = $1`, [SANDBOX_OWNER_AUTH]);
  const { rows: [inv] } = await c.query(
    `select id from documents where tenant_id = $1 and doc_type = 'invoice' and number is not null and status <> 'void' order by created_at desc limit 1`, [SANDBOX]);
  const { rows: [other] } = await c.query(
    `select id, tenant_id from documents where tenant_id <> $1 and number is not null limit 1`, [SANDBOX]);
  // a station so the key-hash read has something to refuse
  await c.query(`insert into print_stations (tenant_id, name, key_hash) values ($1, 'probe', repeat('a', 64))`, [SANDBOX]);

  const ok = await as(owner.auth_user_id, () => c.query(
    `insert into print_jobs (tenant_id, document_id, request_key, requested_by) values ($1, $2, 'probe-key-1', $3) returning id, status`,
    [SANDBOX, inv.id, owner.id]));
  check(!(ok instanceof Error) && ok.rows[0]?.status === "queued", "owner queues own invoice");

  const cross = await as(owner.auth_user_id, () => c.query(
    `insert into print_jobs (tenant_id, document_id, request_key, requested_by) values ($1, $2, 'probe-key-2', $3)`,
    [other.tenant_id, other.id, owner.id]));
  check(cross instanceof Error, `cross-shop insert refused (${cross?.code ?? "no error"})`);

  const forged = await as(owner.auth_user_id, () => c.query(
    `insert into print_jobs (tenant_id, document_id, request_key, requested_by, status) values ($1, $2, 'probe-key-3', $3, 'printed')`,
    [SANDBOX, inv.id, owner.id]));
  check(forged instanceof Error, `forged status refused (${forged?.code ?? "no error"})`);

  const upd = await as(owner.auth_user_id, () => c.query(`update print_jobs set status = 'printed' where tenant_id = $1`, [SANDBOX]));
  check(upd instanceof Error, `staff update refused (${upd?.code ?? "no error"})`);

  const hash = await as(owner.auth_user_id, () => c.query(`select key_hash from print_stations`));
  check(hash instanceof Error, `key_hash unreadable (${hash?.code ?? "no error"})`);

  const vis = await as(owner.auth_user_id, () => c.query(`select id, name from print_stations`));
  check(!(vis instanceof Error) && vis.rows.length >= 1, "owner sees own station name");

  await c.query("savepoint s");
  await c.query("set local role anon");
  const anon = await c.query(`select 1 from print_jobs limit 1`).catch((e) => e);
  await c.query("rollback to savepoint s");
  check(anon instanceof Error, `anon refused (${anon?.code ?? "no error"})`);
} finally {
  await c.query("rollback");
  await c.end();
}
console.log(failures ? `${failures} FAILED` : "all passed (rolled back, nothing kept)");
process.exit(failures ? 1 : 0);
