alter table public.service_catalog
  drop constraint if exists service_catalog_category_check;

alter table public.service_catalog
  add constraint service_catalog_category_check check (
    category in (
      'tox', 'filler', 'biostimulator', 'laser', 'skin', 'membership',
      'package', 'retail', 'wellness', 'gift_card', 'account_credit',
      'gratuity', 'other', 'spa', 'regenerative'
    )
  );

do $$
begin
  if exists (
    select 1
    from public.service_catalog
    group by category, name
    having count(*) > 1
  ) then
    raise exception 'service_catalog contains duplicate category/name pairs';
  end if;
end;
$$;

create unique index service_catalog_category_name_unique
  on public.service_catalog (category, name);

insert into public.service_catalog (category, name, active)
select category, name, true
from (
  values
    ('skin', 'HydraFacial'),
    ('skin', 'Dermaplaning'),
    ('skin', 'Microdermabrasion'),
    ('laser', 'RF microneedling'),
    ('laser', 'CO2 laser resurfacing'),
    ('wellness', 'Wellness injection'),
    ('wellness', 'Medical weight loss'),
    ('spa', 'Massage'),
    ('spa', 'Body treatment'),
    ('spa', 'Waxing'),
    ('spa', 'Lashes & brows'),
    ('regenerative', 'PRP hair restoration'),
    ('regenerative', 'PRP injection')
) as seed(category, name)
where not exists (
  select 1
  from public.service_catalog existing
  where existing.category = seed.category
    and existing.name = seed.name
);

delete from public.competitor_service_aliases alias
where alias.reviewed_by is null
  and exists (
    select 1
    from public.service_catalog catalog
    where catalog.id = alias.service_catalog_id
      and alias.raw_name_key = lower(
        regexp_replace(
          replace(replace(catalog.name, '&', 'and'), '/', ' '),
          '[^a-z0-9]+',
          ' ',
          'g'
        )
      )
  );

insert into public.competitor_service_aliases (raw_name_key, service_catalog_id)
select
  btrim(
    regexp_replace(
      replace(replace(lower(catalog.name), '&', 'and'), '/', ' '),
      '[^a-z0-9]+',
      ' ',
      'g'
    )
  ),
  catalog.id
from public.service_catalog catalog
where catalog.active = true
on conflict (raw_name_key) do nothing;
