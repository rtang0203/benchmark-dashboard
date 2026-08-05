create or replace function public.map_competitor_service_alias(
  p_raw_name_key text,
  p_service_catalog_id uuid,
  p_reviewer_id uuid,
  p_offering_ids uuid[],
  p_candidate_ids uuid[]
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_raw_name_key is null or btrim(p_raw_name_key) = '' then
    raise exception 'Raw service name key is required';
  end if;

  perform 1
  from public.service_catalog
  where id = p_service_catalog_id
    and active = true;
  if not found then
    raise exception 'Active service catalog item not found: %', p_service_catalog_id;
  end if;

  insert into public.competitor_service_aliases (
    raw_name_key,
    service_catalog_id,
    reviewed_by
  ) values (
    p_raw_name_key,
    p_service_catalog_id,
    p_reviewer_id
  )
  on conflict (raw_name_key) do update
  set service_catalog_id = excluded.service_catalog_id,
      reviewed_by = excluded.reviewed_by;

  update public.competitor_offerings
  set service_catalog_id = p_service_catalog_id,
      updated_at = now()
  where id = any(coalesce(p_offering_ids, array[]::uuid[]))
    and offering_type = 'service'
    and service_catalog_id is null;

  update public.competitor_offering_candidates
  set service_catalog_id = p_service_catalog_id
  where id = any(coalesce(p_candidate_ids, array[]::uuid[]))
    and offering_type = 'service'
    and service_catalog_id is null
    and review_status = 'pending';
end;
$$;

revoke all on function public.map_competitor_service_alias(text, uuid, uuid, uuid[], uuid[]) from public, authenticated;
grant execute on function public.map_competitor_service_alias(text, uuid, uuid, uuid[], uuid[]) to service_role;
