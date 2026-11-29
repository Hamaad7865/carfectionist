-- A typed (ad-hoc) line can be billed by the company the cashier picks (owner request, 2026-11-30).
--
-- On a two-company shop a hand-typed line always went to the draft's company — the VAT one, for a
-- job billed with a typed amount — even for a service the non-VAT company sells. The line already
-- had the column and app.lines_stamp_entity already keeps a line's own company ("a custom line the
-- cashier assigned"), but nothing could set it: save_draft never wrote legal_entity_id, and the
-- copy paths dropped it so the trigger restamped the line with the new document's company.
--
-- Plumbing only, no new rule: save_draft stores a typed line's chosen company (one of this shop's;
-- anything else is null and falls back exactly as before), and convert/duplicate carry a typed
-- line's company across. Catalogue lines are untouched — they follow their product. Same
-- signatures (create or replace), so grants are kept. Built from the live definitions.

CREATE OR REPLACE FUNCTION public.save_draft(p_doc jsonb, p_lines jsonb, p_expected_rev integer DEFAULT NULL::integer)
 RETURNS documents
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_tenant   uuid := app.current_tenant_id();
  v_id       uuid;
  v_doc      public.documents;
  v_customer uuid := nullif(p_doc->>'customer_id','')::uuid;
  v_vehicle  uuid := nullif(p_doc->>'vehicle_id','')::uuid;
  v_template uuid := nullif(p_doc->>'template_id','')::uuid;
  v_job      uuid := nullif(p_doc->>'job_id','')::uuid;
  v_first    uuid;
  v_amend    boolean := false;
  v_was_total numeric;
