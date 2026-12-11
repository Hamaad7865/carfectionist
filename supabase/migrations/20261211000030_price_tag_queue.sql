-- Price tags waiting to be reprinted after a selling price changed (from the supplier-bill pricing step).
-- No logic: one table, its RLS, and the anon revoke. One WAITING tag per product (a later change updates it).

create table public.price_tag_queue (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.business_settings(id) on delete cascade,
  product_id  uuid not null references public.products(id) on delete cascade,
  old_price   numeric(12,2),
  new_price   numeric(12,2) not null check (new_price >= 0),
  source_type text not null default 'supplier_invoice' check (source_type in ('supplier_invoice', 'manual')),
  source_id   uuid,
  queued_by   uuid references public.app_users(id),
  queued_at   timestamptz not null default now(),
  printed_at  timestamptz
);

create unique index price_tag_queue_one_waiting
  on public.price_tag_queue (tenant_id, product_id)
  where printed_at is null;
create index price_tag_queue_tenant_waiting
  on public.price_tag_queue (tenant_id, queued_at desc)
  where printed_at is null;

alter table public.price_tag_queue enable row level security;

create policy price_tag_queue_select on public.price_tag_queue
  for select to authenticated
  using (tenant_id = (select app.current_tenant_id())
         and (select app.current_user_role()) in ('owner', 'manager', 'cashier'));

create policy price_tag_queue_insert on public.price_tag_queue
  for insert to authenticated
  with check (tenant_id = (select app.current_tenant_id())
              and (select app.current_user_role()) in ('owner', 'manager')
              and exists (select 1 from public.products p
                           where p.id = product_id and p.tenant_id = (select app.current_tenant_id())));

-- owner and manager only: a cashier may read and print tags but must not be able to rewrite a price or product.
create policy price_tag_queue_update on public.price_tag_queue
  for update to authenticated
  using (tenant_id = (select app.current_tenant_id())
         and (select app.current_user_role()) in ('owner', 'manager'))
  with check (tenant_id = (select app.current_tenant_id()));

create policy price_tag_queue_delete on public.price_tag_queue
  for delete to authenticated
  using (tenant_id = (select app.current_tenant_id())
         and (select app.current_user_role()) in ('owner', 'manager'));

grant select, insert, update, delete on public.price_tag_queue to authenticated;
revoke all on public.price_tag_queue from anon;
