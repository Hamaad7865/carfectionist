-- A credit note gives the points back, both ways (review 2026-11-30).
--
-- create_and_issue_credit_note walks back every payment on the invoice it refunds, but never
-- touched the points ledger. reverse_payment has done this since 20260811000050; the credit note
-- was simply missed. So a refunded bill
--   * kept the points it EARNED — the customer got their money back and kept the reward for
--     spending it (TEST sandbox: TESTINV-0119 still holds 181 points after TESTCN-0002), and
--   * kept the points it SPENT — the points tender was mirrored as money leaving the till, but
--     the customer's balance never had those points put back.
--
-- app.unwind_points_for_credit_note does what app.unwind_points_for_payment does for a reversal,
-- for the whole refunded bill: each points payment returns exactly what it redeemed (keyed on
-- the payment, so one already returned by a reversal is not returned twice), and the bill's net
-- earned points are taken back. Like the reversal it is deliberately NOT gated on
-- points_enabled: it undoes what happened, whatever the switch says today.
--
-- History is left as it is: points are switched off at both live shops, so only sandbox rows
-- are affected, and the ledger is append-only.

create or replace function app.unwind_points_for_credit_note(p_invoice uuid)
returns void
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_doc    public.documents;
  v_pay    uuid;
  v_spent  int;
  v_earned int;
begin
  select * into v_doc from public.documents where id = p_invoice;
  if not found or v_doc.customer_id is null then return; end if;

  -- 1. every points payment returns what IT took, once
  for v_pay in
    select p.id from public.payments p
     where p.document_id = p_invoice and p.method = 'points' and p.amount > 0
  loop
    select coalesce(-sum(delta), 0) into v_spent
      from public.customer_points_ledger
     where reason = 'redeemed' and payment_id = v_pay;
    if v_spent > 0 and not exists (
      select 1 from public.customer_points_ledger
       where ref_type = 'payment' and ref_id = v_pay and reason = 'reversed'
    ) then
      insert into public.customer_points_ledger
        (tenant_id, customer_id, delta, reason, ref_type, ref_id, payment_id, note, created_by)
      values (v_doc.tenant_id, v_doc.customer_id, v_spent, 'reversed', 'payment', v_pay,
              v_pay, 'points returned by a credit note', app.current_app_user_id());
    end if;
  end loop;

  -- 2. the refunded bill un-earns (net, so never twice)
  select coalesce(sum(delta), 0) into v_earned
    from public.customer_points_ledger
   where ref_type = 'document' and ref_id = p_invoice and reason in ('earned', 'reversed');
  if v_earned > 0 then
    insert into public.customer_points_ledger
      (tenant_id, customer_id, delta, reason, ref_type, ref_id, note, created_by)
    values (v_doc.tenant_id, v_doc.customer_id, -v_earned, 'reversed', 'document', p_invoice,
            'the bill was refunded by a credit note', app.current_app_user_id());
  end if;
end $$;
revoke all on function app.unwind_points_for_credit_note(uuid) from public, anon, authenticated;

create or replace function pg_temp.splice(p_schema text, p_name text, p_marker text, p_pairs text[])
returns void language plpgsql as $$
declare
  v_def text; v_n int; i int;
begin
  select count(*) into v_n from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = p_schema and p.proname = p_name;
  if v_n <> 1 then raise exception '%.% has % definitions, not 1', p_schema, p_name, v_n; end if;
  select pg_get_functiondef(p.oid) into v_def from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = p_schema and p.proname = p_name;
  if position(chr(13) in v_def) > 0 then raise exception '%.%: CRLF body', p_schema, p_name; end if;
  if position(p_marker in v_def) > 0 then return; end if;
  i := 1;
  while i < array_length(p_pairs, 1) loop
    v_n := (length(v_def) - length(replace(v_def, p_pairs[i], ''))) / length(p_pairs[i]);
    if v_n <> 1 then
      raise exception '%.%: anchor % matches % times, not 1 — nothing was changed: %', p_schema, p_name, (i + 1) / 2, v_n, p_pairs[i];
    end if;
    v_def := replace(v_def, p_pairs[i], p_pairs[i + 1]);
    i := i + 2;
  end loop;
  if position(p_marker in v_def) = 0 then raise exception '%.%: marker missing after splice', p_schema, p_name; end if;
  execute v_def;
end $$;

-- After the refund is booked, before the audit row.
select pg_temp.splice('public', 'create_and_issue_credit_note', 'app.unwind_points_for_credit_note(v_inv.id)', array[
  $s$  insert into public.audit_events (tenant_id, actor_id, event_type, ref_type, ref_id, payload)
  values (v_tenant, v_actor, 'credit_note_issued', 'document', v_cn.id,$s$,
  $s$  -- 5) the points go back with the money: spent ones returned, earned ones taken back
  perform app.unwind_points_for_credit_note(v_inv.id);

  insert into public.audit_events (tenant_id, actor_id, event_type, ref_type, ref_id, payload)
  values (v_tenant, v_actor, 'credit_note_issued', 'document', v_cn.id,$s$
]);

-- ── prove it against what is installed ──────────────────────────────────────────────────────
do $$
begin
  if not exists (select 1 from pg_proc where proname = 'create_and_issue_credit_note'
                    and prosrc like '%app.unwind_points_for_credit_note(v_inv.id)%') then
    raise exception 'create_and_issue_credit_note does not unwind points';
  end if;
  if has_function_privilege('authenticated', 'app.unwind_points_for_credit_note(uuid)', 'execute')
     or has_function_privilege('anon', 'app.unwind_points_for_credit_note(uuid)', 'execute') then
    raise exception 'app.unwind_points_for_credit_note is callable from the API';
  end if;
  if not has_function_privilege('authenticated', 'public.create_and_issue_credit_note(uuid, uuid, boolean, uuid)', 'execute') then
    raise exception 'create_and_issue_credit_note is no longer callable when signed in';
  end if;
end $$;
