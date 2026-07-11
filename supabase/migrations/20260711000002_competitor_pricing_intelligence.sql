-- Public competitor prices are immutable source-backed observations. Crawl/archive writes
-- are service-role only; clients can read only published observations for tracked competitors.

create table public.competitor_crawl_runs (
  id uuid primary key default gen_random_uuid(),
  competitor_id uuid not null references public.competitors(id) on delete cascade,
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  status text not null check (status in ('processing', 'complete', 'partial', 'failed')),
  pages_attempted int not null default 0,
  pages_succeeded int not null default 0,
  error text,
  created_at timestamptz not null default now()
);

alter table public.competitor_snapshots
  drop constraint if exists competitor_snapshots_kind_check,
  add constraint competitor_snapshots_kind_check check (kind in ('pricing', 'reviews', 'ig', 'ads', 'menu', 'website')),
  add column crawl_run_id uuid references public.competitor_crawl_runs(id) on delete cascade,
  add column source_url text,
  add column http_status int,
  add column content_sha256 text;

create index competitor_snapshots_crawl_run_id_idx on public.competitor_snapshots (crawl_run_id);
create index competitor_snapshots_website_latest_idx
  on public.competitor_snapshots (competitor_id, captured_at desc)
  where kind = 'website';

create table public.competitor_offering_observations (
  id uuid primary key default gen_random_uuid(),
  crawl_run_id uuid not null references public.competitor_crawl_runs(id) on delete cascade,
  snapshot_id uuid not null references public.competitor_snapshots(id) on delete cascade,
  competitor_id uuid not null references public.competitors(id) on delete cascade,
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
  package_quantity int,
  original_amount_minor bigint,
  valid_from date,
  valid_through date,
  price_display text,
  source_url text not null,
  evidence_text text not null,
  observed_at timestamptz not null,
  source_fingerprint text not null,
  publication_status text not null default 'pending' check (publication_status in ('pending', 'published', 'rejected')),
  review_reason text,
  review_note text,
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (crawl_run_id, source_fingerprint),
  check (
    (price_type = 'none' and amount_min_minor is null and amount_max_minor is null and currency is null)
    or
    (price_type in ('fixed', 'from', 'range') and amount_min_minor is not null and currency is not null)
  ),
  check (price_type <> 'range' or amount_max_minor is not null),
  check (amount_max_minor is null or amount_max_minor >= amount_min_minor),
  check (package_quantity is null or package_quantity > 0)
);

create index competitor_offering_observations_current_idx
  on public.competitor_offering_observations (competitor_id, offering_key, observed_at desc)
  where publication_status = 'published';
create index competitor_offering_observations_review_idx
  on public.competitor_offering_observations (publication_status, created_at desc)
  where publication_status = 'pending';

