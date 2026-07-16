-- 1a. Extend service_revenue with gross/discount columns
alter table public.service_revenue
  add column if not exists gross numeric not null default 0,
  add column if not exists discount numeric not null default 0;

-- 1b. Create 7 new rollup tables

create table public.patient_cohorts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  cohort_month date not null,
  cohort_size int not null,
  returned_30 int,
  returned_60 int,
  returned_90 int,
  returned_180 int,
  unique (tenant_id, cohort_month)
);

alter table public.patient_cohorts enable row level security;
create policy "tenant read" on public.patient_cohorts for select to authenticated
  using (tenant_id = (select private.auth_tenant_id()) or (select private.auth_role()) = 'admin');
grant select on table public.patient_cohorts to authenticated;
grant all privileges on table public.patient_cohorts to service_role;
create index patient_cohorts_tenant_id_idx on public.patient_cohorts (tenant_id);

create table public.lapsed_patients (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  bucket text not null check (bucket in ('90_179','180_364','365_plus')),
  patient_count int not null,
  prior_year_spend numeric not null default 0,
  unique (tenant_id, bucket)
);

alter table public.lapsed_patients enable row level security;
create policy "tenant read" on public.lapsed_patients for select to authenticated
  using (tenant_id = (select private.auth_tenant_id()) or (select private.auth_role()) = 'admin');
grant select on table public.lapsed_patients to authenticated;
grant all privileges on table public.lapsed_patients to service_role;
create index lapsed_patients_tenant_id_idx on public.lapsed_patients (tenant_id);

create table public.cancellation_patterns (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  day_of_week int not null check (day_of_week between 0 and 6),
  cancelled int not null,
  completed int not null,
  unique (tenant_id, day_of_week)
);

alter table public.cancellation_patterns enable row level security;
create policy "tenant read" on public.cancellation_patterns for select to authenticated
  using (tenant_id = (select private.auth_tenant_id()) or (select private.auth_role()) = 'admin');
grant select on table public.cancellation_patterns to authenticated;
grant all privileges on table public.cancellation_patterns to service_role;
create index cancellation_patterns_tenant_id_idx on public.cancellation_patterns (tenant_id);

create table public.booking_forecast (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  week_start date not null,
  booked int not null,
  unique (tenant_id, week_start)
);

alter table public.booking_forecast enable row level security;
create policy "tenant read" on public.booking_forecast for select to authenticated
  using (tenant_id = (select private.auth_tenant_id()) or (select private.auth_role()) = 'admin');
grant select on table public.booking_forecast to authenticated;
grant all privileges on table public.booking_forecast to service_role;
create index booking_forecast_tenant_id_idx on public.booking_forecast (tenant_id);

create table public.schedule_insights (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  cancelled_no_rebook_count int not null,
  cancelled_no_rebook_prior_spend numeric not null default 0,
  unique (tenant_id)
);

alter table public.schedule_insights enable row level security;
create policy "tenant read" on public.schedule_insights for select to authenticated
  using (tenant_id = (select private.auth_tenant_id()) or (select private.auth_role()) = 'admin');
grant select on table public.schedule_insights to authenticated;
grant all privileges on table public.schedule_insights to service_role;
create index schedule_insights_tenant_id_idx on public.schedule_insights (tenant_id);

create table public.membership_plan_summary (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  plan_name text not null,
  active int not null,
  paused int not null,
  cancelled int not null,
  new_this_month int not null,
  unique (tenant_id, plan_name)
);

alter table public.membership_plan_summary enable row level security;
create policy "tenant read" on public.membership_plan_summary for select to authenticated
  using (tenant_id = (select private.auth_tenant_id()) or (select private.auth_role()) = 'admin');
grant select on table public.membership_plan_summary to authenticated;
grant all privileges on table public.membership_plan_summary to service_role;
create index membership_plan_summary_tenant_id_idx on public.membership_plan_summary (tenant_id);

create table public.staff_sales (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  period date not null,
  staff_name text not null,
  revenue numeric not null,
  gross numeric not null,
  discount numeric not null,
  transactions int not null,
  patients int not null,
  unique (tenant_id, period, staff_name)
);

alter table public.staff_sales enable row level security;
create policy "tenant read" on public.staff_sales for select to authenticated
  using (tenant_id = (select private.auth_tenant_id()) or (select private.auth_role()) = 'admin');
grant select on table public.staff_sales to authenticated;
grant all privileges on table public.staff_sales to service_role;
create index staff_sales_tenant_id_idx on public.staff_sales (tenant_id);

