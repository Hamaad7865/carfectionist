-- Two money-path guards from a review of the payment RPCs (2026-11-30).
--
--  1. record_payment refuses an invoice that has a live credit note. create_and_issue_credit_note
--     accepts an issued or partly paid invoice and leaves its status alone (the credit note IS the
--     reversal), so the credited bill still took money from anyone who reached record_payment —
--     the web only hides the button. reverse_payment and change_payment_method already refuse a
--     credited invoice the same way. The wording carries "not open for payment", which the tablet
--     already treats as a definitive refusal (SaleRepository.DETERMINISTIC_ISSUE_REJECTIONS).
--
--  2. record_checkout_payment, proportional allocation: each smaller bill's share is rounded to the
--     cent and the biggest bill takes the rest. With three or more near-equal bills and a tiny
--     payment, those roundings can add up to MORE than the payment (six equal bills, Rs 0.03: five
--     shares of 0.01), leaving the biggest bill a negative share. The loop skips it, so the bills
--     were credited more than the customer paid. The overshoot now comes back off the other shares.
--     Two bills (every checkout today) can never overshoot, so nothing changes for them.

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

-- 1. A credited invoice takes no more money. After the replay branch, so a retried payment that
--    went through before the credit note still returns it.
select pg_temp.splice('public', 'record_payment', 'has a credit note — it is not open for payment', array[
  $s$  if p_amount <= 0 then raise exception 'payment amount must be positive'; end if;$s$,
  $s$  if exists (select 1 from public.documents cn
              where cn.tenant_id = v_tenant and cn.doc_type = 'credit_note'
                and cn.source_document_id = p_invoice_id and cn.status <> 'void') then
    raise exception 'this invoice has a credit note — it is not open for payment';
  end if;
  if p_amount <= 0 then raise exception 'payment amount must be positive'; end if;$s$
]);

-- 2. A proportional split never gives a bill a negative share.
select pg_temp.splice('public', 'record_checkout_payment', 'rounding gave away more than the payment', array[
  $s$    v_alloc[v_big] := p_amount - v_sum;
    if v_alloc[v_big] > v_out[v_big] then$s$,
  $s$    v_alloc[v_big] := p_amount - v_sum;
    if v_alloc[v_big] < 0 then
      -- rounding gave away more than the payment: the biggest bill takes nothing and the
      -- overshoot comes back off the other shares, last company first
      v_left := -v_alloc[v_big];
      v_alloc[v_big] := 0;
      for i in reverse v_n .. 1 loop
        exit when v_left <= 0;
        v_sum := least(v_left, v_alloc[i]);
        v_alloc[i] := v_alloc[i] - v_sum;
        v_left := v_left - v_sum;
      end loop;
    elsif v_alloc[v_big] > v_out[v_big] then$s$
]);

-- ── prove it against what is installed ──────────────────────────────────────────────────────
do $$
begin
  if not exists (select 1 from pg_proc where proname = 'record_payment'
                    and prosrc like '%has a credit note — it is not open for payment%') then
    raise exception 'record_payment credit-note guard missing';
  end if;
  if not exists (select 1 from pg_proc where proname = 'record_checkout_payment'
                    and prosrc like '%rounding gave away more than the payment%') then
    raise exception 'record_checkout_payment negative-share fix missing';
  end if;
  -- create or replace keeps the grants, but say so out loud: a payment RPC the API cannot reach
  -- is an outage at the till.
  if not has_function_privilege('authenticated', 'public.record_payment(uuid, payment_method, numeric, numeric, text, uuid, uuid, text)', 'execute') then
    raise exception 'record_payment is no longer callable when signed in';
  end if;
  if has_function_privilege('anon', 'public.record_checkout_payment(uuid[], payment_method, numeric, numeric, text, uuid, text, text)', 'execute')
     or not has_function_privilege('authenticated', 'public.record_checkout_payment(uuid[], payment_method, numeric, numeric, text, uuid, text, text)', 'execute') then
    raise exception 'record_checkout_payment grants changed';
  end if;
end $$;