begin
  if v_tenant is null then raise exception 'no tenant context'; end if;
  perform app.require_role('owner','manager','cashier');

  if v_customer is not null and not exists (select 1 from public.customers          where id = v_customer and tenant_id = v_tenant) then
    raise exception 'unknown customer'; end if;
  if v_vehicle  is not null and not exists (select 1 from public.vehicles           where id = v_vehicle  and tenant_id = v_tenant) then
    raise exception 'unknown vehicle'; end if;
  if v_template is not null and not exists (select 1 from public.document_templates  where id = v_template and tenant_id = v_tenant) then
    raise exception 'unknown template'; end if;
  if v_job      is not null and not exists (select 1 from public.jobs               where id = v_job      and tenant_id = v_tenant) then
    raise exception 'unknown job'; end if;
  if exists (
    select 1 from jsonb_array_elements(coalesce(p_lines,'[]'::jsonb)) l
    where nullif(l->>'product_id','') is not null
      and not exists (select 1 from public.products pr where pr.id = (l->>'product_id')::uuid and pr.tenant_id = v_tenant)
  ) then raise exception 'unknown product on a line'; end if;
  -- A charge can only be for a car this customer owns. Checked here, at the only
  -- writer of builder lines: a table constraint would have to reach across three
  -- tables on every insert, and issued lines are already frozen by the line lock.
  if exists (
    select 1 from jsonb_array_elements(coalesce(p_lines,'[]'::jsonb)) l
    where nullif(l->>'vehicle_id','') is not null
      and not exists (
        select 1 from public.vehicles v
         where v.id = (l->>'vehicle_id')::uuid and v.tenant_id = v_tenant
           and (v_customer is null or v.customer_id = v_customer))
  ) then raise exception 'a line names a car that is not this customer''s'; end if;

  v_id := coalesce(nullif(p_doc->>'id','')::uuid, gen_random_uuid());
  select * into v_doc from public.documents where id = v_id and tenant_id = v_tenant for update;

  if found then
    -- Dead quotes stay dead.
    if v_doc.doc_type = 'quote' and v_doc.status in ('declined', 'expired', 'void') then
      raise exception 'this quotation is % and can no longer be edited', v_doc.status;
    end if;
    if v_doc.doc_type = 'quote' and v_doc.status in ('issued', 'accepted') then
      v_amend := true;
      v_was_total := v_doc.total_incl;
      -- The same money guards as revise_quote, because this is the same act
      -- through the builder's door.
      perform app.assert_no_superseded_bill(v_doc.id, 'This quotation');
      perform app.assert_no_live_bill(v_doc.id, v_doc.job_id, 'edit');
      if v_doc.job_id is not null and exists (
        select 1 from public.jobs
         where id = v_doc.job_id and tenant_id = v_tenant and status = 'delivered'
      ) then
        raise exception 'this quote''s job is already delivered — its price is final';
      end if;
      -- Type, customer and job are frozen once issued. Lines, discount,
      -- comment, template and dates stay editable — that is what revising means.
      if p_doc ? 'doc_type' and nullif(p_doc->>'doc_type','') is not null
         and (p_doc->>'doc_type')::doc_type is distinct from v_doc.doc_type then
        raise exception 'cannot change the type of an issued quote';
      end if;
      if v_customer is not null and v_customer is distinct from v_doc.customer_id then
        raise exception 'cannot change the customer on an issued quote — start a new quotation instead';
      end if;
      if v_job is not null and v_job is distinct from v_doc.job_id then
        raise exception 'cannot move an issued quote to another job';
      end if;
    elsif v_doc.status <> 'draft' then
      raise exception 'cannot edit an issued document';
    end if;
    if p_expected_rev is not null and v_doc.revision <> p_expected_rev then
      raise exception 'document was modified elsewhere (rev % expected %)', v_doc.revision, p_expected_rev;
    end if;
    update public.documents set
      doc_type           = coalesce(nullif(p_doc->>'doc_type','')::doc_type, doc_type),
      customer_id        = case when v_amend then coalesce(v_customer, customer_id) else v_customer end,
      vehicle_id         = coalesce(v_vehicle, vehicle_id),
      template_id        = coalesce(v_template, template_id),
      template_overrides = coalesce(p_doc->'template_overrides', template_overrides),
      valid_until        = coalesce(nullif(p_doc->>'valid_until','')::date, valid_until),
      due_date           = coalesce(nullif(p_doc->>'due_date','')::date, due_date),
      origin             = case when origin = 'from_job' then origin
                                else coalesce(nullif(p_doc->>'origin',''), origin) end,
      job_id             = coalesce(v_job, job_id),
      intake             = coalesce(p_doc->'intake', intake),
      discount_kind      = case when p_doc ? 'discount_kind'  then nullif(p_doc->>'discount_kind','')          else discount_kind  end,
      discount_reason    = case when p_doc ? 'discount_reason' then nullif(p_doc->>'discount_reason','') else discount_reason end,
      discount_value     = case when p_doc ? 'discount_value' then coalesce((p_doc->>'discount_value')::numeric,0) else discount_value end,
      comment            = case when p_doc ? 'comment'        then nullif(p_doc->>'comment','')                else comment        end,
      -- A revise keeps the agreement: status, signature and booking stay
      -- exactly as they were — only the figures move. The audit below records
      -- the change, so the trail still answers what was signed and what it
      -- became. (Nothing in this statement touches the agreement columns, and
      -- booking columns are never written by this function.)
      revision           = revision + 1
    where id = v_id returning * into v_doc;
  else
    insert into public.documents
      (id, tenant_id, doc_type, status, customer_id, vehicle_id, template_id,
       template_overrides, valid_until, due_date, origin, job_id, intake,
       discount_kind, discount_value, discount_reason, comment, created_by)
    values
      (v_id, v_tenant, coalesce(nullif(p_doc->>'doc_type','')::doc_type, 'quote'), 'draft',
       v_customer, v_vehicle, v_template, coalesce(p_doc->'template_overrides', '{}'::jsonb),
       nullif(p_doc->>'valid_until','')::date, nullif(p_doc->>'due_date','')::date,
       coalesce(nullif(p_doc->>'origin',''), 'standalone'), v_job, p_doc->'intake',
       nullif(p_doc->>'discount_kind',''), coalesce((p_doc->>'discount_value')::numeric,0), nullif(p_doc->>'discount_reason',''),
       nullif(p_doc->>'comment',''),
       app.current_app_user_id())
    returning * into v_doc;
  end if;

  delete from public.document_lines where document_id = v_id;
  insert into public.document_lines
    (tenant_id, document_id, product_id, vehicle_id, title, description, description_richtext, unit_label,
     qty, unit_price, discount_pct, discount_kind, discount_amount, vat_rate, sort_order, line_kind, price_includes_vat,
     legal_entity_id)
  select
    v_tenant, v_id,
    nullif(l->>'product_id','')::uuid,
    nullif(l->>'vehicle_id','')::uuid,
    coalesce(l->>'title',''),
    nullif(l->>'description',''),
    case when jsonb_typeof(l->'description_richtext') = 'object'
         then l->'description_richtext' else null end,
    nullif(l->>'unit_label',''),
    coalesce((l->>'qty')::numeric, 1),
    coalesce((l->>'unit_price')::numeric, 0),
    coalesce((l->>'discount_pct')::numeric, 0),
    coalesce(nullif(l->>'discount_kind',''), 'percent'),
    coalesce((l->>'discount_amount')::numeric, 0),
    coalesce((l->>'vat_rate')::numeric, 15),
    coalesce((l->>'sort_order')::int, (ord - 1)::int),
    case when nullif(l->>'product_id','') is null
          then nullif(l->>'line_kind','')::product_kind end,
    coalesce((l->>'price_includes_vat')::boolean, false), /* catalogue lines defer to products.kind */
    -- A typed line's company, as the cashier chose it: only on a line with no product (a catalogue
    -- line follows its product) and only one of this shop's companies — anything else is null,
    -- and app.lines_stamp_entity falls back to the draft's company exactly as before.
    case when nullif(l->>'product_id','') is null then
      (select e.id from public.legal_entities e
        where e.tenant_id = v_tenant
          and e.id::text = nullif(l->>'legal_entity_id',''))
    end
  from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) with ordinality as t(l, ord);

  -- The header's car follows the lines: the FIRST car, so a multi-car document
  -- still names a real vehicle for every reader and guard that expects one.
  select c.vehicle_id into v_first from app.document_cars(v_id) c order by c.ord limit 1;
  if v_first is not null and v_doc.vehicle_id is distinct from v_first then
    update public.documents set vehicle_id = v_first where id = v_id;
  end if;

  perform app.recompute_doc_totals(v_id);   -- guarantee totals reflect discount + lines

  if v_amend then
    -- The owner's ceiling applies to the new figure too — no re-issue ever
    -- re-checks it. Drafts still check at issue time (the builder's
    -- save-then-ask-owner flow depends on saving first).
    perform app.assert_discount_allowed(v_id);
    -- A direct /edit save bypasses revise, so it audits itself — with the old
    -- and new totals, so the trail answers what was signed and what it became.
    insert into public.audit_events (tenant_id, actor_id, event_type, ref_type, ref_id, payload)
    values (v_tenant, app.current_app_user_id(), 'quote_edited_in_place', 'document', v_id,
            jsonb_build_object('number', v_doc.number, 'was_total', v_was_total,
                               'total', (select total_incl from public.documents where id = v_id)));
  end if;

  select * into v_doc from public.documents where id = v_id;
  return v_doc;
