create table public.patient_identifier_aliases (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  alias_hash text not null,
  patient_id uuid not null references public.patients(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (tenant_id, alias_hash)
);

create index patient_identifier_aliases_patient_id_idx
  on public.patient_identifier_aliases (patient_id);

alter table public.patient_identifier_aliases enable row level security;

grant all privileges on table public.patient_identifier_aliases to service_role;