-- 1c. Redefine refresh_service_revenue with gross/discount columns
create or replace function public.refresh_service_revenue(p_tenant_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.service_revenue where tenant_id = p_tenant_id;

  insert into public.service_revenue (tenant_id, period, category, revenue, gross, discount)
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
    sum(line.net_amount),
    sum(line.gross_amount),
    sum(line.discount_amount)
  from public.transaction_lines line
  left join public.service_catalog catalog on catalog.id = line.service_catalog_id
  where line.tenant_id = p_tenant_id
  group by 2, 3;
end;
$$;

-- 1d. Create recompute_insights function
create or replace function public.recompute_insights(p_tenant_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ref date;
begin
  -- Delete this tenant's rows from all 7 new tables
  delete from public.patient_cohorts where tenant_id = p_tenant_id;
  delete from public.lapsed_patients where tenant_id = p_tenant_id;
  delete from public.cancellation_patterns where tenant_id = p_tenant_id;
  delete from public.booking_forecast where tenant_id = p_tenant_id;
  delete from public.schedule_insights where tenant_id = p_tenant_id;
  delete from public.membership_plan_summary where tenant_id = p_tenant_id;
  delete from public.staff_sales where tenant_id = p_tenant_id;

  -- Compute reference date
  select least(coalesce(max(event_date), current_date), current_date) into v_ref
  from (
    select occurred_at::date as event_date from public.transaction_lines where tenant_id = p_tenant_id
    union all
    select scheduled_at::date from public.appointments where tenant_id = p_tenant_id and status = 'completed'
  ) events;

  if not exists (select 1 from public.transaction_lines where tenant_id = p_tenant_id)
     and not exists (select 1 from public.appointments where tenant_id = p_tenant_id) then
    return;
  end if;

  -- patient_cohorts (cap: 24 most recent cohort months)
  with first_completed as (
    select patient_id, min(scheduled_at)::date as first_completed_at
    from public.appointments
    where tenant_id = p_tenant_id and status = 'completed'
    group by patient_id
  ), cohorts as (
    select
      date_trunc('month', first_completed_at)::date as cohort_month,
      count(*) as cohort_size
    from first_completed
    group by 1
    order by 1 desc
    limit 24
  )
  insert into public.patient_cohorts (tenant_id, cohort_month, cohort_size, returned_30, returned_60, returned_90, returned_180)
  select
    p_tenant_id,
    c.cohort_month,
    c.cohort_size::int,
    case when (date_trunc('month', c.cohort_month) + interval '1 month - 1 day')::date + 30 <= v_ref
      then (select count(*) from first_completed fc
            join public.appointments a on a.patient_id = fc.patient_id
              and a.tenant_id = p_tenant_id and a.status = 'completed'
              and a.scheduled_at::date > fc.first_completed_at
              and a.scheduled_at::date <= fc.first_completed_at + 30
            where date_trunc('month', fc.first_completed_at)::date = c.cohort_month)::int
      else null end,
    case when (date_trunc('month', c.cohort_month) + interval '1 month - 1 day')::date + 60 <= v_ref
      then (select count(*) from first_completed fc
            join public.appointments a on a.patient_id = fc.patient_id
              and a.tenant_id = p_tenant_id and a.status = 'completed'
              and a.scheduled_at::date > fc.first_completed_at
              and a.scheduled_at::date <= fc.first_completed_at + 60
            where date_trunc('month', fc.first_completed_at)::date = c.cohort_month)::int
      else null end,
    case when (date_trunc('month', c.cohort_month) + interval '1 month - 1 day')::date + 90 <= v_ref
      then (select count(*) from first_completed fc
            join public.appointments a on a.patient_id = fc.patient_id
              and a.tenant_id = p_tenant_id and a.status = 'completed'
              and a.scheduled_at::date > fc.first_completed_at
              and a.scheduled_at::date <= fc.first_completed_at + 90
            where date_trunc('month', fc.first_completed_at)::date = c.cohort_month)::int
      else null end,
    case when (date_trunc('month', c.cohort_month) + interval '1 month - 1 day')::date + 180 <= v_ref
      then (select count(*) from first_completed fc
            join public.appointments a on a.patient_id = fc.patient_id
              and a.tenant_id = p_tenant_id and a.status = 'completed'
              and a.scheduled_at::date > fc.first_completed_at
              and a.scheduled_at::date <= fc.first_completed_at + 180
            where date_trunc('month', fc.first_completed_at)::date = c.cohort_month)::int
      else null end
  from cohorts c;

  -- lapsed_patients
  with patient_last_visit as (
    select patient_id, max(scheduled_at::date) as last_visit
    from public.appointments
    where tenant_id = p_tenant_id and status = 'completed'
    group by patient_id
  ), not_rebooked as (
    select plv.patient_id, plv.last_visit
    from patient_last_visit plv
    where not exists (
      select 1 from public.appointments a
      where a.tenant_id = p_tenant_id
        and a.patient_id = plv.patient_id
        and a.status = 'booked'
        and a.scheduled_at::date > v_ref
    )
  ), bucketed as (
    select
      case
        when v_ref - last_visit between 90 and 179 then '90_179'
        when v_ref - last_visit between 180 and 364 then '180_364'
        when v_ref - last_visit >= 365 then '365_plus'
        else null
      end as bucket,
      patient_id,
      last_visit
    from not_rebooked
  )
  insert into public.lapsed_patients (tenant_id, bucket, patient_count, prior_year_spend)
  select
    p_tenant_id,
    b.bucket,
    count(*)::int,
    coalesce(sum((
      select coalesce(sum(tl.net_amount), 0)
      from public.transaction_lines tl
      where tl.tenant_id = p_tenant_id
        and tl.patient_id = b.patient_id
        and tl.occurred_at::date between b.last_visit - 365 and b.last_visit
    )), 0)
  from bucketed b
  where b.bucket is not null
  group by b.bucket
  having count(*) > 0;

  -- cancellation_patterns (last 365 days)
  insert into public.cancellation_patterns (tenant_id, day_of_week, cancelled, completed)
  select
    p_tenant_id,
    extract(dow from scheduled_at)::int,
    count(*) filter (where status = 'cancelled'),
    count(*) filter (where status = 'completed')
  from public.appointments
  where tenant_id = p_tenant_id
    and scheduled_at::date between v_ref - 365 and v_ref
  group by 2
  having count(*) filter (where status = 'cancelled') + count(*) filter (where status = 'completed') > 0;

  -- schedule_insights (single row, always insert)
  insert into public.schedule_insights (tenant_id, cancelled_no_rebook_count, cancelled_no_rebook_prior_spend)
  with patient_latest as (
    select patient_id, status
    from (
      select patient_id, status,
             row_number() over (partition by patient_id order by scheduled_at desc) as rn
      from public.appointments
      where tenant_id = p_tenant_id
    ) ranked
    where rn = 1
  ), at_risk as (
    select pl.patient_id
    from patient_latest pl
    where pl.status = 'cancelled'
      and not exists (
        select 1 from public.appointments a
        where a.tenant_id = p_tenant_id
          and a.patient_id = pl.patient_id
          and a.status = 'booked'
          and a.scheduled_at::date > v_ref
      )
  )
  select
    p_tenant_id,
    (select count(*) from at_risk)::int,
    coalesce((
      select sum(tl.net_amount)
      from public.transaction_lines tl
      join at_risk ar on ar.patient_id = tl.patient_id
      where tl.tenant_id = p_tenant_id
        and tl.occurred_at::date between v_ref - 365 and v_ref
    ), 0);

  -- booking_forecast (next 56 days)
  insert into public.booking_forecast (tenant_id, week_start, booked)
  select
    p_tenant_id,
    date_trunc('week', scheduled_at)::date,
    count(*)::int
  from public.appointments
  where tenant_id = p_tenant_id
    and status = 'booked'
    and scheduled_at::date > v_ref
    and scheduled_at::date <= v_ref + 56
  group by 2;

  -- membership_plan_summary
  insert into public.membership_plan_summary (tenant_id, plan_name, active, paused, cancelled, new_this_month)
  select
    p_tenant_id,
    plan_name,
    count(*) filter (where status = 'active')::int,
    count(*) filter (where status = 'paused')::int,
    count(*) filter (where status = 'cancelled')::int,
    count(*) filter (where date_trunc('month', started_at) = date_trunc('month', v_ref))::int
  from public.memberships
  where tenant_id = p_tenant_id
  group by plan_name;

  -- staff_sales
  insert into public.staff_sales (tenant_id, period, staff_name, revenue, gross, discount, transactions, patients)
  select
    p_tenant_id,
    date_trunc('month', line.occurred_at)::date,
    prov.name,
    sum(line.net_amount),
    sum(line.gross_amount),
    sum(line.discount_amount),
    count(*)::int,
    count(distinct line.patient_id)::int
  from public.transaction_lines line
  join public.providers prov on prov.id = line.provider_id
  left join public.service_catalog catalog on catalog.id = line.service_catalog_id
  where line.tenant_id = p_tenant_id
    and line.provider_id is not null
    and coalesce(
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
    ) not in ('gift_card', 'account_credit', 'gratuity')
  group by 2, 3;
end;
$$;

revoke all on function public.recompute_insights(uuid) from public, anon, authenticated;
grant execute on function public.recompute_insights(uuid) to service_role;

-- 1e. Redefine recompute_rollups to cascade into refresh_service_revenue + recompute_insights
create or replace function public.recompute_rollups(p_tenant_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.monthly_summaries where tenant_id = p_tenant_id;
  delete from public.weekly_metrics where tenant_id = p_tenant_id;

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

  perform public.refresh_service_revenue(p_tenant_id);
  perform public.recompute_insights(p_tenant_id);
end;
$$;

revoke all on function public.recompute_rollups(uuid) from public, anon, authenticated;
grant execute on function public.recompute_rollups(uuid) to service_role;

-- 1f. Redefine map_service_aliases to call only recompute_rollups (which cascades)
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

revoke all on function public.refresh_service_revenue(uuid) from public, anon, authenticated;
revoke all on function public.map_service_aliases(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.refresh_service_revenue(uuid) to service_role;
grant execute on function public.map_service_aliases(uuid, jsonb) to service_role;

-- 1g. Reload PostgREST schema cache
notify pgrst, 'reload schema';
