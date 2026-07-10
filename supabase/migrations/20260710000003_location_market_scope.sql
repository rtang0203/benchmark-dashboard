alter table public.locations
  add column place_id text,
  add column latitude double precision,
  add column longitude double precision,
  add column competitor_search_radius_miles integer not null default 10;

alter table public.locations
  add constraint locations_coordinates_pair_check check (
    (latitude is null and longitude is null)
    or (latitude is not null and longitude is not null)
  ),
  add constraint locations_latitude_range_check check (latitude is null or latitude between -90 and 90),
  add constraint locations_longitude_range_check check (longitude is null or longitude between -180 and 180),
  add constraint locations_competitor_radius_check check (competitor_search_radius_miles between 1 and 50);

create unique index locations_one_primary_per_tenant_idx
  on public.locations (tenant_id)
  where is_primary;

create unique index locations_tenant_place_id_idx
  on public.locations (tenant_id, place_id)
  where place_id is not null;

alter table public.competitors
  add column location_id uuid references public.locations(id) on delete set null;

create index competitors_location_id_idx
  on public.competitors (location_id);
