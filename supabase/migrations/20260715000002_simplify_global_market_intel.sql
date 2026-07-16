-- Global Market Intel cutover: public competitor intelligence is market-scoped,
-- not tenant-scoped. Keep current facts, review candidates, evidence pages, and
-- global change events; remove per-tenant fan-out and per-recrawl observations.

alter table public.competitors
  add column rating numeric,
  add column review_count integer,
  add column booking_platform text,
  add column website_checked_at timestamptz,
  add column reviews_checked_at timestamptz,
  add column last_discovered_at timestamptz,
  add column updated_at timestamptz not null default now();

with latest_reviews as (
  select distinct on (competitor_id) competitor_id, captured_at, payload
  from public.competitor_snapshots
  where kind = 'reviews'
  order by competitor_id, captured_at desc, created_at desc
), latest_website as (
  select distinct on (competitor_id) competitor_id, captured_at, payload
  from public.competitor_snapshots
  where kind = 'website'
  order by competitor_id, captured_at desc, created_at desc
)
update public.competitors competitor
set
  rating = nullif(latest_reviews.payload->>'rating', '')::numeric,
  review_count = nullif(latest_reviews.payload->>'review_count', '')::integer,
  reviews_checked_at = latest_reviews.captured_at,
  booking_platform = latest_website.payload->>'booking_platform',
  website_checked_at = latest_website.captured_at,
  updated_at = now()
from latest_reviews
left join latest_website on latest_website.competitor_id = latest_reviews.competitor_id
where competitor.id = latest_reviews.competitor_id;

update public.competitors competitor
set
  booking_platform = latest_website.payload->>'booking_platform',
  website_checked_at = latest_website.captured_at,
  updated_at = now()
from (
  select distinct on (competitor_id) competitor_id, captured_at, payload
  from public.competitor_snapshots
  where kind = 'website'
  order by competitor_id, captured_at desc, created_at desc
) latest_website
where competitor.id = latest_website.competitor_id
  and competitor.website_checked_at is null;

alter table public.competitor_markets
  rename column discovered_at to first_seen_at;

alter table public.competitor_market_scrapes
  rename column completed_at to last_completed_at;
alter table public.competitor_market_scrapes
  add column last_status text not null default 'complete' check (last_status in ('complete', 'partial', 'failed')),
  add column last_error text,
  add column updated_at timestamptz not null default now();

alter table public.competitor_crawl_runs
  add column errors jsonb not null default '[]'::jsonb;
update public.competitor_crawl_runs
set errors = case when error is null then '[]'::jsonb else jsonb_build_array(jsonb_build_object('message', error)) end;
alter table public.competitor_crawl_runs drop column error;

create table public.competitor_evidence_pages (
  id uuid primary key default gen_random_uuid(),
  crawl_run_id uuid not null references public.competitor_crawl_runs(id) on delete cascade,
  competitor_id uuid not null references public.competitors(id) on delete cascade,
  source_url text not null,
  final_url text not null,
  render_mode text not null check (render_mode in ('http', 'browser')),
  title text,
  http_status integer not null,
  content_sha256 text not null,
  archive_path text not null unique,
  captured_at timestamptz not null,
  created_at timestamptz not null default now(),
  unique (crawl_run_id, content_sha256)
);
create index competitor_evidence_pages_competitor_id_idx on public.competitor_evidence_pages (competitor_id, captured_at desc);

create table public.competitor_offerings (
  id uuid primary key default gen_random_uuid(),
  competitor_id uuid not null references public.competitors(id) on delete cascade,
  evidence_page_id uuid references public.competitor_evidence_pages(id) on delete set null,
  offering_key text not null,
  offering_type text not null check (offering_type in ('service', 'membership', 'package', 'offer')),
  display_name text not null,
  qualifier text,
  service_catalog_id uuid references public.service_catalog(id) on delete set null,
  price_type text not null check (price_type in ('none', 'fixed', 'from', 'range')),
  amount_min_minor bigint,
  amount_max_minor bigint,
  currency char(3),
  price_unit text check (price_unit in ('total', 'unit', 'session', 'month', 'package')),
  package_quantity integer,
  original_amount_minor bigint,
  valid_from date,
  valid_through date,
  price_display text,
  source_url text not null,
  evidence_text text not null,
  first_published_at timestamptz not null,
  last_seen_at timestamptz not null,
  source_fingerprint text not null,
  updated_at timestamptz not null default now(),
  unique (competitor_id, offering_key),
  check ((price_type = 'none' and amount_min_minor is null and amount_max_minor is null and currency is null) or (price_type in ('fixed', 'from', 'range') and amount_min_minor is not null and currency is not null)),
  check (price_type <> 'range' or amount_max_minor is not null),
  check (amount_max_minor is null or amount_max_minor >= amount_min_minor),
  check (package_quantity is null or package_quantity > 0)
);
create index competitor_offerings_last_seen_idx on public.competitor_offerings (last_seen_at desc);
create index competitor_offerings_service_catalog_idx on public.competitor_offerings (service_catalog_id, price_unit);

