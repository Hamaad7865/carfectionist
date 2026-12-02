-- Print on the laptop's printer from the tablet (2026-12-02).
--
-- The shop's A4 printer hangs off a laptop by USB; the tablet has no printer and the printer
-- has no Bluetooth or network. So the tablet (or the web) drops a PRINT JOB here, and a small
-- program on that laptop (the "print station", tools/print-station/) asks the web app for the
-- next job, prints the document's PDF silently, and says how it went.
--
--   print_stations — one row per paired laptop. The program holds a random key; only its
--                    SHA-256 hash lives here. Revoking a station is setting revoked_at.
--   print_jobs     — one row per "print this document". queued -> claimed -> printed | failed.
--
-- No logic lives here (owner rule 2026-11-22): claiming, completing and pairing are TypeScript
-- in the web app's /api/print-station routes, which use the service role AFTER verifying the
-- station key and filter every query by the station's tenant. Staff only ever read these rows
-- (to show "Sent to printer" / "Printed") and insert their own jobs.

create table if not exists public.print_stations (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references public.business_settings(id) on delete cascade,
  name         text not null check (length(btrim(name)) between 1 and 60),
  key_hash     text not null unique check (key_hash ~ '^[0-9a-f]{64}$'),
  printer_name text,
  last_seen_at timestamptz,
  created_by   uuid references public.app_users(id) on delete set null,
  created_at   timestamptz not null default now(),
  revoked_at   timestamptz
);
create index if not exists idx_print_stations_tenant on public.print_stations(tenant_id);

create table if not exists public.print_jobs (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references public.business_settings(id) on delete cascade,
  document_id  uuid not null references public.documents(id) on delete cascade,
  copies       smallint not null default 1 check (copies between 1 and 5),
  status       text not null default 'queued' check (status in ('queued', 'claimed', 'printed', 'failed')),
  request_key  text not null check (length(request_key) between 8 and 80),
  requested_by uuid references public.app_users(id) on delete set null,
  device_code  text,
  station_id   uuid references public.print_stations(id) on delete set null,
  attempts     smallint not null default 0,
  error        text,
  created_at   timestamptz not null default now(),
  claimed_at   timestamptz,
  finished_at  timestamptz
);
-- A double tap (or a retried request) is the same job, never two printouts.
create unique index if not exists idx_print_jobs_request_key on public.print_jobs(tenant_id, request_key);
-- The station's "next job" read.
create index if not exists idx_print_jobs_queue on public.print_jobs(tenant_id, status, created_at);
create index if not exists idx_print_jobs_document on public.print_jobs(document_id, created_at desc);

alter table public.print_stations enable row level security;
alter table public.print_jobs enable row level security;

drop policy if exists print_stations_select on public.print_stations;
create policy print_stations_select on public.print_stations
  for select to authenticated
  using (tenant_id = (select app.current_tenant_id()));

drop policy if exists print_jobs_select on public.print_jobs;
create policy print_jobs_select on public.print_jobs
  for select to authenticated
  using (tenant_id = (select app.current_tenant_id()));

-- Staff queue their own jobs, for their own shop, in the queued state only.
drop policy if exists print_jobs_insert on public.print_jobs;
create policy print_jobs_insert on public.print_jobs
  for insert to authenticated
  with check (
    tenant_id = (select app.current_tenant_id())
    and requested_by = (select app.current_app_user_id())
    and status = 'queued' and station_id is null and attempts = 0
  );

-- Revoke BY NAME (a bare "from public" leaves the anon default grant in place).
revoke all on public.print_stations from public, anon, authenticated;
revoke all on public.print_jobs from public, anon, authenticated;
-- key_hash is never readable by staff: column-level select only.
grant select (id, tenant_id, name, printer_name, last_seen_at, created_at, revoked_at)
  on public.print_stations to authenticated;
grant select on public.print_jobs to authenticated;
grant insert (tenant_id, document_id, copies, request_key, requested_by, device_code)
  on public.print_jobs to authenticated;

do $$
begin
  if has_table_privilege('anon', 'public.print_jobs', 'select')
     or has_table_privilege('anon', 'public.print_stations', 'select')
     or has_column_privilege('authenticated', 'public.print_stations', 'key_hash', 'select') then
    raise exception 'print tables: unexpected grant survived';
  end if;
end $$;
