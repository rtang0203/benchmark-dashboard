create or replace function public.publish_competitor_candidate(
  p_candidate_id uuid,
  p_reviewer_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  candidate public.competitor_offering_candidates%rowtype;
  existing public.competitor_offerings%rowtype;
  offering_id uuid;
  event_type text;
  changed boolean := false;
begin
  select * into candidate
  from public.competitor_offering_candidates
  where id = p_candidate_id
  for update;
  if not found then
    raise exception 'Unknown competitor offering candidate: %', p_candidate_id;
  end if;
  if candidate.review_status = 'approved' then
    return;
  end if;
  if candidate.review_status = 'rejected' then
    raise exception 'Rejected candidate cannot be published';
  end if;

  select * into existing
  from public.competitor_offerings
  where competitor_id = candidate.competitor_id and offering_key = candidate.offering_key
  for update;

  if found then
    changed := existing.offering_type is distinct from candidate.offering_type
      or existing.display_name is distinct from candidate.display_name
      or existing.qualifier is distinct from candidate.qualifier
      or existing.service_catalog_id is distinct from candidate.service_catalog_id
      or existing.price_type is distinct from candidate.price_type
      or existing.amount_min_minor is distinct from candidate.amount_min_minor
      or existing.amount_max_minor is distinct from candidate.amount_max_minor
      or existing.currency is distinct from candidate.currency
      or existing.price_unit is distinct from candidate.price_unit
      or existing.package_quantity is distinct from candidate.package_quantity
      or existing.original_amount_minor is distinct from candidate.original_amount_minor
      or existing.valid_from is distinct from candidate.valid_from
      or existing.valid_through is distinct from candidate.valid_through
      or existing.price_display is distinct from candidate.price_display;
    update public.competitor_offerings
    set evidence_page_id = candidate.evidence_page_id,
        offering_type = candidate.offering_type,
        display_name = candidate.display_name,
        qualifier = candidate.qualifier,
        service_catalog_id = candidate.service_catalog_id,
        price_type = candidate.price_type,
        amount_min_minor = candidate.amount_min_minor,
        amount_max_minor = candidate.amount_max_minor,
        currency = candidate.currency,
        price_unit = candidate.price_unit,
        package_quantity = candidate.package_quantity,
        original_amount_minor = candidate.original_amount_minor,
        valid_from = candidate.valid_from,
        valid_through = candidate.valid_through,
        price_display = candidate.price_display,
        source_url = candidate.source_url,
        evidence_text = candidate.evidence_text,
        source_fingerprint = candidate.source_fingerprint,
        last_seen_at = candidate.last_seen_at,
        updated_at = now()
    where id = existing.id
    returning id into offering_id;
  else
    insert into public.competitor_offerings (
      competitor_id, evidence_page_id, offering_key, offering_type, display_name, qualifier,
      service_catalog_id, price_type, amount_min_minor, amount_max_minor, currency, price_unit,
      package_quantity, original_amount_minor, valid_from, valid_through, price_display,
      source_url, evidence_text, first_published_at, last_seen_at, source_fingerprint
    ) values (
      candidate.competitor_id, candidate.evidence_page_id, candidate.offering_key,
      candidate.offering_type, candidate.display_name, candidate.qualifier,
      candidate.service_catalog_id, candidate.price_type, candidate.amount_min_minor,
      candidate.amount_max_minor, candidate.currency, candidate.price_unit,
      candidate.package_quantity, candidate.original_amount_minor, candidate.valid_from,
      candidate.valid_through, candidate.price_display, candidate.source_url,
      candidate.evidence_text, now(), candidate.last_seen_at, candidate.source_fingerprint
    ) returning id into offering_id;
  end if;

  update public.competitor_offering_candidates
  set review_status = 'approved',
      reviewed_by = coalesce(p_reviewer_id, reviewed_by),
      reviewed_at = case when p_reviewer_id is null then reviewed_at else now() end
  where id = candidate.id;

  if existing.id is null then
    event_type := case when candidate.offering_type = 'offer' then 'competitor_offer_added' else 'competitor_offering_added' end;
  elsif changed then
    event_type := 'competitor_price_changed';
  end if;
  if event_type is not null then
    insert into public.competitor_events (
      competitor_id, offering_id, event_type, occurred_at, detail, source_fingerprint
    ) values (
      candidate.competitor_id, offering_id, event_type, candidate.last_seen_at,
      jsonb_build_object(
        'offering_key', candidate.offering_key,
        'display_name', candidate.display_name,
        'qualifier', candidate.qualifier,
        'old_price', case when existing.id is null then null else existing.price_display end,
        'new_price', candidate.price_display,
        'source_url', candidate.source_url
      ),
      event_type || ':' || candidate.source_fingerprint
    ) on conflict (source_fingerprint) do nothing;
  end if;
end;
$$;

revoke all on function public.publish_competitor_candidate(uuid, uuid) from public, authenticated;
grant execute on function public.publish_competitor_candidate(uuid, uuid) to service_role;
