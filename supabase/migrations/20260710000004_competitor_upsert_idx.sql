create unique index competitors_tenant_place_id_uniq
  on public.competitors (tenant_id, place_id)
  where place_id is not null;
