-- "Also receive this stock" creates a receipt purchase order for the bill. This column ties that order to the bill,
-- and its unique index is the claim: a bill can have ONE receipt order, so a double click or a retry resumes the same
-- order instead of receiving the goods twice. (The audit log cannot be that marker: managers cannot read it.)
-- One nullable column, one unique index, a same-shop RLS guard. No logic.

alter table public.purchase_orders
  add column if not exists supplier_invoice_id uuid references public.supplier_invoices(id);

create unique index if not exists purchase_orders_one_receipt_per_bill
  on public.purchase_orders (supplier_invoice_id)
  where supplier_invoice_id is not null;

create policy purchase_orders_bill_same_shop_insert on public.purchase_orders
  as restrictive for insert to authenticated
  with check (supplier_invoice_id is null or exists (
    select 1 from public.supplier_invoices i where i.id = supplier_invoice_id and i.tenant_id = (select app.current_tenant_id())));
create policy purchase_orders_bill_same_shop_update on public.purchase_orders
  as restrictive for update to authenticated
  using (true)
  with check (supplier_invoice_id is null or exists (
    select 1 from public.supplier_invoices i where i.id = supplier_invoice_id and i.tenant_id = (select app.current_tenant_id())));
