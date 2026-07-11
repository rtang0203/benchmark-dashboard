alter table public.transaction_lines
  add column sale_type text,
  add column line_item_type text;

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
end;
$$;

revoke all on function public.map_service_aliases(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.map_service_aliases(uuid, jsonb) to service_role;

create or replace function public.recompute_rollups(p_tenant_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.monthly_summaries where tenant_id = p_tenant_id;
  delete from public.weekly_metrics where tenant_id = p_tenant_id;
  delete from public.service_revenue where tenant_id = p_tenant_id;

  insert into public.monthly_summaries (
    tenant_id, period, week_revenue, week_revenue_delta_pct, mtd_revenue, active_patients,
    data_current_through, new_patients, returning_patients, new_revenue, returning_revenue,
    total_booked, completed, no_show, cancelled, rebooked, avg_ticket, active_members, mrr,
    retention_cohort_size, retention_returned
  )
  with bounds as (
    select date_trunc('month', min(event_date))::date as min_month,
           least(date_trunc('month', max(event_date))::date,
                 date_trunc('month', current_date)::date) as max_month
    from (
      select occurred_at::date as event_date from public.transaction_lines where tenant_id = p_tenant_id
      union all
      select scheduled_at::date as event_date from public.appointments where tenant_id = p_tenant_id
      union all
      select started_at as event_date from public.memberships where tenant_id = p_tenant_id
    ) events
  ), periods as (
    select generate_series(min_month, max_month, interval '1 month')::date as period
    from bounds
    where min_month is not null
  ), month_windows as (
    select period,
           (period + interval '1 month - 1 day')::date as month_end
    from periods
  ), first_completed as (
    select patient_id, min(scheduled_at)::date as first_completed_at
    from public.appointments
    where tenant_id = p_tenant_id and status = 'completed'
    group by patient_id
  ), metrics as (
    select
      mw.period,
      mw.month_end,
      least(
        coalesce((
          select max(event_date)::date
          from (
            select line.occurred_at::date as event_date
            from public.transaction_lines line
            where line.tenant_id = p_tenant_id
              and line.occurred_at::date between mw.period and mw.month_end
            union all
            select appointment.scheduled_at::date
            from public.appointments appointment
            where appointment.tenant_id = p_tenant_id
              and appointment.status = 'completed'
              and appointment.scheduled_at::date between mw.period and mw.month_end
          ) actual_dates
        ), mw.month_end),
        current_date
      ) as data_current_through,
      coalesce((select sum(line.net_amount) from public.transaction_lines line where line.tenant_id = p_tenant_id and line.occurred_at::date between mw.period and mw.month_end), 0) as mtd_revenue,
      coalesce((select count(*) from public.appointments appointment where appointment.tenant_id = p_tenant_id and appointment.status = 'completed' and appointment.scheduled_at::date between mw.period and mw.month_end), 0)::int as completed,
      coalesce((select count(*) from public.appointments appointment where appointment.tenant_id = p_tenant_id and appointment.status = 'no_show' and appointment.scheduled_at::date between mw.period and mw.month_end), 0)::int as no_show,
      coalesce((select count(*) from public.appointments appointment where appointment.tenant_id = p_tenant_id and appointment.status = 'cancelled' and appointment.scheduled_at::date between mw.period and mw.month_end), 0)::int as cancelled,
      coalesce((select count(*) from public.appointments appointment where appointment.tenant_id = p_tenant_id and appointment.scheduled_at::date between mw.period and mw.month_end), 0)::int as total_booked
    from month_windows mw
  ), final_metrics as (
    select
      metrics.*,
      coalesce((select sum(line.net_amount) from public.transaction_lines line where line.tenant_id = p_tenant_id and line.occurred_at::date between (metrics.data_current_through - interval '6 days')::date and metrics.data_current_through), 0) as week_revenue,
      coalesce((select sum(line.net_amount) from public.transaction_lines line where line.tenant_id = p_tenant_id and line.occurred_at::date between (metrics.data_current_through - interval '13 days')::date and (metrics.data_current_through - interval '7 days')::date), 0) as prior_week_revenue,
      coalesce((select count(distinct appointment.patient_id) from public.appointments appointment where appointment.tenant_id = p_tenant_id and appointment.status = 'completed' and appointment.scheduled_at::date between (metrics.data_current_through - interval '89 days')::date and metrics.data_current_through), 0)::int as active_patients,
      coalesce((select count(*) from first_completed first_visit where date_trunc('month', first_visit.first_completed_at)::date = metrics.period), 0)::int as new_patients,
      coalesce((select count(distinct appointment.patient_id) from public.appointments appointment where appointment.tenant_id = p_tenant_id and appointment.status = 'completed' and appointment.scheduled_at::date between metrics.period and metrics.month_end), 0)::int as completed_patients,
      coalesce((select count(*) from public.appointments appointment where appointment.tenant_id = p_tenant_id and appointment.status = 'completed' and appointment.scheduled_at::date between metrics.period and metrics.month_end and exists (select 1 from public.appointments future_appointment where future_appointment.tenant_id = p_tenant_id and future_appointment.patient_id = appointment.patient_id and future_appointment.status in ('booked', 'completed') and future_appointment.scheduled_at > appointment.scheduled_at and future_appointment.scheduled_at <= appointment.scheduled_at + interval '30 days')), 0)::int as rebooked,
      coalesce((select count(*) from public.memberships membership where membership.tenant_id = p_tenant_id and membership.status = 'active' and membership.started_at <= metrics.month_end and (membership.ended_at is null or membership.ended_at >= metrics.period)), 0)::int as active_members,
      coalesce((select sum(membership.mrr_amount) from public.memberships membership where membership.tenant_id = p_tenant_id and membership.status = 'active' and membership.started_at <= metrics.month_end and (membership.ended_at is null or membership.ended_at >= metrics.period)), 0) as mrr,
      coalesce((select count(*) from first_completed first_visit where first_visit.first_completed_at between (metrics.data_current_through - interval '120 days')::date and (metrics.data_current_through - interval '90 days')::date), 0)::int as retention_cohort_size,
      coalesce((select count(*) from first_completed first_visit where first_visit.first_completed_at between (metrics.data_current_through - interval '120 days')::date and (metrics.data_current_through - interval '90 days')::date and exists (select 1 from public.appointments return_appointment where return_appointment.tenant_id = p_tenant_id and return_appointment.patient_id = first_visit.patient_id and return_appointment.status = 'completed' and return_appointment.scheduled_at::date > first_visit.first_completed_at and return_appointment.scheduled_at::date <= metrics.data_current_through)), 0)::int as retention_returned,
      coalesce((select sum(line.net_amount) from public.transaction_lines line join public.patients patient on patient.id = line.patient_id left join first_completed first_visit on first_visit.patient_id = line.patient_id where line.tenant_id = p_tenant_id and line.occurred_at::date between metrics.period and metrics.month_end and date_trunc('month', coalesce(first_visit.first_completed_at, patient.first_seen))::date = metrics.period), 0) as new_revenue
    from metrics
  )
  select
    p_tenant_id,
    period,
    week_revenue,
    case when prior_week_revenue = 0 then 0 else ((week_revenue - prior_week_revenue) / prior_week_revenue) * 100 end,
    mtd_revenue,
    active_patients,
    data_current_through,
    new_patients,
    greatest(completed_patients - new_patients, 0),
    new_revenue,
    greatest(mtd_revenue - new_revenue, 0),
    total_booked,
    completed,
    no_show,
    cancelled,
    rebooked,
    case when completed = 0 then 0 else mtd_revenue / completed end,
    active_members,
    mrr,
    retention_cohort_size,
    retention_returned
  from final_metrics;

  insert into public.weekly_metrics (tenant_id, week_start, revenue, new_patients)
  with first_completed as (
    select patient_id, min(scheduled_at)::date as first_completed_at
    from public.appointments
    where tenant_id = p_tenant_id and status = 'completed'
    group by patient_id
  ), weeks as (
    select date_trunc('week', occurred_at)::date as week_start, sum(net_amount) as revenue
    from public.transaction_lines
    where tenant_id = p_tenant_id
    group by 1
  )
  select
    p_tenant_id,
    week_start,
    revenue,
    coalesce((select count(*) from first_completed first_visit where date_trunc('week', first_visit.first_completed_at)::date = week_start), 0)::int
  from weeks;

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

revoke all on function public.recompute_rollups(uuid) from public, anon, authenticated;
grant execute on function public.recompute_rollups(uuid) to service_role;
