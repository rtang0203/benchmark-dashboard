alter table public.patient_identifier_aliases
  add column is_ambiguous boolean not null default false;
