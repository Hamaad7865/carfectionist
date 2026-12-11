-- Supplier credit notes + duplicate-bill lookup.
--
-- 1. supplier_invoices.document_type may now be 'credit_note' (a supplier return/credit bill).
-- 2. confirm_supplier_invoice (SAME signature, so this REPLACES it: no stale overload) records a
--    credit note as a NEGATIVE due expense so it nets off what is owed and off the P&L. The only
--    SQL change is the sign (v_sign) and the wording; the rule that decides "is this a duplicate"
--    stays in TypeScript (review-math.ts findDuplicateBills) with the unique index as a backstop.
-- 3. Index for the supplier + total + date duplicate lookup.
-- Additive: no data is rewritten.

alter table public.supplier_invoices drop constraint if exists supplier_invoices_document_type_check;
alter table public.supplier_invoices add constraint supplier_invoices_document_type_check
  check (
    document_type is null
    or document_type in ('supplier_invoice', 'credit_note', 'receipt', 'delivery_note', 'quote', 'statement', 'other')
  );

create index if not exists supplier_invoices_duplicate_lookup
  on public.supplier_invoices (tenant_id, supplier_id, total, invoice_date)
  where status in ('confirmed', 'needs_review');

create or replace function public.confirm_supplier_invoice(
  p_invoice_id uuid,
  p_supplier_id uuid,
  p_lines jsonb
)
returns public.supplier_invoices
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_tenant uuid := app.current_tenant_id();
  v_invoice public.supplier_invoices;
  v_line public.supplier_invoice_lines;
  v_product public.products;
  v_expense public.expenses;
  v_actor uuid := app.current_app_user_id();
  v_input record;
  v_expected_lines integer;
  v_input_lines integer;
  v_distinct_lines integer;
  v_old_cost numeric(12,4);
  v_alias text;
  v_sign integer := 1;
