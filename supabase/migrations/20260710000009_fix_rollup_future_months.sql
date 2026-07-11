-- Fix: recompute_rollups was generating monthly summaries for future months
-- (from booked-but-not-yet-completed appointments) and computing
-- data_current_through from future appointment dates, making week_revenue
-- look at the wrong trailing window.
--
-- Changes:
-- 1. Cap max_month at CURRENT_DATE so future-booked appointments don't
--    create empty summary rows.
-- 2. data_current_through now uses only transaction and completed-appointment
--    dates, not future bookings.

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
           -- Cap at current month: never generate summaries beyond today's month
           least(date_trunc('month', max(event_date))::date,
                 date_trunc('month', CURRENT_DATE)::date) as max_month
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
      -- data_current_through: greatest ACTUAL data date (transactions + completed appointments),
      -- NOT future bookings. Capped at today for the current month.
      least(
        coalesce((
          select max(event_date)::date
          from (
            select tl.occurred_at::date as event_date
            from public.transaction_lines tl
            where tl.tenant_id = p_tenant_id
              and tl.occurred_at::date between mw.period and mw.month_end
            union all
            select a.scheduled_at::date
            from public.appointments a
            where a.tenant_id = p_tenant_id
              and a.status = 'completed'
              and a.scheduled_at::date between mw.period and mw.month_end
          ) actual_dates
        ), mw.month_end),
        CURRENT_DATE
      ) as data_current_through,
      coalesce((select sum(tl.net_amount) from public.transaction_lines tl where tl.tenant_id = p_tenant_id and tl.occurred_at::date between mw.period and mw.month_end), 0) as mtd_revenue,
      coalesce((select count(*) from public.appointments a where a.tenant_id = p_tenant_id and a.status = 'completed' and a.scheduled_at::date between mw.period and mw.month_end), 0)::int as completed,
      coalesce((select count(*) from public.appointments a where a.tenant_id = p_tenant_id and a.status = 'no_show' and a.scheduled_at::date between mw.period and mw.month_end), 0)::int as no_show,
      coalesce((select count(*) from public.appointments a where a.tenant_id = p_tenant_id and a.status = 'cancelled' and a.scheduled_at::date between mw.period and mw.month_end), 0)::int as cancelled,
      coalesce((select count(*) from public.appointments a where a.tenant_id = p_tenant_id and a.scheduled_at::date between mw.period and mw.month_end), 0)::int as total_booked
    from month_windows mw
  ), final_metrics as (
    select
      m.*,
      coalesce((select sum(tl.net_amount) from public.transaction_lines tl where tl.tenant_id = p_tenant_id and tl.occurred_at::date between (m.data_current_through - interval '6 days')::date and m.data_current_through), 0) as week_revenue,
      coalesce((select sum(tl.net_amount) from public.transaction_lines tl where tl.tenant_id = p_tenant_id and tl.occurred_at::date between (m.data_current_through - interval '13 days')::date and (m.data_current_through - interval '7 days')::date), 0) as prior_week_revenue,
      coalesce((select count(distinct a.patient_id) from public.appointments a where a.tenant_id = p_tenant_id and a.status = 'completed' and a.scheduled_at::date between (m.data_current_through - interval '89 days')::date and m.data_current_through), 0)::int as active_patients,
      coalesce((select count(*) from first_completed fc where date_trunc('month', fc.first_completed_at)::date = m.period), 0)::int as new_patients,
      coalesce((select count(distinct a.patient_id) from public.appointments a where a.tenant_id = p_tenant_id and a.status = 'completed' and a.scheduled_at::date between m.period and m.month_end), 0)::int as completed_patients,
      coalesce((select count(*) from public.appointments a where a.tenant_id = p_tenant_id and a.status = 'completed' and a.scheduled_at::date between m.period and m.month_end and exists (select 1 from public.appointments f where f.tenant_id = p_tenant_id and f.patient_id = a.patient_id and f.status in ('booked','completed') and f.scheduled_at > a.scheduled_at and f.scheduled_at <= a.scheduled_at + interval '30 days')), 0)::int as rebooked,
      coalesce((select count(*) from public.memberships mb where mb.tenant_id = p_tenant_id and mb.status = 'active' and mb.started_at <= m.month_end and (mb.ended_at is null or mb.ended_at >= m.period)), 0)::int as active_members,
      coalesce((select sum(mb.mrr_amount) from public.memberships mb where mb.tenant_id = p_tenant_id and mb.status = 'active' and mb.started_at <= m.month_end and (mb.ended_at is null or mb.ended_at >= m.period)), 0) as mrr,
      coalesce((select count(*) from first_completed fc where fc.first_completed_at between (m.data_current_through - interval '120 days')::date and (m.data_current_through - interval '90 days')::date), 0)::int as retention_cohort_size,
      coalesce((select count(*) from first_completed fc where fc.first_completed_at between (m.data_current_through - interval '120 days')::date and (m.data_current_through - interval '90 days')::date and exists (select 1 from public.appointments ra where ra.tenant_id = p_tenant_id and ra.patient_id = fc.patient_id and ra.status = 'completed' and ra.scheduled_at::date > fc.first_completed_at and ra.scheduled_at::date <= m.data_current_through)), 0)::int as retention_returned,
      coalesce((select sum(tl.net_amount) from public.transaction_lines tl join public.patients p on p.id = tl.patient_id left join first_completed fc on fc.patient_id = tl.patient_id where tl.tenant_id = p_tenant_id and tl.occurred_at::date between m.period and m.month_end and date_trunc('month', coalesce(fc.first_completed_at, p.first_seen))::date = m.period), 0) as new_revenue
    from metrics m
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
    w.week_start,
    w.revenue,
    coalesce((select count(*) from first_completed fc where date_trunc('week', fc.first_completed_at)::date = w.week_start), 0)::int
  from weeks w;

  insert into public.service_revenue (tenant_id, period, category, revenue)
  select
    p_tenant_id,
    date_trunc('month', tl.occurred_at)::date,
    coalesce(sc.category, 'other'),
    sum(tl.net_amount)
  from public.transaction_lines tl
  left join public.service_catalog sc on sc.id = tl.service_catalog_id
  where tl.tenant_id = p_tenant_id
  group by 2, 3;
end;
$$;
