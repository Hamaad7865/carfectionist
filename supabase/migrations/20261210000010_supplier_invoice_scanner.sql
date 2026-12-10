-- Supplier invoice scanner: permanent proof, reviewed extraction, and atomic
-- cost/expense confirmation. Cost updates here never create stock movements.

alter table public.business_settings
  add column if not exists supplier_invoice_target_margin_pct numeric(5,2)
    not null default 30.00
    check (supplier_invoice_target_margin_pct >= 0 and supplier_invoice_target_margin_pct <= 100);

comment on column public.business_settings.supplier_invoice_target_margin_pct is
  'Minimum target gross margin (%) shown while reviewing supplier-invoice cost changes.';

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'supplier-invoices',
  'supplier-invoices',
  false,
  15728640,
  array[
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/heic',
    'image/heif',
    'application/pdf'
  ]
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create table public.supplier_invoices (
  id                 uuid primary key default gen_random_uuid(),
  tenant_id          uuid not null references public.business_settings(id) on delete cascade,
  supplier_id        uuid references public.suppliers(id),
  status             text not null default 'processing'
    check (status in ('processing', 'needs_review', 'confirmed', 'rejected', 'failed', 'discarded')),
  document_type      text
    check (
      document_type is null
      or document_type in ('supplier_invoice', 'receipt', 'delivery_note', 'quote', 'statement', 'other')
    ),
  invoice_number     text,
  invoice_date       date,
  currency           char(3) not null default 'MUR',
  prices_include_vat boolean,
  subtotal           numeric(12,2),
  vat_amount         numeric(12,2),
  total              numeric(12,2),
  file_paths         text[] not null,
  raw_extraction     jsonb not null default '{}'::jsonb,
  warnings           jsonb not null default '[]'::jsonb,
  engine             text,
  model              text,
  error              text,
  expense_id         uuid unique references public.expenses(id),
  created_by         uuid references public.app_users(id),
  confirmed_by       uuid references public.app_users(id),
  confirmed_at       timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  check (cardinality(file_paths) > 0),
  check (status <> 'confirmed' or (supplier_id is not null and expense_id is not null and confirmed_at is not null))
);

create unique index supplier_invoices_confirmed_duplicate
  on public.supplier_invoices (tenant_id, supplier_id, lower(btrim(invoice_number)))
  where status = 'confirmed' and invoice_number is not null;

create index supplier_invoices_tenant_status
  on public.supplier_invoices (tenant_id, status, created_at desc);
create index supplier_invoices_tenant_supplier
  on public.supplier_invoices (tenant_id, supplier_id, invoice_date desc);

create trigger trg_supplier_invoices_updated
  before update on public.supplier_invoices
  for each row execute function app.set_updated_at();

create table public.supplier_invoice_lines (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references public.business_settings(id) on delete cascade,
  invoice_id       uuid not null references public.supplier_invoices(id) on delete cascade,
  line_no          integer not null check (line_no > 0),
  raw_description  text not null,
  supplier_sku     text,
  qty              numeric(12,3) not null check (qty > 0),
  unit              text,
  unit_cost        numeric(12,4) not null check (unit_cost >= 0),
  line_total       numeric(12,2) not null check (line_total >= 0),
  product_id       uuid references public.products(id),
  match_method     text
    check (match_method is null or match_method in ('alias', 'supplier_sku', 'barcode', 'name', 'manual', 'none')),
  match_confidence numeric(5,4) check (match_confidence is null or match_confidence between 0 and 1),
  previous_cost    numeric(12,4),
  apply_cost       boolean not null default false,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (invoice_id, line_no)
);

create index supplier_invoice_lines_invoice
  on public.supplier_invoice_lines (invoice_id, line_no);
create index supplier_invoice_lines_product
  on public.supplier_invoice_lines (tenant_id, product_id);

create trigger trg_supplier_invoice_lines_updated
  before update on public.supplier_invoice_lines
  for each row execute function app.set_updated_at();

create table public.supplier_product_aliases (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references public.business_settings(id) on delete cascade,
  supplier_id      uuid not null references public.suppliers(id) on delete cascade,
  product_id       uuid not null references public.products(id) on delete cascade,
  normalized_alias text not null,
  supplier_sku     text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  check (btrim(normalized_alias) <> ''),
  unique (tenant_id, supplier_id, normalized_alias)
);

create index supplier_product_alias_sku
  on public.supplier_product_aliases (tenant_id, supplier_id, lower(btrim(supplier_sku)))
  where supplier_sku is not null;
create index supplier_product_alias_product
  on public.supplier_product_aliases (tenant_id, product_id);

create trigger trg_supplier_product_aliases_updated
  before update on public.supplier_product_aliases
  for each row execute function app.set_updated_at();

create table public.product_cost_history (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.business_settings(id) on delete cascade,
  product_id  uuid not null references public.products(id),
  supplier_id uuid references public.suppliers(id),
  old_cost    numeric(12,4) not null,
  new_cost    numeric(12,4) not null check (new_cost >= 0),
  source_type text not null
    check (source_type in ('supplier_invoice', 'purchase_order', 'manual')),
  source_id   uuid,
  changed_by  uuid references public.app_users(id),
  changed_at  timestamptz not null default now()
);

create index product_cost_history_product
  on public.product_cost_history (tenant_id, product_id, changed_at desc);
create index product_cost_history_source
  on public.product_cost_history (tenant_id, source_type, source_id);
create index product_cost_history_supplier
  on public.product_cost_history (tenant_id, supplier_id, changed_at desc);

create trigger trg_product_cost_history_append_only
  before update or delete on public.product_cost_history
  for each row execute function app.forbid_mutation();

