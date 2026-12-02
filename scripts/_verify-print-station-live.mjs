// Live end-to-end check of "Print on laptop" against the deployed Worker, on the TEST Sandbox
// shop only. It pairs a throwaway station, queues a sandbox invoice through the TABLET route
// (as the sandbox owner), pulls the PDF the way the laptop program does, reports "printed",
// and checks the row — then deletes its own station and job rows (nothing fiscal is touched).
// node --env-file=.env --env-file=apps/web/.env.local scripts/_verify-print-station-live.mjs [https://app-carfectionist.com] [--doc TSINV-0021] [--save out.pdf]
//   --doc   a numbered document in one of the TEST shops (Sandbox or TEST tyre centre)
//   --save  keep the PDF the laptop would print, to look at it
import { createClient } from "@supabase/supabase-js";
import { createHash, randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";

const argv = process.argv.slice(2);
const opt = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv.splice(i, 2)[1] : null; };
const DOC = opt("--doc");
const SAVE = opt("--save");
const BASE = (argv[0] ?? "https://app-carfectionist.com").replace(/\/$/, "");
const TEST_TENANTS = ["22222222-2222-4222-8222-000000000002", "44444444-4444-4444-8444-000000000004"];
const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL;
const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const SANDBOX_OWNER_AUTH = "b729191b-1159-4d46-88c7-3c9aceb5e664"; // TEST Sandbox (owner)

const admin = createClient(URL_, SERVICE, { auth: { persistSession: false } });
let failures = 0;
const check = (ok, what) => { console.log(`${ok ? "PASS" : "FAIL"}  ${what}`); if (!ok) failures++; };

let tenant, inv, ownerAuth = SANDBOX_OWNER_AUTH;
if (DOC) {
  ({ data: inv } = await admin.from("documents").select("id, number, tenant_id").eq("number", DOC).single());
  tenant = inv.tenant_id;
  const { data: own } = await admin.from("app_users").select("auth_user_id").eq("tenant_id", tenant).eq("role", "owner").limit(1).single();
  ownerAuth = own.auth_user_id;
} else {
  const { data: me } = await admin.from("app_users").select("id, tenant_id").eq("auth_user_id", SANDBOX_OWNER_AUTH).single();
  tenant = me.tenant_id;
  ({ data: inv } = await admin.from("documents").select("id, number")
    .eq("tenant_id", tenant).eq("doc_type", "invoice").not("number", "is", null).neq("status", "void")
    .is("checkout_group_id", null).order("created_at", { ascending: false }).limit(1).single());
}
if (!TEST_TENANTS.includes(tenant)) throw new Error(`Refusing: ${inv.number} is not in a TEST shop.`);
console.log(`sandbox invoice ${inv.number}`);

// 1. pair a throwaway station
const key = "ps_" + randomBytes(32).toString("base64url");
const { data: st, error: stErr } = await admin.from("print_stations")
  .insert({ tenant_id: tenant, name: "LIVE TEST (delete me)", key_hash: createHash("sha256").update(key).digest("hex") })
  .select("id").single();
if (stErr) throw stErr;
const H = { authorization: `Bearer ${key}` };
let jobId = null;

try {
  // 2. ping: right shop, no job claimed
  const ping = await fetch(`${BASE}/api/print-station/ping`, { headers: H });
  const pj = await ping.json().catch(() => ({}));
  check(ping.status === 200 && pj.ok && pj.station === "LIVE TEST (delete me)", `ping 200 → ${pj.shop} · webUrl ${pj.webUrl}`);
  const bad = await fetch(`${BASE}/api/print-station/ping`, { headers: { authorization: "Bearer ps_wrongkey_aaaaaaaaaaaaaaaa" } });
  check(bad.status === 401, `wrong key refused (${bad.status})`);

  // 3. nothing queued yet → 204 (also marks the station online)
  const empty = await fetch(`${BASE}/api/print-station/next`, { headers: { ...H, "x-printer-name": "LIVE TEST printer" } });
  check(empty.status === 204, `empty queue → ${empty.status}`);

  // 4. queue through the TABLET route as the sandbox owner
  const { data: u } = await admin.auth.admin.getUserById(ownerAuth);
  const { data: link } = await admin.auth.admin.generateLink({ type: "magiclink", email: u.user.email });
  const signer = createClient(URL_, ANON, { auth: { persistSession: false } });
  const { data: sess } = await signer.auth.verifyOtp({ type: "magiclink", token_hash: link.properties.hashed_token });
  const token = sess.session.access_token;
  const rk = "live-test-" + randomBytes(6).toString("hex");
  const q = await fetch(`${BASE}/api/documents/${inv.id}/print`, {
    method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ requestKey: rk, group: true }),
  });
  const qj = await q.json().catch(() => ({}));
  jobId = qj.jobs?.[0]?.id ?? null;
  check(q.status === 200 && qj.ok && jobId && qj.stationOnline === true, `tablet route queued ${qj.jobs?.length} job(s), station online=${qj.stationOnline}`);
  const again = await fetch(`${BASE}/api/documents/${inv.id}/print`, {
    method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ requestKey: rk, group: true }),
  }).then((r) => r.json());
  check(again.jobs?.[0]?.id === jobId, "same request key = same job (no double print)");
  const anonQ = await fetch(`${BASE}/api/documents/${inv.id}/print`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  check(anonQ.status === 401, `no sign-in refused (${anonQ.status})`);

  // 5. the laptop asks: PDF of that invoice
  const next = await fetch(`${BASE}/api/print-station/next`, { headers: H });
  const buf = Buffer.from(await next.arrayBuffer());
  check(next.status === 200 && next.headers.get("content-type") === "application/pdf" && buf.subarray(0, 5).toString() === "%PDF-",
    `next → ${next.status} ${next.headers.get("content-type")} ${buf.length} bytes`);
  if (SAVE) { writeFileSync(SAVE, buf); console.log(`saved ${SAVE}`); }
  check(next.headers.get("x-print-job-id") === jobId && next.headers.get("x-document-number") === inv.number,
    `headers name job + ${next.headers.get("x-document-number")} × ${next.headers.get("x-print-copies")}`);

  // 6. report printed; the tablet's status read sees it
  const rep = await fetch(`${BASE}/api/print-station/jobs/${jobId}`, { method: "POST", headers: { ...H, "content-type": "application/json" }, body: JSON.stringify({ status: "printed" }) });
  check((await rep.json()).ok === true, "printed report accepted");
  const { data: row } = await signer.from("print_jobs").select("status, attempts, station_id").eq("id", jobId).single();
  check(row?.status === "printed" && row.station_id === st.id, `job row as the owner sees it: ${row?.status}, attempts ${row?.attempts}`);
  const { data: stRow } = await admin.from("print_stations").select("printer_name, last_seen_at").eq("id", st.id).single();
  check(stRow.printer_name === "LIVE TEST printer" && !!stRow.last_seen_at, "station shows its printer and last-seen");
} finally {
  if (jobId) await admin.from("print_jobs").delete().eq("id", jobId).eq("tenant_id", tenant);
  await admin.from("print_jobs").delete().eq("tenant_id", tenant).like("request_key", "live-test-%");
  await admin.from("print_jobs").delete().eq("station_id", st.id);
  await admin.from("print_stations").delete().eq("id", st.id);
  console.log("cleaned up the test station and job");
}
console.log(failures ? `${failures} FAILED` : "ALL GOOD");
process.exit(failures ? 1 : 0);
