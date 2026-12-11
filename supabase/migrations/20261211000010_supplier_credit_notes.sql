-- Supplier credit notes + duplicate-bill lookup. TABLES, COLUMNS, INDEXES AND RLS ONLY: no function is created or
-- replaced (the existing confirm_supplier_invoice is untouched and still confirms ordinary invoices). Everything that
-- decides or calculates for a credit note is TypeScript (lib/supplier-bills/credit-note-confirm.ts).
--
-- 1. supplier_invoices.document_type may be 'credit_note'.
-- 2. Index for the supplier + total + date duplicate lookup.
-- 3. expenses.supplier_invoice_id: the expense a bill created, UNIQUE. It is the idempotency key: a retry finds the
--    expense the first try made instead of creating a second one.
-- 4. A credit note's confirmation is a status flip the owner/manager may make through RLS only when it is a
--    needs_review CREDIT NOTE becoming confirmed with its own expense attached (the old policy forbids any write that
--    ends in "confirmed"; the invoice path still goes through the trusted RPC).

alter table public.supplier_invoices drop constraint if exists supplier_invoices_document_type_check;
alter table public.supplier_invoices add constraint supplier_invoices_document_type_check
  check (
    document_type is null
    or document_type in ('supplier_invoice', 'credit_note', 'receipt', 'delivery_note', 'quote', 'statement', 'other')
  );

create index if not exists supplier_invoices_duplicate_lookup
  on public.supplier_invoices (tenant_id, supplier_id, total, invoice_date)
  where status in ('confirmed', 'needs_review');

alter table public.expenses
  add column if not exists supplier_invoice_id uuid references public.supplier_invoices(id);

create unique index if not exists expenses_one_per_supplier_bill
  on public.expenses (supplier_invoice_id)
  where supplier_invoice_id is not null;

-- an expense may only point at a bill of its own shop
create policy expenses_bill_same_shop_insert on public.expenses
  as restrictive for insert to authenticated
  with check (supplier_invoice_id is null or exists (
    select 1 from public.supplier_invoices i where i.id = supplier_invoice_id and i.tenant_id = (select app.current_tenant_id())));
create policy expenses_bill_same_shop_update on public.expenses
  as restrictive for update to authenticated
  using (true)
  with check (supplier_invoice_id is null or exists (
    select 1 from public.supplier_invoices i where i.id = supplier_invoice_id and i.tenant_id = (select app.current_tenant_id())));

create policy supplier_invoices_confirm_credit_note on public.supplier_invoices
  for update to authenticated
  using (
    tenant_id = (select app.current_tenant_id())
    and (select app.current_user_role()) in ('owner', 'manager')
    and status = 'needs_review'
    and document_type = 'credit_note'
  )
  with check (
    tenant_id = (select app.current_tenant_id())
    and (select app.current_user_role()) in ('owner', 'manager')
    and status = 'confirmed'
    and document_type = 'credit_note'
    and supplier_id is not null
    and confirmed_at is not null
    and confirmed_by = (select app.current_app_user_id())
    and exists (
      select 1 from public.expenses e
       where e.id = supplier_invoices.expense_id
         and e.tenant_id = (select app.current_tenant_id())
         and e.supplier_invoice_id = supplier_invoices.id
    )
  );
