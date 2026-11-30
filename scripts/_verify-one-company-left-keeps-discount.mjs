// Throwaway probe (rolled back): a split visit's bill that loses one company's lines — does the
// other company's quoted discount survive issue? TEST Sandbox, as its owner.
import pg from "pg";

const SANDBOX = "22222222-2222-4222-8222-000000000002";
const SANDBOX_OWNER = "b729191b-1159-4d46-88c7-3c9aceb5e664";
const GOODS_PRODUCT = "87530748-1b27-459a-9f20-ec7cf3e28e7f";
const CAR_OWNER = "3668d8c3-75cc-402e-8fa5-143460857959";
const CAR = "c79909e8-5c15-46b6-95c1-217a00ee9715";

const c = new pg.Client({ connectionString: process.env.SUPABASE_DB_URL });
await c.connect();
const one = async (t, p) => (await c.query(t, p)).rows[0];
const all = async (t, p) => (await c.query(t, p)).rows;
const line = (product_id, title, unit_price, extra = {}) => ({
  product_id, vehicle_id: null, title, description: null, description_richtext: null, unit_label: null,
  qty: 1, unit_price, discount_pct: 0, discount_kind: "percent", discount_amount: 0, vat_rate: 15, sort_order: 0,
  line_kind: null, price_includes_vat: false, ...extra,
});
const header = (extra = {}) => ({
  id: null, doc_type: "quote", customer_id: CAR_OWNER, vehicle_id: CAR, template_id: null, template_overrides: {},
  valid_until: null, due_date: null, origin: "standalone", discount_kind: null, discount_value: 0, discount_reason: null, ...extra,
});
const saveDraft = (doc, lines) => one("select (public.save_draft($1::jsonb, $2::jsonb, null)).*", [JSON.stringify(doc), JSON.stringify(lines)]);
// The apps' NEW rule (discountsForIssue / checkoutDiscountsFrom): each company still on the draft, one left included.
const issueAcross = async (docId, key) => {
  const d = await one("select template_overrides, discount_kind, discount_value from documents where id = $1", [docId]);
  const plan = await all("select legal_entity_id from public.checkout_document_ids($1)", [docId]);
  const stored = d.template_overrides?.companyDiscounts ?? {};
  const own = d.discount_kind != null && Number(d.discount_value) > 0;
  const disc = plan.length === 0 || (plan.length === 1 && own) ? [] : plan.flatMap(({ legal_entity_id: id }) => {
    const x = stored[id];
    if (!x || !(x.value > 0)) return [];
    return [{ legal_entity_id: id, discount_kind: x.kind, discount_value: x.kind === "amount" ? x.value / 100 : x.value, discount_reason: x.reason ?? null }];
  });
  return all("select id, number, legal_entity_id, total_incl, discount_kind, discount_value from public.issue_checkout($1, null, $2, null, $3::jsonb)",
    [docId, key, disc.length ? JSON.stringify(disc) : null]);
};

try {
  await c.query("begin");
  const cos = await all("select id, is_default from legal_entities where tenant_id = $1 and is_active order by sort_order, id", [SANDBOX]);
  const main = cos.find((x) => x.is_default);
  const svc = cos.find((x) => !x.is_default);
  const svcProduct = (await one("select id from products where tenant_id = $1 and legal_entity_id = $2 and is_active limit 1", [SANDBOX, svc.id]))?.id;
  await c.query("set local role authenticated");
  await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: SANDBOX_OWNER, role: "authenticated" })]);

  const draft = await saveDraft(
    header({ template_overrides: { companyDiscounts: { [main.id]: { kind: "percent", value: 10, reason: "probe" } } } }),
    [line(GOODS_PRODUCT, "Rim brush", 2000, { qty: 2 }), line(svcProduct, "Wheel alignment", 1300, { sort_order: 1 })],
  );
  const [q1, q2] = await issueAcross(draft.id, "probe:q");
  console.log("signed quotes: main", q1.total_incl, `(${q1.discount_kind} ${q1.discount_value})`, "| service", q2.total_incl);
  await one("select id from public.convert_quote_to_job($1, null, null, $2::jsonb)", [q1.id, JSON.stringify({ name: "probe", png: "probe" })]);
  const inv = await one("select * from public.convert_quote_to_invoice($1)", [q1.id]);
  console.log("draft bill", inv.total_incl, "stored", JSON.stringify(inv.template_overrides?.companyDiscounts));

  // The alignment was not done: the bill is re-saved with the main company's lines only.
  const kept = await all("select product_id, title, qty, unit_price, legal_entity_id from document_lines where document_id = $1 and legal_entity_id = $2", [inv.id, main.id]);
  await saveDraft(header({ id: inv.id, doc_type: "invoice", template_overrides: inv.template_overrides }),
    kept.map((l, i) => line(l.product_id, l.title, Number(l.unit_price), { qty: Number(l.qty), sort_order: i })));
  const plan = await all("select legal_entity_id from public.checkout_document_ids($1)", [inv.id]);
  const d2 = await one("select total_incl, discount_kind, template_overrides from documents where id = $1", [inv.id]);
  console.log("after removing the alignment: companies", plan.length, "| draft total", d2.total_incl, "| draft discount", d2.discount_kind, "| stored", JSON.stringify(d2.template_overrides?.companyDiscounts));

  await c.query("savepoint a");
  const bills = await issueAcross(inv.id, "probe:bill");
  console.log("ISSUED by the apps' rule:", bills.map((b) => `${b.number} Rs ${b.total_incl} (discount ${b.discount_kind ?? "none"})`).join(" ; "));
  await c.query("rollback to savepoint a");
  const fixed = await all("select number, total_incl, discount_kind, discount_value from public.issue_checkout($1, null, 'probe:bill2', null, $2::jsonb)",
    [inv.id, JSON.stringify([{ legal_entity_id: main.id, discount_kind: "percent", discount_value: 10, discount_reason: "probe" }])]);
  console.log("ISSUED with the stored discount passed:", fixed.map((b) => `${b.number} Rs ${b.total_incl} (discount ${b.discount_kind} ${b.discount_value})`).join(" ; "));
  console.log("the signed main-company quote said Rs", q1.total_incl);
} finally {
  await c.query("rollback").catch(() => {});
  await c.end();
}
