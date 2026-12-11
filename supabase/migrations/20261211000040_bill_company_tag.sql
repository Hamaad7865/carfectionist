-- Tag each supplier bill (and the expense it creates) to the company that was billed, so input VAT can be
-- reported per company for the VAT return. Two nullable columns + restrictive RLS guards (a bill may only point at
-- a company of its own shop). No logic. Null = "not tagged": a one-company shop never needs to set it.

alter table public.supplier_invoices
  add column if not exists legal_entity_id uuid references public.legal_entities(id);
alter table public.expenses
  add column if not exists legal_entity_id uuid references public.legal_entities(id);

create index if not exists expenses_company_date
  on public.expenses (tenant_id, legal_entity_id, expense_date)
  where legal_entity_id is not null;

create policy supplier_invoices_company_same_shop_insert on public.supplier_invoices
  as restrictive for insert to authenticated
  with check (legal_entity_id is null or exists (
    select 1 from public.legal_entities e where e.id = legal_entity_id and e.tenant_id = (select app.current_tenant_id())));
create policy supplier_invoices_company_same_shop_update on public.supplier_invoices
  as restrictive for update to authenticated
  using (true)
  with check (legal_entity_id is null or exists (
    select 1 from public.legal_entities e where e.id = legal_entity_id and e.tenant_id = (select app.current_tenant_id())));

create policy expenses_company_same_shop_insert on public.expenses
  as restrictive for insert to authenticated
  with check (legal_entity_id is null or exists (
    select 1 from public.legal_entities e where e.id = legal_entity_id and e.tenant_id = (select app.current_tenant_id())));
create policy expenses_company_same_shop_update on public.expenses
  as restrictive for update to authenticated
  using (true)
  with check (legal_entity_id is null or exists (
    select 1 from public.legal_entities e where e.id = legal_entity_id and e.tenant_id = (select app.current_tenant_id())));
