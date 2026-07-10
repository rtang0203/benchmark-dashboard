-- location_id on the global competitors table is semantically wrong after
-- migration 005 made competitors tenant-independent. The per-location
-- tracking relationship belongs on tenant_competitors instead, supporting
-- multi-location tenants with distinct competitor sets per clinic.

alter table public.competitors drop column if exists location_id;
drop index if exists public.competitors_location_id_idx;

alter table public.tenant_competitors
  add column location_id uuid references public.locations(id) on delete set null;

create index tenant_competitors_location_id_idx
  on public.tenant_competitors (location_id);