create table public.competitor_service_aliases (
  raw_name_key text primary key,
  service_catalog_id uuid not null references public.service_catalog(id),
  reviewed_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

insert into public.competitor_service_aliases (raw_name_key, service_catalog_id)
select lower(regexp_replace(replace(replace(sc.name, '&', 'and'), '/', ' '), '[^a-z0-9]+', ' ', 'g')),
       sc.id
from public.service_catalog sc
on conflict (raw_name_key) do nothing;

create or replace view public.competitor_current_offerings
with (security_invoker = true)
as
select distinct on (observation.competitor_id, observation.offering_key)
  observation.id,
  observation.crawl_run_id,
  observation.snapshot_id,
  observation.competitor_id,
  observation.offering_key,
  observation.offering_type,
  observation.display_name,
  observation.qualifier,
  observation.service_catalog_id,
  observation.price_type,
  observation.amount_min_minor,
  observation.amount_max_minor,
  observation.currency,
  observation.price_unit,
  observation.package_quantity,
  observation.original_amount_minor,
  observation.valid_from,
  observation.valid_through,
  observation.price_display,
  observation.source_url,
  observation.evidence_text,
  observation.observed_at,
  observation.source_fingerprint,
  observation.created_at,
  observation.observed_at >= now() - interval '14 days' as is_fresh
from public.competitor_offering_observations observation
where observation.publication_status = 'published'
order by observation.competitor_id, observation.offering_key, observation.observed_at desc, observation.created_at desc;

alter table public.market_events add column dedupe_key text;
create unique index market_events_tenant_dedupe_key_uniq
  on public.market_events (tenant_id, dedupe_key)
  where dedupe_key is not null;

create or replace function public.publish_competitor_observation(
  p_observation_id uuid,
  p_reviewer_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  observation public.competitor_offering_observations%rowtype;
  previous_observation public.competitor_offering_observations%rowtype;
  event_type text;
  tracking record;
begin
  select * into observation
  from public.competitor_offering_observations
  where id = p_observation_id
  for update;

  if not found then
    raise exception 'Unknown competitor observation: %', p_observation_id;
  end if;
  if observation.publication_status = 'published' then
    return;
  end if;
  if observation.publication_status = 'rejected' then
    raise exception 'Rejected competitor observation cannot be published';
  end if;

  select * into previous_observation
  from public.competitor_offering_observations
  where competitor_id = observation.competitor_id
    and offering_key = observation.offering_key
    and publication_status = 'published'
  order by observed_at desc, created_at desc
  limit 1;

  update public.competitor_offering_observations
  set publication_status = 'published',
      reviewed_by = case when p_reviewer_id is null then reviewed_by else p_reviewer_id end,
      reviewed_at = case when p_reviewer_id is null then reviewed_at else now() end
  where id = observation.id;

  if observation.offering_type = 'offer' and previous_observation.id is null then
    event_type := 'competitor_offer_added';
  elsif previous_observation.id is null then
    event_type := 'competitor_offering_added';
  elsif previous_observation.amount_min_minor is distinct from observation.amount_min_minor
     or previous_observation.amount_max_minor is distinct from observation.amount_max_minor
     or previous_observation.currency is distinct from observation.currency
     or previous_observation.price_type is distinct from observation.price_type
     or previous_observation.price_unit is distinct from observation.price_unit
     or previous_observation.package_quantity is distinct from observation.package_quantity
     or previous_observation.original_amount_minor is distinct from observation.original_amount_minor then
    event_type := 'competitor_price_changed';
  end if;

  if event_type is not null then
    for tracking in
      select tenant_id
      from public.tenant_competitors
      where competitor_id = observation.competitor_id and tracked = true
    loop
      insert into public.market_events (tenant_id, competitor_id, event_type, occurred_at, detail, dedupe_key)
      values (
        tracking.tenant_id,
        observation.competitor_id,
        event_type,
        observation.observed_at,
        jsonb_build_object(
          'observation_id', observation.id,
          'offering_key', observation.offering_key,
          'display_name', observation.display_name,
          'qualifier', observation.qualifier,
          'old_price', case when previous_observation.id is null then null else previous_observation.price_display end,
          'new_price', observation.price_display,
          'source_url', observation.source_url
        ),
        event_type || ':' || observation.id
      )
      on conflict (tenant_id, dedupe_key) where dedupe_key is not null do nothing;
    end loop;
  end if;
end;
$$;

revoke all on function public.publish_competitor_observation(uuid, uuid) from public, authenticated;
grant execute on function public.publish_competitor_observation(uuid, uuid) to service_role;

insert into storage.buckets (id, name, public, file_size_limit)
values ('competitor-crawl-archive', 'competitor-crawl-archive', false, 10485760)
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit;

alter table public.competitor_crawl_runs enable row level security;
alter table public.competitor_offering_observations enable row level security;
alter table public.competitor_service_aliases enable row level security;

drop policy if exists "tenant read through tracking" on public.competitor_snapshots;
create policy "tenant read published crawl snapshots" on public.competitor_snapshots for select to authenticated
  using (
    (select private.auth_role()) = 'admin'
    or exists (
      select 1 from public.tenant_competitors tracking
      where tracking.competitor_id = competitor_snapshots.competitor_id
        and tracking.tenant_id = (select private.auth_tenant_id())
        and tracking.tracked = true
    )
  );

create policy "tenant read tracked crawl runs" on public.competitor_crawl_runs for select to authenticated
  using (
    (select private.auth_role()) = 'admin'
    or exists (
      select 1 from public.tenant_competitors tracking
      where tracking.competitor_id = competitor_crawl_runs.competitor_id
        and tracking.tenant_id = (select private.auth_tenant_id())
        and tracking.tracked = true
    )
  );

create policy "tenant read published offerings" on public.competitor_offering_observations for select to authenticated
  using (
    ((select private.auth_role()) = 'admin' or exists (
      select 1 from public.tenant_competitors tracking
      where tracking.competitor_id = competitor_offering_observations.competitor_id
        and tracking.tenant_id = (select private.auth_tenant_id())
        and tracking.tracked = true
    ))
    and publication_status = 'published'
  );

create policy "admin read competitor service aliases" on public.competitor_service_aliases for select to authenticated
  using ((select private.auth_role()) = 'admin');

grant select on public.competitor_crawl_runs to authenticated;
grant select on public.competitor_offering_observations to authenticated;
grant select on public.competitor_service_aliases to authenticated;
grant select on public.competitor_current_offerings to authenticated;
grant all privileges on public.competitor_crawl_runs to service_role;
grant all privileges on public.competitor_offering_observations to service_role;
grant all privileges on public.competitor_service_aliases to service_role;
grant all privileges on public.competitor_current_offerings to service_role;
