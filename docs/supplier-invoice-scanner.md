# Supplier Invoice Scanner

## Outcome

The scanner turns one supplier document (multiple photos or a PDF) into a private proof,
an extracted draft, reviewed product matches, and one atomic confirmation. Confirmation:

1. records the supplier bill as a due expense;
2. records aliases confirmed for that supplier;
3. writes insert-only product cost history for selected lines;
4. updates only the selected product costs;
5. creates no stock movement.

The design uses the Carfection “proof desk”: the permanent document stays visible beside
a denser review ledger. The signature element is the new-cost column with its current
margin and an immediate suggested selling price, so a manager reviews consequence rather
than just OCR text.

## Engine flow

```text
camera / drop / PDF
        |
        v
2000px client JPEG -> private supplier-invoices/<tenant>/...
        |
        v
Gemini 3.5 Flash Lite REST + strict JSON schema
        |
        +--> reject non-invoices
        |
        v
VAT-exclusive line normalisation + visible warnings
        |
        +--> VAT / BRN / name supplier match
        +--> learned alias / supplier SKU / barcode / name product match
        |
        v
owner or manager review
        |
        v
confirm_supplier_invoice RPC -> expense + aliases + history + selected costs
```

`InvoiceReader` is the swappable boundary. The production adapter uses
`generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent`
with fetch, inline base64 pages, `responseMimeType: application/json`, and a strict
response schema. A missing server-only `GEMINI_API_KEY` is a deliberate configuration
state, not a fallback engine. `GEMINI_MODEL` can override the verified
`gemini-3.5-flash-lite` default after the replacement model is checked with ListModels and
the recorded/live reader fixtures.

## Routes and screens

| Route | Job | EasyUI source |
|---|---|---|
| `/purchases/invoices` | KPI overview, status tabs, searchable invoice list | Stat Card + StatGrid, Animated Tabs, adapted Advanced Data Table, Badge |
| `/purchases/invoices/new` | Camera/drop capture, upload, read progress | Animated File Upload, Stepper, AI Agent Activity, Loader, Morphing Button |
| `/purchases/invoices/[id]` | Proof beside supplier/line review and atomic confirm | Density Lens, Combobox, DateField, DrawCheckbox, Selection Basket, Peek Card, Morphing Button, SettleModal |
| `/products` expanded row | Cost trend and proof-backed insert-only history | Interactive Area Chart, Expandable Data Row, Sheet |

Registry components live in `apps/web/src/components/easyui/`; existing shared
`components/ui/badge.tsx`, `form.tsx`, `sheet.tsx`, `skeleton.tsx`, and the adapted
`advanced-data-table.tsx` / `morphing-button.tsx` are reused without replacement.

## Data and write boundary

Migration `20261210000010_supplier_invoice_scanner.sql` adds:

- private 15 MB `supplier-invoices` bucket;
- `supplier_invoices` and `supplier_invoice_lines`;
- supplier/product learned aliases;
- append-only `product_cost_history`;
- `business_settings.supplier_invoice_target_margin_pct` (default 30%);
- `confirm_supplier_invoice(invoice, supplier, reviewed lines)`.

The scanner RPC validates tenant ownership, supplier/product foreign references, invoice
state, line completeness, selected-product uniqueness, and the partial duplicate key
(supplier + invoice number). All amounts crossing the RPC remain in rupees. The client
keeps header amounts in integer cents and unit costs as ten-thousandth-rupee integers.

## Validation

Tests use a recorded Gemini JSON fixture and never call the live API. They cover:

- strict extraction-schema rejection;
- VAT-inclusive normalisation;
- visible line/VAT/total warnings;
- supplier and product match precedence;
- cost-change and target-margin maths;
- confirmation payload completeness, real dates, and one update per product.

`gemini.live.test.ts` is opt-in: it skips unless `GEMINI_API_KEY` and the three
`GEMINI_LIVE_*` fixture paths are supplied. It calls the reader itself against one
photo-like invoice PNG, the same invoice as PDF, and a non-invoice PNG; it does not
use Supabase.

The migration is intentionally not pushed by this worktree. No production data or number
series is touched during implementation or validation.

## Rollout

1. Push `20261210000010_supplier_invoice_scanner.sql` outside trading hours after review.
2. Set `GEMINI_API_KEY` on the server/Cloudflare Worker. In local development, copy the
   example value into `apps/web/.env.local`. Set `GEMINI_MODEL` only when intentionally
   overriding the verified default.
3. Confirm the tenant margin target in Settings → Business profile.
4. Scan one known bill and retain it in `needs_review`; verify the proof opens.
5. Confirm a small, reversible cost selection and verify the due expense plus product
   history link. There is intentionally no stock receipt in this flow.
