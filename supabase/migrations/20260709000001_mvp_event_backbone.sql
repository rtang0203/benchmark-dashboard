alter table public.tenants
  add column tier text not null default 'freedom'
  check (tier in ('freedom','voice','clarity','growth'));

create table public.locations (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  name text not null,
  address text,
  is_primary boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.providers (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  location_id uuid references public.locations(id) on delete set null,
  name text not null,
  role text not null,
  start_date date,
  end_date date,
  comp_model jsonb,
  created_at timestamptz not null default now()
);

create table public.service_catalog (
  id uuid primary key default gen_random_uuid(),
  category text not null check (category in ('tox','filler','biostimulator','laser','skin','membership','retail','wellness','other')),
  name text not null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.service_aliases (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  raw_name text not null,
  service_catalog_id uuid not null references public.service_catalog(id),
  created_at timestamptz not null default now(),
  unique (tenant_id, raw_name)
);

create table public.tenant_secrets (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null unique references public.tenants(id) on delete cascade,
  patient_salt text not null,
  created_at timestamptz not null default now()
);

create table public.patients (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  external_hash text not null,
  first_seen date,
  created_at timestamptz not null default now(),
  unique (tenant_id, external_hash)
);

create table public.import_logs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  filename text not null,
  template text not null,
  rows_total int not null default 0,
  rows_ok int not null default 0,
  rows_error int not null default 0,
  operator_id uuid references public.profiles(id) on delete set null,
  status text not null check (status in ('processing','complete','failed')),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.import_errors (
  id uuid primary key default gen_random_uuid(),
  import_id uuid not null references public.import_logs(id) on delete cascade,
  row_number int not null,
  raw jsonb not null,
  error text not null,
  resolved boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.appointments (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  location_id uuid references public.locations(id) on delete set null,
  provider_id uuid references public.providers(id) on delete set null,
  patient_id uuid not null references public.patients(id) on delete cascade,
  external_id text,
  scheduled_at timestamptz not null,
  duration_min int,
  status text not null check (status in ('booked','completed','no_show','cancelled','other')),
  source text,
  import_id uuid references public.import_logs(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (tenant_id, external_id)
);

create table public.transaction_lines (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  appointment_id uuid references public.appointments(id) on delete set null,
  patient_id uuid references public.patients(id) on delete set null,
  provider_id uuid references public.providers(id) on delete set null,
  occurred_at timestamptz not null,
  raw_service_name text not null,
  service_catalog_id uuid references public.service_catalog(id) on delete set null,
  quantity numeric,
  gross_amount numeric not null,
  discount_amount numeric not null default 0,
  net_amount numeric not null,
  import_id uuid references public.import_logs(id) on delete set null,
  external_id text,
  created_at timestamptz not null default now(),
  unique (tenant_id, external_id)
);

create table public.memberships (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  patient_id uuid not null references public.patients(id) on delete cascade,
  plan_name text not null,
  mrr_amount numeric not null,
  started_at date not null,
  ended_at date,
  status text not null check (status in ('active','cancelled','paused')),
  created_at timestamptz not null default now()
);

create table public.competitors (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  name text not null,
  place_id text,
  website text,
  ig_handle text,
  tracked boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.competitor_snapshots (
  id uuid primary key default gen_random_uuid(),
  competitor_id uuid not null references public.competitors(id) on delete cascade,
  captured_at timestamptz not null,
  kind text not null check (kind in ('pricing','reviews','ig','ads','menu')),
  payload jsonb not null,
  raw_ref text,
  created_at timestamptz not null default now()
);

create table public.market_events (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  competitor_id uuid references public.competitors(id) on delete set null,
  event_type text not null,
  occurred_at timestamptz not null,
  detail jsonb not null,
  created_at timestamptz not null default now()
);

create table public.service_requests (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  requested_by uuid not null references public.profiles(id) on delete restrict,
  service_key text not null,
  context jsonb not null,
  note text,
  status text not null default 'new' check (status in ('new','in_progress','closed')),
  created_at timestamptz not null default now()
);

create table public.exit_intents (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  set_by uuid not null references public.profiles(id) on delete restrict,
  intent text not null check (intent in ('no','maybe_3_5yr','yes_24mo')),
  set_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create table public.attributions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  source_kind text not null,
  source_ref text not null,
  appointment_id uuid references public.appointments(id) on delete set null,
  realized_amount numeric,
  attributed_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create table public.services_catalog_items (
  id uuid primary key default gen_random_uuid(),
  service_key text not null unique,
  category text not null check (category in ('GROW','RUN','MONEY','EXIT')),
  name text not null,
  description text not null,
  active boolean not null default true,
  sort_order int not null,
  created_at timestamptz not null default now()
);

alter table public.recommendations drop constraint if exists recommendations_category_check;
alter table public.recommendations drop constraint if exists recommendations_status_check;
alter table public.recommendations alter column impact_per_month drop not null;
alter table public.recommendations
  add column impact_note text,
  add column effort text not null default 'med' check (effort in ('low','med','high')),
  add column evidence jsonb,
  add column mapped_action text,
  add column snoozed_until date,
  add column author_id uuid references public.profiles(id) on delete set null,
  add column published_at timestamptz;
update public.recommendations
set status = case status when 'active' then 'new' when 'archived' then 'dismissed' else status end,
    published_at = case when status = 'active' then created_at else published_at end;
alter table public.recommendations
  add constraint recommendations_category_check check (category in ('Equipment','Staff','Retention','Revenue','Marketing')),
  add constraint recommendations_status_check check (status in ('draft','new','accepted','in_progress','done','measured','dismissed','snoozed'));

insert into storage.buckets (id, name, public, file_size_limit)
values ('service-request-attachments', 'service-request-attachments', false, 10485760)
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit;

alter table public.locations enable row level security;
alter table public.providers enable row level security;
alter table public.service_catalog enable row level security;
alter table public.service_aliases enable row level security;
alter table public.tenant_secrets enable row level security;
alter table public.patients enable row level security;
alter table public.import_logs enable row level security;
alter table public.import_errors enable row level security;
alter table public.appointments enable row level security;
alter table public.transaction_lines enable row level security;
alter table public.memberships enable row level security;
alter table public.competitors enable row level security;
alter table public.competitor_snapshots enable row level security;
alter table public.market_events enable row level security;
alter table public.service_requests enable row level security;
alter table public.exit_intents enable row level security;
alter table public.attributions enable row level security;
alter table public.services_catalog_items enable row level security;

create policy "tenant read" on public.locations for select to authenticated
  using (tenant_id = (select private.auth_tenant_id()) or (select private.auth_role()) = 'admin');
create policy "tenant read" on public.providers for select to authenticated
  using (tenant_id = (select private.auth_tenant_id()) or (select private.auth_role()) = 'admin');
create policy "authenticated read" on public.service_catalog for select to authenticated using (true);
create policy "tenant read" on public.service_aliases for select to authenticated
  using (tenant_id = (select private.auth_tenant_id()) or (select private.auth_role()) = 'admin');
create policy "tenant read" on public.patients for select to authenticated
  using (tenant_id = (select private.auth_tenant_id()) or (select private.auth_role()) = 'admin');
create policy "tenant read" on public.import_logs for select to authenticated
  using (tenant_id = (select private.auth_tenant_id()) or (select private.auth_role()) = 'admin');
create policy "tenant read through import" on public.import_errors for select to authenticated
  using (exists (
    select 1 from public.import_logs l
    where l.id = import_errors.import_id
      and (l.tenant_id = (select private.auth_tenant_id()) or (select private.auth_role()) = 'admin')
  ));
create policy "tenant read" on public.appointments for select to authenticated
  using (tenant_id = (select private.auth_tenant_id()) or (select private.auth_role()) = 'admin');
create policy "tenant read" on public.transaction_lines for select to authenticated
  using (tenant_id = (select private.auth_tenant_id()) or (select private.auth_role()) = 'admin');
create policy "tenant read" on public.memberships for select to authenticated
  using (tenant_id = (select private.auth_tenant_id()) or (select private.auth_role()) = 'admin');
create policy "tenant read" on public.competitors for select to authenticated
  using (tenant_id = (select private.auth_tenant_id()) or (select private.auth_role()) = 'admin');
create policy "tenant read through competitor" on public.competitor_snapshots for select to authenticated
  using (exists (
    select 1 from public.competitors c
    where c.id = competitor_snapshots.competitor_id
      and (c.tenant_id = (select private.auth_tenant_id()) or (select private.auth_role()) = 'admin')
  ));
create policy "tenant read" on public.market_events for select to authenticated
  using (tenant_id = (select private.auth_tenant_id()) or (select private.auth_role()) = 'admin');
create policy "tenant read" on public.service_requests for select to authenticated
  using (tenant_id = (select private.auth_tenant_id()) or (select private.auth_role()) = 'admin');
create policy "tenant read" on public.exit_intents for select to authenticated
  using (tenant_id = (select private.auth_tenant_id()) or (select private.auth_role()) = 'admin');
create policy "tenant read" on public.attributions for select to authenticated
  using (tenant_id = (select private.auth_tenant_id()) or (select private.auth_role()) = 'admin');
create policy "authenticated read" on public.services_catalog_items for select to authenticated using (true);

create index locations_tenant_id_idx on public.locations (tenant_id);
create index providers_tenant_id_idx on public.providers (tenant_id);
create index service_aliases_tenant_id_raw_name_idx on public.service_aliases (tenant_id, raw_name);
create index patients_tenant_id_idx on public.patients (tenant_id);
create index import_logs_tenant_id_idx on public.import_logs (tenant_id);
create index import_errors_import_id_idx on public.import_errors (import_id);
create index appointments_tenant_id_scheduled_at_idx on public.appointments (tenant_id, scheduled_at);
create index appointments_tenant_id_patient_id_idx on public.appointments (tenant_id, patient_id);
create index transaction_lines_tenant_id_occurred_at_idx on public.transaction_lines (tenant_id, occurred_at);
create index transaction_lines_tenant_id_raw_service_name_idx on public.transaction_lines (tenant_id, raw_service_name);
create index memberships_tenant_id_started_at_idx on public.memberships (tenant_id, started_at);
create index competitors_tenant_id_idx on public.competitors (tenant_id);
create index competitor_snapshots_competitor_id_idx on public.competitor_snapshots (competitor_id);
create index market_events_tenant_id_idx on public.market_events (tenant_id);
create index service_requests_tenant_id_idx on public.service_requests (tenant_id);
create index exit_intents_tenant_id_set_at_idx on public.exit_intents (tenant_id, set_at desc);
create index attributions_tenant_id_idx on public.attributions (tenant_id);

insert into public.service_catalog (category, name)
values
  ('tox', 'Botox/Dysport'),
  ('tox', 'Xeomin'),
  ('filler', 'HA filler'),
  ('filler', 'Lip filler'),
  ('biostimulator', 'Sculptra'),
  ('biostimulator', 'Radiesse'),
  ('laser', 'IPL photofacial'),
  ('laser', 'Laser hair removal'),
  ('laser', 'Resurfacing'),
  ('skin', 'Facial'),
  ('skin', 'Chemical peel'),
  ('skin', 'Microneedling'),
  ('membership', 'Monthly membership'),
  ('retail', 'Skincare retail'),
  ('wellness', 'Peptides/wellness'),
  ('wellness', 'IV therapy'),
  ('other', 'Other service');

insert into public.services_catalog_items (service_key, category, name, description, sort_order)
values
  ('find_buyer', 'GROW', 'Find me a buyer', 'Start a confidential buyer search with Benchmark context attached.', 10),
  ('equipment_quote', 'MONEY', 'Check this equipment quote', 'Upload a quote and ask Benchmark to review the economics.', 20),
  ('equipment_sourcing', 'MONEY', 'Source equipment', 'Ask Benchmark to source options for a planned equipment purchase.', 30),
  ('hire_injector', 'RUN', 'Hire an injector', 'Request help finding and evaluating injector candidates.', 40),
  ('lease_negotiation', 'MONEY', 'Negotiate my lease', 'Ask Benchmark to review leverage and next steps for a lease negotiation.', 50),
  ('peptide_program', 'GROW', 'Launch peptides/wellness', 'Request a launch plan for peptides or a wellness program.', 60),
  ('project:growth-plan', 'GROW', 'Growth plan', 'Prioritize the next projects that can increase demand and conversion.', 70),
  ('project:ops-review', 'RUN', 'Ops review', 'Review scheduling, utilization, and team workflows for operational drag.', 80),
  ('project:margin-review', 'MONEY', 'Margin review', 'Find margin leaks across pricing, mix, equipment, and labor.', 90),
  ('project:exit-readiness', 'EXIT', 'Exit readiness', 'Prepare a clean operating story and data package for an eventual exit.', 100);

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
           date_trunc('month', max(event_date))::date as max_month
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
      -- NATE REVIEW data_current_through uses the greatest event date inside the period.
      coalesce((
        select max(event_date)::date
        from (
          select tl.occurred_at::date as event_date from public.transaction_lines tl where tl.tenant_id = p_tenant_id and tl.occurred_at::date between mw.period and mw.month_end
          union all
          select a.scheduled_at::date from public.appointments a where a.tenant_id = p_tenant_id and a.scheduled_at::date between mw.period and mw.month_end
          union all
          select m.started_at from public.memberships m where m.tenant_id = p_tenant_id and m.started_at between mw.period and mw.month_end
        ) event_dates
      ), mw.month_end) as data_current_through,
      -- NATE REVIEW mtd_revenue is monthly net transaction amount.
      coalesce((select sum(tl.net_amount) from public.transaction_lines tl where tl.tenant_id = p_tenant_id and tl.occurred_at::date between mw.period and mw.month_end), 0) as mtd_revenue,
      -- NATE REVIEW completed appointments in the calendar month.
      coalesce((select count(*) from public.appointments a where a.tenant_id = p_tenant_id and a.status = 'completed' and a.scheduled_at::date between mw.period and mw.month_end), 0)::int as completed,
      -- NATE REVIEW no-show appointments in the calendar month.
      coalesce((select count(*) from public.appointments a where a.tenant_id = p_tenant_id and a.status = 'no_show' and a.scheduled_at::date between mw.period and mw.month_end), 0)::int as no_show,
      -- NATE REVIEW cancelled appointments in the calendar month.
      coalesce((select count(*) from public.appointments a where a.tenant_id = p_tenant_id and a.status = 'cancelled' and a.scheduled_at::date between mw.period and mw.month_end), 0)::int as cancelled,
      -- NATE REVIEW total_booked counts all monthly appointment rows.
      coalesce((select count(*) from public.appointments a where a.tenant_id = p_tenant_id and a.scheduled_at::date between mw.period and mw.month_end), 0)::int as total_booked
    from month_windows mw
  ), final_metrics as (
    select
      m.*,
      -- NATE REVIEW week_revenue is trailing 7 day net revenue ending at data_current_through.
      coalesce((select sum(tl.net_amount) from public.transaction_lines tl where tl.tenant_id = p_tenant_id and tl.occurred_at::date between (m.data_current_through - interval '6 days')::date and m.data_current_through), 0) as week_revenue,
      -- NATE REVIEW prior_week_revenue supports delta calculation.
      coalesce((select sum(tl.net_amount) from public.transaction_lines tl where tl.tenant_id = p_tenant_id and tl.occurred_at::date between (m.data_current_through - interval '13 days')::date and (m.data_current_through - interval '7 days')::date), 0) as prior_week_revenue,
      -- NATE REVIEW active_patients are completed-visit patients in trailing 90 days.
      coalesce((select count(distinct a.patient_id) from public.appointments a where a.tenant_id = p_tenant_id and a.status = 'completed' and a.scheduled_at::date between (m.data_current_through - interval '89 days')::date and m.data_current_through), 0)::int as active_patients,
      -- NATE REVIEW new_patients are patients whose first completed appointment month equals the period month.
      coalesce((select count(*) from first_completed fc where date_trunc('month', fc.first_completed_at)::date = m.period), 0)::int as new_patients,
      -- NATE REVIEW distinct monthly completed patients supports returning patient calculation.
      coalesce((select count(distinct a.patient_id) from public.appointments a where a.tenant_id = p_tenant_id and a.status = 'completed' and a.scheduled_at::date between m.period and m.month_end), 0)::int as completed_patients,
      -- NATE REVIEW rebooked uses later scheduled appointments within 30 days because booking-created time is unavailable.
      coalesce((select count(*) from public.appointments a where a.tenant_id = p_tenant_id and a.status = 'completed' and a.scheduled_at::date between m.period and m.month_end and exists (select 1 from public.appointments f where f.tenant_id = p_tenant_id and f.patient_id = a.patient_id and f.status in ('booked','completed') and f.scheduled_at > a.scheduled_at and f.scheduled_at <= a.scheduled_at + interval '30 days')), 0)::int as rebooked,
      -- NATE REVIEW active_members counts active memberships overlapping the period.
      coalesce((select count(*) from public.memberships mb where mb.tenant_id = p_tenant_id and mb.status = 'active' and mb.started_at <= m.month_end and (mb.ended_at is null or mb.ended_at >= m.period)), 0)::int as active_members,
      -- NATE REVIEW mrr sums active memberships overlapping the period.
      coalesce((select sum(mb.mrr_amount) from public.memberships mb where mb.tenant_id = p_tenant_id and mb.status = 'active' and mb.started_at <= m.month_end and (mb.ended_at is null or mb.ended_at >= m.period)), 0) as mrr,
      -- NATE REVIEW retention_cohort_size counts first completed appointments 90 to 120 days before data_current_through.
      coalesce((select count(*) from first_completed fc where fc.first_completed_at between (m.data_current_through - interval '120 days')::date and (m.data_current_through - interval '90 days')::date), 0)::int as retention_cohort_size,
      -- NATE REVIEW retention_returned counts cohort patients with any later completed appointment by data_current_through.
      coalesce((select count(*) from first_completed fc where fc.first_completed_at between (m.data_current_through - interval '120 days')::date and (m.data_current_through - interval '90 days')::date and exists (select 1 from public.appointments ra where ra.tenant_id = p_tenant_id and ra.patient_id = fc.patient_id and ra.status = 'completed' and ra.scheduled_at::date > fc.first_completed_at and ra.scheduled_at::date <= m.data_current_through)), 0)::int as retention_returned,
      -- NATE REVIEW new_revenue uses first completed appointment month, falling back to patient first_seen month.
      coalesce((select sum(tl.net_amount) from public.transaction_lines tl join public.patients p on p.id = tl.patient_id left join first_completed fc on fc.patient_id = tl.patient_id where tl.tenant_id = p_tenant_id and tl.occurred_at::date between m.period and m.month_end and date_trunc('month', coalesce(fc.first_completed_at, p.first_seen))::date = m.period), 0) as new_revenue
    from metrics m
  )
  select
    p_tenant_id,
    period,
    week_revenue,
    -- NATE REVIEW week_revenue_delta_pct returns 0 when the prior period is 0.
    case when prior_week_revenue = 0 then 0 else ((week_revenue - prior_week_revenue) / prior_week_revenue) * 100 end,
    mtd_revenue,
    active_patients,
    data_current_through,
    new_patients,
    -- NATE REVIEW returning_patients is monthly completed distinct patients minus new patients, floored at 0.
    greatest(completed_patients - new_patients, 0),
    new_revenue,
    -- NATE REVIEW returning_revenue is monthly revenue minus new revenue, floored at 0.
    greatest(mtd_revenue - new_revenue, 0),
    total_booked,
    completed,
    no_show,
    cancelled,
    rebooked,
    -- NATE REVIEW avg_ticket is mtd_revenue divided by completed appointments, or 0.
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

revoke all on function public.recompute_rollups(uuid) from public, anon, authenticated;
grant execute on function public.recompute_rollups(uuid) to service_role;

grant select on table public.locations, public.providers, public.service_catalog, public.service_aliases, public.patients, public.appointments, public.transaction_lines, public.memberships, public.competitors, public.competitor_snapshots, public.market_events, public.service_requests, public.exit_intents, public.attributions, public.import_logs, public.import_errors, public.services_catalog_items to authenticated;

grant all privileges on table public.locations, public.providers, public.service_catalog, public.service_aliases, public.tenant_secrets, public.patients, public.import_logs, public.import_errors, public.appointments, public.transaction_lines, public.memberships, public.competitors, public.competitor_snapshots, public.market_events, public.service_requests, public.exit_intents, public.attributions, public.services_catalog_items, public.recommendations to service_role;
