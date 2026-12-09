# Landmines

Things that work today but break **quietly** if you touch them without knowing why they are the way
they are. Each entry says what it is, where it lives, what the symptom looks like, and how to switch
it off. Read the relevant entry before changing the file it points at.

Background: opening a document used to take **3.2–4.3 s** on the live site. The database (Supabase)
is in **AWS eu-central-1 (Frankfurt)**; from Mauritius a round trip to it is **~230 ms**, and the
document page made ~20 reads one after another. After the work below it is **~0.35–1.1 s** (measured
with a browser script on `app.hazsoftware.com`, so that figure includes the script's own click
overhead). Every landmine here is a cost of getting there.

How to re-measure (do this before and after touching anything below): open the Sales list on the
live site, click 5 rows you have not hovered after letting the list sit ~9 s, and time click → the
document's `<h2>` appearing inside `[data-document-drawer]`. Compare against the numbers above.

---

## 1. Prefetched documents can be up to 30 s stale

- **Where:** `apps/web/next.config.ts` → `experimental.staleTimes: { dynamic: 0, static: 30 }`.
- **What:** a document warmed by hover or the background preload is reused by the click for 30 s
  (Next's default for a full prefetch is 5 **minutes** — we cut it down on purpose).
- **Symptom:** a payment or edit made on **another device** (the tablet POS, another browser) does
  not show on a document you open within that window. The database still validates every write, so
  no wrong payment can go through — the *screen* is just old.
- **Keep:** `freshMs` in `intent-prefetch.ts` (20 s) must stay **below** this number, or a re-hover
  will not refetch an entry that has already expired and the click goes cold.
- **UNVERIFIED:** Next is documented to drop prefetched entries when a Server Action calls
  `revalidatePath` or the page calls `router.refresh()`, so **your own** edits should show at once.
  Nobody has proved that in this app. Test it (record a payment, reopen the document inside 30 s)
  before relying on it.
- **Switch off:** delete the `staleTimes` block (back to Next's 5 min — worse) **or** remove hover /
  preload (landmine 2) so nothing is prefetched at all.

## 2. The background preload does a lot of speculative work

- **Where:** `features/documents/DocumentsDataTable.tsx` (`WarmVisibleDocuments`, `onRowIntent`),
  `features/documents/intent-prefetch.ts`.
- **What:** ~0.8 s after the Sales list appears it fetches the issued documents on screen, top
  first, **two at a time** (cap 30, give up on one after 8 s). Hovering a row (rest ≥ 90 ms) or
  pressing it warms that row too. Each warm-up is a **full server render ≈ 10 database reads**, so a
  list view can cost ~300 reads even if you open nothing. Paging, sorting and search results change
  the visible rows and queue more.
- **Symptom of getting it wrong:** clicks get *slower* than before the preload. We shipped it firing
  a document every 250 ms with no waiting; ~25 renders hit the database at once and early clicks
  took **1.6–2.8 s** live. The fix was the concurrency cap.
- **Do not:** raise `concurrency`, lower `gapMs`, or raise `max` without re-measuring on the **live**
  site (local dev hides this — see landmine 6).
- **Skipped on purpose:** drafts (they open the editor, not the panel), slow / data-saver
  connections (`worthWarming`), and any time the URL is not exactly `/sales`
  (the queue pauses while a document is open).
- **Phones / metered data:** each warm-up downloads a document's data. Only 2G / data-saver is
  skipped.
- **Only the Sales list does this.** Other lists (jobs, customers, …) and the linked-document chips
  are not warmed on hover.
- **Switch off:** remove `<WarmVisibleDocuments … />` (background) and/or `onRowIntent` (hover) from
  `DocumentsDataTable.tsx`. Nothing else depends on them.
- **Tests:** `intent-prefetch.test.ts` pins the timing rules (rest delay, dedupe window, queue
  order, concurrency, give-up).

## 3. There is a speed floor that no code can fix

- A click on a document that was **not** preloaded still takes **~1 s**: the browser → Cloudflare →
  Worker (Frankfurt) → back trip is physically ~250–300 ms each way before any work happens.
- The only ways below that are *preloading* (landmines 1–2) or a database region closer to Mauritius
  (not investigated — measure the round trip from Mauritius to a candidate region before moving, and
  remember landmine 4 if you do).
- The first click within ~1 s of the list appearing is always cold; the queue has not started yet.

## 4. The Worker is pinned to Frankfurt

- **Where:** `apps/web/wrangler.jsonc` → `"placement": { "region": "aws:eu-central-1" }`.
- **Why:** by default a Worker runs next to the *user*, i.e. ~230 ms from the database per query.
  Placed next to Supabase each query is a few ms and the long hop is paid once per request. Smart
  Placement was rejected: it only considers locations the Worker already runs in, so it cannot help a
  one-location shop.
- **Symptom if it goes stale:** if the Supabase project is ever moved to another region, nothing
  errors — the app just silently goes back to taking seconds per page. **Change this value in the
  same change that moves the database.**
- A placement hint is a preference, not a guarantee (Cloudflare balances at very high volume).
- Static assets the browser requests directly are still served from the nearest edge; assets the
  Worker reads through the `ASSETS` binding come from wherever the Worker runs.
- Anything else the Worker calls (WhatsApp, email, Browser Rendering for PDFs) now starts from
  Frankfurt; fine today, worth knowing if a provider is region-sensitive.
- **Switch off:** delete the `placement` line and redeploy.

## 5. Queries now run in parallel — more pressure, more speculative reads

- **Where:** `lib/supabase/queries/document.ts` (`getDocumentDetail`: the `load…` helpers and the one
  `Promise.all`), `app/(app)/sales/[id]/page.tsx` (first batch + `loadGroupParts` / `loadShopName`),
  `lib/supabase/queries/flow.ts` (`getDealFlow`), `lib/supabase/queries/document-links.ts`
  (`loadSale`).
- **What:** reads that depend only on the document are asked **together**; the chain went from ~20
  round trips to a handful.
- **Cost 1 — database pressure.** One page view now opens many connections at once. Many users
  opening documents together (or the preload, landmine 2) can queue at the database pool. If pages
  get slow under load, look here first.
- **Cost 2 — wasted reads.** Some answers are fetched speculatively and thrown away: the deal-flow
  read for a credit note, the invoice/certificate reads when the document's job turns out to be
  unreadable.
- **Rule when editing:** a query that needs another's *result* goes **inside** that branch, not
  after the `Promise.all` — otherwise you rebuild the slow chain one hop at a time. Supabase
  builders only fire when awaited, so building one early costs nothing; awaiting it early does.
- **`getDealFlow` is pinned by tests** (`flow.test.ts` + `__snapshots__/flow.test.ts.snap`): 21
  scenarios recorded from the original one-query-at-a-time resolver, plus a ≤ 3 round-trip bound.
  **Do not run `vitest -u` to make a failing snapshot pass** — read the diff; a changed snapshot is a
  changed *rule* (which job / quote / invoice a document resolves to).
- **`getDocumentDetail` has NO dedicated test.** It was checked by loading real documents, not by
  diffing outputs. The harness in `flow.test.ts` (in-memory fake database with a latency clock that
  counts sequential round trips) is reusable — build the same kind of test before refactoring
  `document.ts` again.

## 6. Prefetch only exists in production builds, and rests on an internal Next API

- **Where:** `DocumentsDataTable.tsx` imports `PrefetchKind` from
  `next/dist/client/components/router-reducer/router-reducer-types` and calls
  `router.prefetch(href, { kind: PrefetchKind.FULL })`.
- **Fragile:** that import path and the `FULL` kind are not public API. A Next upgrade can rename or
  change them. After **any** Next upgrade, re-run the live timing (top of this file) — if clicks are
  back to ~1–4 s, this is the first suspect. Next 16.2.10 today.
- **`next dev` does not prefetch at all**, so you cannot see this feature locally in dev. To test:
  `npx next build --webpack` then `npx next start -p 3000` from `apps/web`. (`next start` warns
  that `output: "standalone"` is unsupported; it still serves, which is enough for this.) Local
  timings are inflated by the ~230 ms to the database and by HTTP/1.1's 6-connection limit, so
  confirm on the live site.
- **Finish detection uses the browser's resource-timing log** (`requestFinished`): an entry whose
  URL contains the document's path with a `responseEnd` counts as done. If the log is full or the
  browser doesn't report it, the queue falls back to its 8 s give-up and just runs slowly — it does
  not break. A repeated warm-up of the same document can be mis-seen as finished from the earlier
  entry, which only loosens the concurrency cap for that one.
- **Only tested in Chrome / Edge.** Safari and Firefox are untested.

---

## The document panel (intercepting route) — same feature family

The half-screen panel that opens when you click a document is a Next.js intercepting route:
`app/(app)/@drawer/(.)sales/[id]/…` + `features/documents/DocumentDrawer.tsx`. A refresh, a shared
link or a new tab still gets the normal full page (`app/(app)/sales/[id]/page.tsx`, the same code).

- **`[id]` also matches `/sales/new` and `/sales/counter`.** Next's interception rewrite runs before
  the filesystem, so an in-app click on "New document" (or the tyre-centre "New sale") is intercepted
  too — and an intercepted click only fills the `@drawer` slot, leaving the page underneath as it
  was. The drawer layout therefore renders `LoadFullPage` for any non-UUID id, which does a full load
  of that URL (full loads are never intercepted). Returning `null` there instead made the button look
  dead until a refresh (shipped once, Dec 2026). The drawer page also skips the document reads for a
  non-UUID id.
- **The drawer sits outside `sales/layout.tsx`**, so the Sales-module gate (`requireModule("/sales")`)
  is repeated in the drawer layout. Keep both.
- **It must render inside `AppShell`** (`(app)/layout.tsx` passes `{children}{drawer}`) — both shells
  wrap children in `ShopFeaturesProvider`, which the document page's buttons need.
- **`@drawer/[...catchAll]/page.tsx` exists to close the panel.** On in-app navigation a slot keeps
  its last content when nothing matches the new URL; without the catch-all the panel stays open over
  every page that follows.
- **Never put `@container` (Tailwind container queries) above anything with a `position: fixed`
  dialog** (void, send, …). Container queries apply layout containment, which turns the container
  into the containing block for fixed children — the dialog then centres on the panel, not the
  screen. That is why the page's two-column layout uses a `[data-document-drawer]` attribute
  selector (side column only at ≥ 1600 px) instead of a container query.
- **`.drawer-in` / `.drawer-fade` (`globals.css`) use `animation-fill-mode: backwards`, not `both`.**
  `both` leaves a transform effect alive after the animation, which has the same fixed-children
  effect as above.
- **Documents opened *inside* the panel swap rather than stack** (`swapDocument` → `router.replace`),
  so Esc / ✕ always return to the list. A Server-Action `redirect()` (e.g. convert to invoice) still
  pushes a history entry, so Esc after one steps back to the previous document once.
- **Esc order:** a dialog opened inside the panel gets the first Esc; the panel ignores Esc while any
  `[aria-modal="true"]` other than itself is open.
- **Draft rows link straight to `/sales/<id>/edit`** so they never open the panel just to redirect.
- **Untested:** dark mode of the panel, phone-width layout (full width), and Safari / Firefox.
