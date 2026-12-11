-- Three-way match: a supplier bill can be tied to the purchase order it bills.
-- "Invoiced" for a purchase order is DERIVED: it has a confirmed bill pointing at it. No logic here:
-- one nullable column, an index, and two restrictive RLS guards so a bill can only point at an order
-- of its own shop. Additive; nothing is rewritten.

alter table public.supplier_invoices
  add column if not exists purchase_order_id uuid references public.purchase_orders(id);

create index if not exists supplier_invoices_purchase_order
  on public.supplier_invoices (tenant_id, purchase_order_id)
  where purchase_order_id is not null;

comment on column public.supplier_invoices.purchase_order_id is
  'The purchase order this supplier bill was matched to on review (three-way match). Same shop only.';

-- Restrictive policies are ANDed with the existing permissive ones: they only ever narrow access.
create policy supplier_invoices_po_same_shop_insert on public.supplier_invoices
  as restrictive for insert to authenticated
  with check (
    purchase_order_id is null
    or exists (
      select 1 from public.purchase_orders po
       where po.id = purchase_order_id
         and po.tenant_id = (select app.current_tenant_id())
    )
  );

create policy supplier_invoices_po_same_shop_update on public.supplier_invoices
  as restrictive for update to authenticated
  using (true)
  with check (
    purchase_order_id is null
    or exists (
      select 1 from public.purchase_orders po
       where po.id = purchase_order_id
         and po.tenant_id = (select app.current_tenant_id())
    )
  );

-- The project's default ACL hands every new public table to anon. The scanner tables have no anon policy
-- (RLS already returns nothing) but the grant should not exist at all: revoke it by name.
revoke all on public.supplier_invoices from anon;
revoke all on public.supplier_invoice_lines from anon;
revoke all on public.supplier_product_aliases from anon;
revoke all on public.product_cost_history from anon;