end $function$;

CREATE OR REPLACE FUNCTION public.convert_quote_to_invoice(p_quote_id uuid)
 RETURNS documents
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_tenant uuid := app.current_tenant_id();
  v_q   public.documents;
  v_inv public.documents;
  v_new uuid := gen_random_uuid();
begin
  if v_tenant is null then raise exception 'no tenant context'; end if;
  perform app.require_role('owner','manager','cashier');

  select * into v_q from public.documents where id = p_quote_id and tenant_id = v_tenant for update;
  if not found then raise exception 'quote not found'; end if;
  if v_q.doc_type <> 'quote' then raise exception 'source document is not a quote'; end if;
  select * into v_inv from app.quote_pair_invoice(v_q.id); -- split visit (20261126000010)
  if v_inv.id is not null then return v_inv; end if;

  -- Whatever quote the caller named, bill the one that stands for this job: the price
  -- signed last, or — if none was ever signed — the price the customer was last quoted.
  -- Accepting a quote issues it, so quote numbers run in the order they were agreed.
  if v_q.job_id is not null then
    select * into v_inv from public.documents
     where tenant_id = v_tenant and job_id = v_q.job_id
       and doc_type = 'quote' and status in ('accepted','issued')
     order by (status = 'accepted') desc, number desc nulls last, created_at desc
     limit 1;
    if found and v_inv.id <> v_q.id then
      select * into v_q from public.documents where id = v_inv.id for update;
    end if;
  end if;

  -- S3: a declined / expired / void quote is not billable.
  if v_q.status not in ('draft','issued','accepted') then
    raise exception 'cannot invoice a % quote', v_q.status;
  end if;

  -- Idempotent, and S1: return an existing live invoice whether it was raised
  -- from THIS quote (source_document_id) or from the quote's JOB (job_id) —
  -- and, since 20260910000010, from a quote this line has moved on to: a
  -- revision downstream of this one, at any depth. The line keeps ONE bill and
  -- it is the last price agreed; minting a rival here is how a superseded price
  -- ended up beside the standing one at the till, invisible to the guard below
  -- (the chain walks upward — a child's bill is not in the parent's chain).
  -- revision_of decides, not source_document_id: a copy supersedes nothing.
  -- This quote's own bill first, then the line's newest.
  select * into v_inv from public.documents
   where doc_type = 'invoice' and tenant_id = v_tenant and status <> 'void'
     and ( source_document_id = v_q.id
           or (v_q.job_id is not null and job_id = v_q.job_id)
           or source_document_id in (
             select r.id
               from public.documents r
              where r.doc_type = 'quote'
                and r.status <> 'void'
                and v_q.id in (select quote_id from app.revision_parents(r.id))
           ))
   order by (source_document_id = v_q.id) desc, created_at desc
   limit 1;
  if found then return v_inv; end if;

  -- The line has moved on: every DRAFT bill raised from a quote this one
  -- supersedes is the price the customer rejected, standing at the till waiting
  -- for whoever taps it first — TESTQ-00048's Rs 18,150.01 draft stood beside
  -- TESTQ-00051's Rs 18,700.01 one, and was the one paid. A draft carries no
  -- number and no money, so it goes outright. LIVE bills are untouched: the
  -- assert below still makes them the owner's call.
  perform app.discard_superseded_drafts(v_q.id);

  -- Below the idempotency branch on purpose. A bill raised from THIS quote is this
  -- quote's own and has just been handed back; what is left can only be a bill raised
  -- from a quote this one SUPERSEDES, and minting a second number over it would charge
  -- the same goods twice. Handing the old one back instead would be worse still — it
  -- carries the price the customer rejected.
  perform app.assert_no_superseded_bill(v_q.id, 'The quotation behind this bill');

  -- Billing a quote nobody ever sent: the counter IS the negotiation, so raising the
  -- bill issues and accepts it in one move. Below the idempotency branch, so a replay
  -- hands back the invoice without minting a second number. See the header for what a
  -- draft left behind here costs: a row the app can neither open, archive nor delete.
  if v_q.status = 'draft' then
    update public.documents set
      number     = app.next_entity_number(v_tenant, v_q.legal_entity_id, 'quote'),
      status     = 'accepted',
      -- the MAURITIUS calendar day, as issue_document stamps it (UTC evenings
      -- otherwise file the day before)
      issue_date = coalesce(issue_date, ((now() at time zone 'utc') + interval '4 hours')::date),
      issued_at  = coalesce(issued_at, now())
     where id = v_q.id
    returning * into v_q;
  end if;

  insert into public.documents
    (id, tenant_id, doc_type, status, customer_id, vehicle_id, job_id, source_document_id,
     template_id, template_overrides, currency, origin, discount_kind, discount_value, created_by)
  values
    (v_new, v_tenant, 'invoice', 'draft', v_q.customer_id, v_q.vehicle_id, v_q.job_id, v_q.id,
     v_q.template_id, v_q.template_overrides, v_q.currency, v_q.origin, v_q.discount_kind, v_q.discount_value, app.current_app_user_id())
  returning * into v_inv;

  insert into public.document_lines
    (tenant_id, document_id, product_id, vehicle_id, title, description, description_richtext, unit_label, qty, unit_price, discount_pct, discount_kind, discount_amount, vat_rate, sort_order, line_kind, price_includes_vat, legal_entity_id)
  select v_tenant, v_new, product_id, vehicle_id, title, description, description_richtext, unit_label, qty, unit_price, discount_pct, discount_kind, discount_amount, vat_rate, sort_order, line_kind, price_includes_vat,
         -- A typed line keeps the company it was quoted under; a catalogue line follows its product.
         case when product_id is null then legal_entity_id end
  from public.document_lines where document_id = v_q.id;

  -- One bill, every car's job. Without this, cars two and three read as never
  -- invoiced on the board — documents.job_id can only name one of them.
  insert into public.document_jobs (tenant_id, document_id, job_id)
  select v_tenant, v_new, j.id
    from public.jobs j
   where j.tenant_id = v_tenant
     and (j.source_quote_id = v_q.id or (v_q.job_id is not null and j.id = v_q.job_id))
  on conflict do nothing;

  update public.documents set status = 'accepted' where id = v_q.id and status = 'issued';
  select * into v_inv from public.documents where id = v_new;
  return v_inv;
