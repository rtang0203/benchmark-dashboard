alter table public.transaction_lines
  add column if not exists sale_type text,
  add column if not exists line_item_type text;

alter table public.service_catalog
  drop constraint if exists service_catalog_category_check;

alter table public.service_catalog
  add constraint service_catalog_category_check check (
    category in (
      'tox', 'filler', 'biostimulator', 'laser', 'skin', 'membership',
      'package', 'retail', 'wellness', 'gift_card', 'account_credit',
      'gratuity', 'other'
    )
  );

insert into public.service_catalog (category, name)
select category, name
from (
  values
    ('package', 'Treatment package'),
    ('gift_card', 'Gift card'),
    ('account_credit', 'Account credit'),
    ('gratuity', 'Gratuity')
) as seed(category, name)
where not exists (
  select 1
  from public.service_catalog existing
  where existing.category = seed.category
    and existing.name = seed.name
);

create or replace function public.refresh_service_revenue(p_tenant_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.service_revenue where tenant_id = p_tenant_id;

  insert into public.service_revenue (tenant_id, period, category, revenue)
  select
    p_tenant_id,
    date_trunc('month', line.occurred_at)::date,
    coalesce(
      catalog.category,
      case lower(coalesce(line.line_item_type, ''))
        when 'membership' then 'membership'
        when 'package' then 'package'
        when 'product' then 'retail'
        when 'gift card' then 'gift_card'
        when 'gift card adjustment' then 'gift_card'
        when 'account credit adjustment' then 'account_credit'
        when 'gratuity' then 'gratuity'
        else 'unmapped'
      end
    ),
    sum(line.net_amount)
  from public.transaction_lines line
  left join public.service_catalog catalog on catalog.id = line.service_catalog_id
  where line.tenant_id = p_tenant_id
  group by 2, 3;
end;
$$;

create or replace function public.map_service_aliases(
  p_tenant_id uuid,
  p_mappings jsonb
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if jsonb_typeof(p_mappings) <> 'array' then
    raise exception 'p_mappings must be a JSON array';
  end if;

  if exists (
    select 1
    from jsonb_to_recordset(p_mappings) as mapping(raw_name text, service_catalog_id uuid)
    where nullif(trim(raw_name), '') is null
       or service_catalog_id is null
  ) then
    raise exception 'Every mapping requires a raw name and service catalog ID';
  end if;

  if exists (
    select 1
    from jsonb_to_recordset(p_mappings) as mapping(raw_name text, service_catalog_id uuid)
    left join public.service_catalog catalog on catalog.id = mapping.service_catalog_id and catalog.active
    where catalog.id is null
  ) then
    raise exception 'A mapping references an inactive or unknown service catalog item';
  end if;

  insert into public.service_aliases (tenant_id, raw_name, service_catalog_id)
  select p_tenant_id, trim(mapping.raw_name), mapping.service_catalog_id
  from jsonb_to_recordset(p_mappings) as mapping(raw_name text, service_catalog_id uuid)
  on conflict (tenant_id, raw_name)
  do update set service_catalog_id = excluded.service_catalog_id;

  update public.transaction_lines line
  set service_catalog_id = mapping.service_catalog_id
  from jsonb_to_recordset(p_mappings) as mapping(raw_name text, service_catalog_id uuid)
  where line.tenant_id = p_tenant_id
    and line.raw_service_name = trim(mapping.raw_name);

  perform public.recompute_rollups(p_tenant_id);
  perform public.refresh_service_revenue(p_tenant_id);
end;
$$;

revoke all on function public.refresh_service_revenue(uuid) from public, anon, authenticated;
revoke all on function public.map_service_aliases(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.refresh_service_revenue(uuid) to service_role;
grant execute on function public.map_service_aliases(uuid, jsonb) to service_role;

notify pgrst, 'reload schema';
