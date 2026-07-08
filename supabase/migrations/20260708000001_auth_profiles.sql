create table tenants (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,
  name text not null,
  created_at timestamptz not null default now()
);

create table profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null,
  role text not null check (role in ('admin','owner','staff')),
  tenant_id uuid references tenants(id),
  created_at timestamptz not null default now(),
  constraint admin_has_no_tenant check (
    (role = 'admin' and tenant_id is null) or (role <> 'admin' and tenant_id is not null)
  )
);

create schema if not exists private;

create or replace function private.auth_tenant_id() returns uuid
language sql stable security definer set search_path = public as
$$ select tenant_id from profiles where id = auth.uid() $$;

create or replace function private.auth_role() returns text
language sql stable security definer set search_path = public as
$$ select role from profiles where id = auth.uid() $$;

grant usage on schema private to authenticated;

alter table tenants enable row level security;
alter table profiles enable row level security;

create policy "read own profile" on profiles for select to authenticated
  using (id = (select auth.uid()) or (select private.auth_role()) = 'admin');

create policy "tenant row read" on tenants for select to authenticated
  using (id = (select private.auth_tenant_id()) or (select private.auth_role()) = 'admin');