end $function$;

CREATE OR REPLACE FUNCTION public.duplicate_document(p_id uuid)
 RETURNS documents
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_tenant uuid := app.current_tenant_id();
  v_src public.documents;
  v_new uuid := gen_random_uuid();
  v_dup public.documents;
begin
  if v_tenant is null then raise exception 'no tenant context'; end if;
  perform app.require_role('owner','manager','cashier');

  select * into v_src from public.documents where id = p_id and tenant_id = v_tenant;
  if not found then raise exception 'document not found'; end if;
  if v_src.doc_type = 'credit_note' then raise exception 'credit notes cannot be duplicated'; end if;

  insert into public.documents
    (id, tenant_id, doc_type, status, customer_id, vehicle_id, job_id, source_document_id,
     template_id, template_overrides, currency, origin, discount_kind, discount_value, created_by)
  values
    (v_new, v_tenant, v_src.doc_type, 'draft', v_src.customer_id, v_src.vehicle_id, v_src.job_id, v_src.id,
     v_src.template_id, v_src.template_overrides, v_src.currency, v_src.origin, v_src.discount_kind, v_src.discount_value, app.current_app_user_id())
  returning * into v_dup;

  insert into public.document_lines
    (tenant_id, document_id, product_id, title, description, description_richtext, unit_label, qty, unit_price, discount_pct, discount_kind, discount_amount, vat_rate, sort_order, line_kind, price_includes_vat, legal_entity_id)
  select v_tenant, v_new, product_id, title, description, description_richtext, unit_label, qty, unit_price, discount_pct, discount_kind, discount_amount, vat_rate, sort_order, line_kind, price_includes_vat,
         case when product_id is null then legal_entity_id end -- a typed line keeps its company
  from public.document_lines where document_id = v_src.id;

  select * into v_dup from public.documents where id = v_new;
  return v_dup;
end $function$;