begin
  if v_tenant is null then
    raise exception 'no tenant context';
  end if;
  perform app.require_role('owner', 'manager');

  if p_supplier_id is null then
    raise exception 'select a supplier';
  end if;
  if not exists (
    select 1 from public.suppliers where id = p_supplier_id and tenant_id = v_tenant
  ) then
    raise exception 'supplier does not belong to this tenant';
  end if;

  select * into v_invoice
    from public.supplier_invoices
   where id = p_invoice_id and tenant_id = v_tenant
   for update;
  if not found then
    raise exception 'supplier invoice not found';
  end if;

  if v_invoice.status = 'confirmed' then
    return v_invoice;
  end if;
  if v_invoice.status <> 'needs_review' then
    raise exception 'supplier invoice is not ready for confirmation';
  end if;
  if coalesce(v_invoice.document_type, '') not in ('supplier_invoice', 'credit_note') then
    raise exception 'the document is not a supplier invoice or credit note';
  end if;
  -- A supplier credit note takes money off what we owe: its expense row is negative.
  v_sign := case when v_invoice.document_type = 'credit_note' then -1 else 1 end;
  if v_invoice.invoice_number is null or btrim(v_invoice.invoice_number) = '' then
    raise exception 'invoice number is required';
  end if;
  if v_invoice.invoice_date is null then
    raise exception 'invoice date is required';
  end if;
  if v_invoice.subtotal is null or v_invoice.vat_amount is null or v_invoice.total is null then
    raise exception 'invoice totals are incomplete';
  end if;
  if coalesce(v_invoice.currency, 'MUR') <> 'MUR' then
    raise exception 'only MUR supplier invoices can be confirmed';
  end if;

  if jsonb_typeof(p_lines) <> 'array' then
    raise exception 'invoice lines must be an array';
  end if;

  select count(*), count(distinct (e->>'line_id')::uuid)
    into v_input_lines, v_distinct_lines
    from jsonb_array_elements(p_lines) e;
  select count(*) into v_expected_lines
    from public.supplier_invoice_lines
   where invoice_id = v_invoice.id and tenant_id = v_tenant;

  if v_input_lines <> v_expected_lines or v_distinct_lines <> v_expected_lines then
    raise exception 'every invoice line must be reviewed exactly once';
  end if;

  if exists (
    select 1
      from jsonb_array_elements(p_lines) e
     where not exists (
       select 1 from public.supplier_invoice_lines l
        where l.id = (e->>'line_id')::uuid
          and l.invoice_id = v_invoice.id
          and l.tenant_id = v_tenant
     )
  ) then
    raise exception 'an invoice line does not belong to this invoice';
  end if;

  if exists (
    select 1
      from jsonb_array_elements(p_lines) e
      join public.supplier_invoice_lines l on l.id = (e->>'line_id')::uuid
      left join public.products p on p.id = nullif(e->>'product_id', '')::uuid
     where (e->>'apply_cost')::boolean
       and (nullif(e->>'product_id', '') is null or p.id is null or p.tenant_id <> v_tenant)
  ) then
    raise exception 'every selected cost update must have a product in this tenant';
  end if;

  if exists (
    select 1
      from jsonb_array_elements(p_lines) e
     where nullif(e->>'product_id', '') is not null
       and not exists (
         select 1 from public.products p
          where p.id = (e->>'product_id')::uuid and p.tenant_id = v_tenant
       )
  ) then
    raise exception 'a matched product does not belong to this tenant';
  end if;

  if exists (
    select nullif(e->>'product_id', '')::uuid
      from jsonb_array_elements(p_lines) e
     where coalesce((e->>'apply_cost')::boolean, false)
       and nullif(e->>'product_id', '') is not null
     group by 1
    having count(*) > 1
  ) then
    raise exception 'select only one cost line per product';
  end if;

  for v_input in
    select
      (e->>'line_id')::uuid as line_id,
      nullif(e->>'product_id', '')::uuid as product_id,
      coalesce((e->>'apply_cost')::boolean, false) as apply_cost
    from jsonb_array_elements(p_lines) e
  loop
    select * into v_line
      from public.supplier_invoice_lines
     where id = v_input.line_id
       and invoice_id = v_invoice.id
       and tenant_id = v_tenant
     for update;

    if v_input.product_id is not null then
      select * into v_product
        from public.products
       where id = v_input.product_id and tenant_id = v_tenant
       for update;

      v_alias := btrim(lower(regexp_replace(v_line.raw_description, '[^[:alnum:]]+', ' ', 'g')));
      if v_alias <> '' then
        insert into public.supplier_product_aliases (
          tenant_id, supplier_id, product_id, normalized_alias, supplier_sku
        ) values (
          v_tenant, p_supplier_id, v_product.id, v_alias, nullif(btrim(v_line.supplier_sku), '')
        )
        on conflict (tenant_id, supplier_id, normalized_alias)
        do update
          set product_id = excluded.product_id,
              supplier_sku = excluded.supplier_sku,
              updated_at = now();
      end if;
    end if;

    v_old_cost := case when v_input.product_id is null then null else v_product.cost_price end;
    update public.supplier_invoice_lines
       set product_id = v_input.product_id,
           previous_cost = v_old_cost,
           apply_cost = v_input.apply_cost and v_input.product_id is not null,
           match_method = case when v_input.product_id is null then 'none' else 'manual' end
     where id = v_line.id;

    if v_input.apply_cost and v_input.product_id is not null then
      insert into public.product_cost_history (
        tenant_id, product_id, supplier_id, old_cost, new_cost,
        source_type, source_id, changed_by
      ) values (
        v_tenant, v_product.id, p_supplier_id, v_product.cost_price, v_line.unit_cost,
        'supplier_invoice', v_invoice.id, v_actor
      );
      update public.products
         set cost_price = v_line.unit_cost
       where id = v_product.id and tenant_id = v_tenant;
    end if;
  end loop;

  insert into public.expenses (
    tenant_id, category, description, amount, vat_amount, status,
    expense_date, supplier_id, receipt_path, created_by
  ) values (
    v_tenant,
    'Supplies',
    case
      when v_invoice.invoice_number is not null
        then (case when v_sign < 0 then 'Supplier credit note ' else 'Supplier invoice ' end) || v_invoice.invoice_number
      else case when v_sign < 0 then 'Supplier credit note' else 'Supplier invoice' end
    end,
    v_invoice.subtotal * v_sign,
    v_invoice.vat_amount * v_sign,
    'due',
    v_invoice.invoice_date,
    p_supplier_id,
    v_invoice.file_paths[1],
    v_actor
  )
  returning * into v_expense;

  update public.supplier_invoices
     set supplier_id = p_supplier_id,
         expense_id = v_expense.id,
         status = 'confirmed',
         confirmed_by = v_actor,
         confirmed_at = now()
   where id = v_invoice.id
  returning * into v_invoice;

  insert into public.audit_events (
    tenant_id, actor_id, event_type, ref_type, ref_id, payload
  ) values (
    v_tenant,
    v_actor,
    'supplier_invoice.confirmed',
    'supplier_invoice',
    v_invoice.id,
    jsonb_build_object(
      'supplier_id', p_supplier_id,
      'invoice_number', v_invoice.invoice_number,
      'kind', v_invoice.document_type,
      'expense_id', v_expense.id,
      'total', v_invoice.total,
      'cost_updates', (
        select count(*) from public.supplier_invoice_lines
         where invoice_id = v_invoice.id and apply_cost
      )
    )
  );

  return v_invoice;
end
$$;

revoke execute on function public.confirm_supplier_invoice(uuid, uuid, jsonb) from public;
grant execute on function public.confirm_supplier_invoice(uuid, uuid, jsonb) to authenticated;

revoke execute on function public.confirm_supplier_invoice(uuid, uuid, jsonb) from anon;
