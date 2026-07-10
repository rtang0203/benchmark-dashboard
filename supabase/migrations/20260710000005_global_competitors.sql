-- Competitors are global market entities. Tenant-specific monitoring lives in
-- tenant_competitors; scraped snapshots are shared observations of a competitor.

create table public.tenant_competitors (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  competitor_id uuid not null references public.competitors(id) on delete cascade,
  tracked boolean not null default true,
  created_at timestamptz not null default now(),
  primary key (tenant_id, competitor_id)
);

-- Preserve every existing tenant-owned competitor as a tracking relationship.
insert into public.tenant_competitors (tenant_id, competitor_id, tracked, created_at)
select tenant_id, id, tracked, created_at
from public.competitors;

-- Existing deployments may contain one Google Place per tenant. Keep the
-- earliest-created row as the global record and preserve every tenant link,
-- snapshot, and market-event reference before removing duplicates.
with duplicates as (
  select
    id as duplicate_id,
    first_value(id) over (
      partition by place_id
      order by created_at asc, id asc
    ) as canonical_id
  from public.competitors
  where place_id is not null
), remapped_tracking as (
  select tc.tenant_id, d.canonical_id as competitor_id, tc.tracked, tc.created_at
  from public.tenant_competitors tc
  join duplicates d on d.duplicate_id = tc.competitor_id
  where d.duplicate_id <> d.canonical_id
)
insert into public.tenant_competitors (tenant_id, competitor_id, tracked, created_at)
select tenant_id, competitor_id, tracked, created_at
from remapped_tracking
on conflict (tenant_id, competitor_id) do update
set
  tracked = public.tenant_competitors.tracked or excluded.tracked,
  created_at = least(public.tenant_competitors.created_at, excluded.created_at);

with duplicates as (
  select
    id as duplicate_id,
    first_value(id) over (
      partition by place_id
      order by created_at asc, id asc
    ) as canonical_id
  from public.competitors
  where place_id is not null
)
update public.competitor_snapshots snapshots
set competitor_id = duplicates.canonical_id
from duplicates
where snapshots.competitor_id = duplicates.duplicate_id
  and duplicates.duplicate_id <> duplicates.canonical_id;

with duplicates as (
  select
    id as duplicate_id,
    first_value(id) over (
      partition by place_id
      order by created_at asc, id asc
    ) as canonical_id
  from public.competitors
  where place_id is not null
)
update public.market_events events
set competitor_id = duplicates.canonical_id
from duplicates
where events.competitor_id = duplicates.duplicate_id
  and duplicates.duplicate_id <> duplicates.canonical_id;

with duplicates as (
  select
    id as duplicate_id,
    first_value(id) over (
      partition by place_id
      order by created_at asc, id asc
    ) as canonical_id
  from public.competitors
  where place_id is not null
)
delete from public.tenant_competitors tracking
using duplicates
where tracking.competitor_id = duplicates.duplicate_id
  and duplicates.duplicate_id <> duplicates.canonical_id;

with duplicates as (
  select
    id as duplicate_id,
    first_value(id) over (
      partition by place_id
      order by created_at asc, id asc
    ) as canonical_id
  from public.competitors
  where place_id is not null
)
delete from public.competitors competitors
using duplicates
where competitors.id = duplicates.duplicate_id
  and duplicates.duplicate_id <> duplicates.canonical_id;

-- Replace tenant ownership with tracking-based RLS visibility.
drop policy if exists "tenant read" on public.competitors;
drop policy if exists "tenant read through competitor" on public.competitor_snapshots;

drop index if exists public.competitors_tenant_id_idx;
drop index if exists public.competitors_tenant_place_id_uniq;

alter table public.competitors drop column tenant_id;
alter table public.competitors drop column tracked;
create unique index competitors_place_id_uniq
  on public.competitors (place_id)
  where place_id is not null;

alter table public.tenant_competitors enable row level security;

create policy "tenant read" on public.tenant_competitors for select to authenticated
  using (tenant_id = (select private.auth_tenant_id()) or (select private.auth_role()) = 'admin');

create policy "tenant read through tracking" on public.competitors for select to authenticated
  using (
    (select private.auth_role()) = 'admin'
    or exists (
      select 1
      from public.tenant_competitors tracking
      where tracking.competitor_id = competitors.id
        and tracking.tenant_id = (select private.auth_tenant_id())
    )
  );

create policy "tenant read through tracking" on public.competitor_snapshots for select to authenticated
  using (
    (select private.auth_role()) = 'admin'
    or exists (
      select 1
      from public.tenant_competitors tracking
      where tracking.competitor_id = competitor_snapshots.competitor_id
        and tracking.tenant_id = (select private.auth_tenant_id())
    )
  );

create index tenant_competitors_competitor_id_idx
  on public.tenant_competitors (competitor_id);

grant select on table public.tenant_competitors to authenticated;
grant all privileges on table public.tenant_competitors to service_role;
