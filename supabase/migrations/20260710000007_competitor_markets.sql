-- Global competitors can appear in multiple client markets. The normalized
-- market key drives batch caching and tenant-to-competitor synchronization.
create table public.competitor_markets (
  competitor_id uuid not null references public.competitors(id) on delete cascade,
  metro text not null check (nullif(btrim(metro), '') is not null),
  metro_key text not null check (nullif(btrim(metro_key), '') is not null),
  discovered_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  primary key (competitor_id, metro_key)
);

create index competitor_markets_metro_key_competitor_id_idx
  on public.competitor_markets (metro_key, competitor_id);

-- A completed marker is independent of discovered competitors so a successful
-- zero-result market remains cached for the normal seven-day batch window.
create table public.competitor_market_scrapes (
  metro_key text primary key check (nullif(btrim(metro_key), '') is not null),
  metro text not null check (nullif(btrim(metro), '') is not null),
  completed_at timestamptz not null,
  created_at timestamptz not null default now()
);

alter table public.competitor_markets enable row level security;
alter table public.competitor_market_scrapes enable row level security;

grant all privileges on table public.competitor_markets, public.competitor_market_scrapes to service_role;