create table public.competitor_offering_candidates (
  id uuid primary key default gen_random_uuid(),
  competitor_id uuid not null references public.competitors(id) on delete cascade,
  evidence_page_id uuid references public.competitor_evidence_pages(id) on delete set null,
  offering_key text not null,
  offering_type text not null check (offering_type in ('service', 'membership', 'package', 'offer')),
  display_name text not null,
  qualifier text,
  service_catalog_id uuid references public.service_catalog(id) on delete set null,
  price_type text not null check (price_type in ('none', 'fixed', 'from', 'range')),
  amount_min_minor bigint,
  amount_max_minor bigint,
  currency char(3),
  price_unit text check (price_unit in ('total', 'unit', 'session', 'month', 'package')),
  package_quantity integer,
  original_amount_minor bigint,
  valid_from date,
  valid_through date,
  price_display text,
  source_url text not null,
  evidence_text text not null,
  source_fingerprint text not null unique,
  review_status text not null default 'pending' check (review_status in ('pending', 'rejected', 'approved')),
  review_reason text,
  review_note text,
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  first_seen_at timestamptz not null,
  last_seen_at timestamptz not null,
  created_at timestamptz not null default now(),
  check ((price_type = 'none' and amount_min_minor is null and amount_max_minor is null and currency is null) or (price_type in ('fixed', 'from', 'range') and amount_min_minor is not null and currency is not null)),
  check (price_type <> 'range' or amount_max_minor is not null),
  check (amount_max_minor is null or amount_max_minor >= amount_min_minor),
  check (package_quantity is null or package_quantity > 0)
);
create index competitor_offering_candidates_review_idx on public.competitor_offering_candidates (review_status, last_seen_at desc);

create table public.competitor_events (
  id uuid primary key default gen_random_uuid(),
  competitor_id uuid not null references public.competitors(id) on delete cascade,
  offering_id uuid references public.competitor_offerings(id) on delete set null,
  event_type text not null check (event_type in ('competitor_offering_added', 'competitor_offer_added', 'competitor_price_changed')),
  occurred_at timestamptz not null,
  detail jsonb not null,
  source_fingerprint text not null unique,
  created_at timestamptz not null default now()
);
create index competitor_events_competitor_occurred_idx on public.competitor_events (competitor_id, occurred_at desc);

-- Backfill archive metadata only for legacy pages that were actually archived.
insert into public.competitor_evidence_pages (
  crawl_run_id, competitor_id, source_url, final_url, render_mode, title,
  http_status, content_sha256, archive_path, captured_at
)
select distinct on (snapshot.id)
  snapshot.crawl_run_id,
  snapshot.competitor_id,
  coalesce(snapshot.source_url, snapshot.payload->>'final_url'),
  coalesce(snapshot.payload->>'final_url', snapshot.source_url),
  coalesce(snapshot.payload->>'render_mode', 'http'),
  snapshot.payload->>'title',
  coalesce(snapshot.http_status, 200),
  snapshot.content_sha256,
  snapshot.raw_ref,
  snapshot.captured_at
from public.competitor_snapshots snapshot
where snapshot.kind = 'website'
  and snapshot.crawl_run_id is not null
  and snapshot.raw_ref is not null
  and snapshot.content_sha256 is not null
on conflict (crawl_run_id, content_sha256) do nothing;

with latest as (
  select distinct on (observation.competitor_id, observation.offering_key) observation.*
  from public.competitor_offering_observations observation
  where observation.publication_status = 'published'
  order by observation.competitor_id, observation.offering_key, observation.observed_at desc, observation.created_at desc
)
insert into public.competitor_offerings (
  competitor_id, evidence_page_id, offering_key, offering_type, display_name, qualifier,
  service_catalog_id, price_type, amount_min_minor, amount_max_minor, currency, price_unit,
  package_quantity, original_amount_minor, valid_from, valid_through, price_display,
  source_url, evidence_text, first_published_at, last_seen_at, source_fingerprint
)
select
  latest.competitor_id,
  evidence.id,
  latest.offering_key, latest.offering_type, latest.display_name, latest.qualifier,
  latest.service_catalog_id, latest.price_type, latest.amount_min_minor, latest.amount_max_minor,
  latest.currency, latest.price_unit, latest.package_quantity, latest.original_amount_minor,
  latest.valid_from, latest.valid_through, latest.price_display, latest.source_url,
  latest.evidence_text, latest.observed_at, latest.observed_at, latest.source_fingerprint
from latest
left join public.competitor_evidence_pages evidence
  on evidence.crawl_run_id = latest.crawl_run_id and evidence.content_sha256 = (
    select snapshot.content_sha256 from public.competitor_snapshots snapshot where snapshot.id = latest.snapshot_id
  );