-- Draft scanner writes are limited to the Purchases roles. Confirmation and
-- cost history stay RPC-only; direct client writes cannot bypass review.
alter table public.supplier_invoices          enable row level security;
alter table public.supplier_invoice_lines    enable row level security;
alter table public.supplier_product_aliases  enable row level security;
alter table public.product_cost_history      enable row level security;

create policy supplier_invoices_select on public.supplier_invoices
  for select to authenticated
  using (
    tenant_id = (select app.current_tenant_id())
    and (select app.current_user_role()) in ('owner', 'manager', 'accountant')
  );
create policy supplier_invoices_insert on public.supplier_invoices
  for insert to authenticated
  with check (
    tenant_id = (select app.current_tenant_id())
    and (select app.current_user_role()) in ('owner', 'manager', 'accountant')
    and status = 'processing'
    and supplier_id is null
    and expense_id is null
    and confirmed_at is null
    and confirmed_by is null
    and (created_by is null or created_by = (select app.current_app_user_id()))
    and not exists (
      select 1
        from unnest(file_paths) as p(path)
       where split_part(p.path, '/', 1) <> (select app.current_tenant_id())::text
          or position('..' in p.path) > 0
    )
  );
create policy supplier_invoices_update on public.supplier_invoices
  for update to authenticated
  using (
    tenant_id = (select app.current_tenant_id())
    and (select app.current_user_role()) in ('owner', 'manager', 'accountant')
    and status <> 'confirmed'
  )
  with check (
    tenant_id = (select app.current_tenant_id())
    and status <> 'confirmed'
    and (
      supplier_id is null
      or exists (
        select 1 from public.suppliers s
         where s.id = supplier_id
           and s.tenant_id = (select app.current_tenant_id())
      )
    )
    and (created_by is null or created_by = (select app.current_app_user_id()))
    and confirmed_by is null
    and expense_id is null
    and (
      status <> 'discarded'
      or (select app.current_user_role()) in ('owner', 'manager')
    )
    and not exists (
      select 1
        from unnest(file_paths) as p(path)
       where split_part(p.path, '/', 1) <> (select app.current_tenant_id())::text
          or position('..' in p.path) > 0
    )
  );

create policy supplier_invoice_lines_select on public.supplier_invoice_lines
  for select to authenticated
  using (
    tenant_id = (select app.current_tenant_id())
    and (select app.current_user_role()) in ('owner', 'manager', 'accountant')
  );
create policy supplier_invoice_lines_insert on public.supplier_invoice_lines
  for insert to authenticated
  with check (
    tenant_id = (select app.current_tenant_id())
    and (select app.current_user_role()) in ('owner', 'manager', 'accountant')
    and exists (
      select 1 from public.supplier_invoices i
       where i.id = invoice_id
         and i.tenant_id = (select app.current_tenant_id())
         and i.status <> 'confirmed'
    )
    and (
      product_id is null
      or exists (
        select 1 from public.products p
         where p.id = product_id
           and p.tenant_id = (select app.current_tenant_id())
      )
    )
  );
create policy supplier_invoice_lines_update on public.supplier_invoice_lines
  for update to authenticated
  using (
    tenant_id = (select app.current_tenant_id())
    and (select app.current_user_role()) in ('owner', 'manager', 'accountant')
    and exists (
      select 1 from public.supplier_invoices i
       where i.id = invoice_id
         and i.tenant_id = (select app.current_tenant_id())
         and i.status <> 'confirmed'
    )
  )
  with check (
    tenant_id = (select app.current_tenant_id())
    and (
      product_id is null
      or exists (
        select 1 from public.products p
         where p.id = product_id
           and p.tenant_id = (select app.current_tenant_id())
      )
    )
  );
create policy supplier_invoice_lines_delete on public.supplier_invoice_lines
  for delete to authenticated
  using (
    tenant_id = (select app.current_tenant_id())
    and (select app.current_user_role()) in ('owner', 'manager', 'accountant')
    and exists (
      select 1 from public.supplier_invoices i
       where i.id = invoice_id
         and i.tenant_id = (select app.current_tenant_id())
         and i.status <> 'confirmed'
    )
  );

create policy supplier_product_aliases_select on public.supplier_product_aliases
  for select to authenticated
  using (
    tenant_id = (select app.current_tenant_id())
    and (select app.current_user_role()) in ('owner', 'manager', 'accountant')
  );

create policy product_cost_history_select on public.product_cost_history
  for select to authenticated
  using (
    tenant_id = (select app.current_tenant_id())
    and (select app.current_user_role()) in ('owner', 'manager', 'accountant')
  );

grant select, insert, update on public.supplier_invoices to authenticated;
grant select, insert, update, delete on public.supplier_invoice_lines to authenticated;
grant select on public.supplier_product_aliases to authenticated;
grant select on public.product_cost_history to authenticated;

create policy supplier_invoices_storage_read on storage.objects
  for select to authenticated
  using (
    bucket_id = 'supplier-invoices'
    and (storage.foldername(name))[1] = (select app.current_tenant_id())::text
    and (select app.current_user_role()) in ('owner', 'manager', 'accountant')
  );
create policy supplier_invoices_storage_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'supplier-invoices'
    and (storage.foldername(name))[1] = (select app.current_tenant_id())::text
    and (select app.current_user_role()) in ('owner', 'manager', 'accountant')
  );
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
  if v_invoice.document_type <> 'supplier_invoice' then
    raise exception 'the document is not a supplier invoice';
  end if;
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
        then 'Supplier invoice ' || v_invoice.invoice_number
      else 'Supplier invoice'
    end,
    v_invoice.subtotal,
    v_invoice.vat_amount,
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
