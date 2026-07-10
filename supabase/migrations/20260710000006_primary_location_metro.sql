-- A primary location supplies the default market for competitor discovery.
alter table public.locations add column metro text;

-- New or updated primary locations must carry an explicit, normalized search
-- geography such as "Chicago, IL". Existing primary locations are left intact
-- for an explicit backfill rather than inferring a metro from a street address.
alter table public.locations
  add constraint primary_location_requires_metro
  check (not is_primary or nullif(btrim(metro), '') is not null) not valid;