with latest as (
  select distinct on (observation.source_fingerprint) observation.*
  from public.competitor_offering_observations observation
  where observation.publication_status in ('pending', 'rejected')
  order by observation.source_fingerprint, observation.observed_at desc, observation.created_at desc
)
insert into public.competitor_offering_candidates (
  competitor_id, evidence_page_id, offering_key, offering_type, display_name, qualifier,
  service_catalog_id, price_type, amount_min_minor, amount_max_minor, currency, price_unit,
  package_quantity, original_amount_minor, valid_from, valid_through, price_display,
  source_url, evidence_text, source_fingerprint, review_status, review_reason, review_note,
  reviewed_by, reviewed_at, first_seen_at, last_seen_at
)
select
  latest.competitor_id,
  evidence.id,
  latest.offering_key, latest.offering_type, latest.display_name, latest.qualifier,
  latest.service_catalog_id, latest.price_type, latest.amount_min_minor, latest.amount_max_minor,
  latest.currency, latest.price_unit, latest.package_quantity, latest.original_amount_minor,
  latest.valid_from, latest.valid_through, latest.price_display, latest.source_url,
  latest.evidence_text, latest.source_fingerprint,
  case when latest.publication_status = 'rejected' then 'rejected' else 'pending' end,
  latest.review_reason, latest.review_note, latest.reviewed_by, latest.reviewed_at,
  latest.observed_at, latest.observed_at
from latest
left join public.competitor_evidence_pages evidence
  on evidence.crawl_run_id = latest.crawl_run_id and evidence.content_sha256 = (
    select snapshot.content_sha256 from public.competitor_snapshots snapshot where snapshot.id = latest.snapshot_id
  );

insert into public.competitor_events (competitor_id, offering_id, event_type, occurred_at, detail, source_fingerprint)
select distinct on (coalesce(event.dedupe_key, 'legacy:' || event.id::text))
  event.competitor_id,
  offering.id,
  event.event_type,
  event.occurred_at,
  event.detail,
  coalesce(event.dedupe_key, 'legacy:' || event.id::text)
from public.market_events event
left join public.competitor_offerings offering
  on offering.competitor_id = event.competitor_id
  and offering.offering_key = event.detail->>'offering_key'
where event.event_type in ('competitor_offering_added', 'competitor_offer_added', 'competitor_price_changed')
  and event.competitor_id is not null
order by coalesce(event.dedupe_key, 'legacy:' || event.id::text), event.occurred_at asc
on conflict (source_fingerprint) do nothing;

-- Replace tracking-based policies with global published-data access.
drop policy if exists "tenant read" on public.competitors;
drop policy if exists "tenant read through tracking" on public.competitors;
create policy "authenticated read global competitors" on public.competitors for select to authenticated using (true);

alter table public.competitor_markets enable row level security;
create policy "authenticated read global competitor markets" on public.competitor_markets for select to authenticated using (true);

create policy "authenticated read market discovery state" on public.competitor_market_scrapes for select to authenticated using (true);

alter table public.competitor_crawl_runs enable row level security;
drop policy if exists "tenant read tracked crawl runs" on public.competitor_crawl_runs;
create policy "authenticated read global crawl runs" on public.competitor_crawl_runs for select to authenticated using (true);

alter table public.competitor_evidence_pages enable row level security;
create policy "admin read competitor evidence pages" on public.competitor_evidence_pages for select to authenticated using ((select private.auth_role()) = 'admin');

alter table public.competitor_offerings enable row level security;
create policy "authenticated read global offerings" on public.competitor_offerings for select to authenticated using (true);

alter table public.competitor_offering_candidates enable row level security;
create policy "admin read offering candidates" on public.competitor_offering_candidates for select to authenticated using ((select private.auth_role()) = 'admin');

alter table public.competitor_events enable row level security;
create policy "authenticated read global competitor events" on public.competitor_events for select to authenticated using (true);

-- The current publisher is tied to tenant fan-out and is intentionally removed.
drop function if exists public.publish_competitor_observation(uuid, uuid);
drop view if exists public.competitor_current_offerings;

revoke all on public.competitor_evidence_pages, public.competitor_offering_candidates from authenticated;
grant select on public.competitors, public.competitor_markets, public.competitor_market_scrapes, public.competitor_crawl_runs, public.competitor_offerings, public.competitor_events to authenticated;
grant all privileges on public.competitors, public.competitor_markets, public.competitor_market_scrapes, public.competitor_crawl_runs, public.competitor_evidence_pages, public.competitor_offerings, public.competitor_offering_candidates, public.competitor_events to service_role;

-- These are now redundant after all active readers/writers move to the global model.
drop table public.competitor_offering_observations;
drop table public.competitor_snapshots;
drop table public.tenant_competitors;
drop table public.market_events;
