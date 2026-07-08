create table monthly_summaries (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  period date not null,
  week_revenue numeric not null,
  week_revenue_delta_pct numeric not null,
  mtd_revenue numeric not null,
  active_patients int not null,
  data_current_through date not null,
  new_patients int not null,
  returning_patients int not null,
  new_revenue numeric not null,
  returning_revenue numeric not null,
  total_booked int not null,
  completed int not null,
  no_show int not null,
  cancelled int not null,
  rebooked int not null,
  avg_ticket numeric not null,
  active_members int not null,
  mrr numeric not null,
  retention_cohort_size int not null,
  retention_returned int not null,
  unique (tenant_id, period)
);

create table weekly_metrics (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  week_start date not null,
  revenue numeric not null,
  new_patients int not null,
  unique (tenant_id, week_start)
);

create table service_revenue (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  period date not null,
  category text not null,
  revenue numeric not null,
  unique (tenant_id, period, category)
);

create table equipment_metrics (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  period date not null,
  name text not null,
  monthly_payment numeric not null,
  payoff_balance numeric not null,
  utilization_pct numeric not null,
  revenue_generated numeric not null,
  net_contribution numeric not null,
  unique (tenant_id, period, name)
);

create table staff_metrics (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  period date not null,
  name text not null,
  role text not null,
  revenue_produced numeric not null,
  base_comp numeric not null,
  incentive numeric not null,
  flagged boolean not null default false,
  unique (tenant_id, period, name)
);

create table recommendations (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  title text not null,
  detail text not null,
  category text not null check (category in ('Equipment','Staff','Retention','Revenue','Marketing')),
  impact_per_month numeric not null,
  status text not null default 'active' check (status in ('active','archived')),
  created_at timestamptz not null default now()
);

alter table monthly_summaries enable row level security;
alter table weekly_metrics enable row level security;
alter table service_revenue enable row level security;
alter table equipment_metrics enable row level security;
alter table staff_metrics enable row level security;
alter table recommendations enable row level security;

create policy "tenant read" on monthly_summaries for select to authenticated
  using (tenant_id = (select private.auth_tenant_id()) or (select private.auth_role()) = 'admin');

create policy "tenant read" on weekly_metrics for select to authenticated
  using (tenant_id = (select private.auth_tenant_id()) or (select private.auth_role()) = 'admin');

create policy "tenant read" on service_revenue for select to authenticated
  using (tenant_id = (select private.auth_tenant_id()) or (select private.auth_role()) = 'admin');

create policy "tenant read" on equipment_metrics for select to authenticated
  using (tenant_id = (select private.auth_tenant_id()) or (select private.auth_role()) = 'admin');

create policy "tenant read" on staff_metrics for select to authenticated
  using (tenant_id = (select private.auth_tenant_id()) or (select private.auth_role()) = 'admin');

create policy "tenant read" on recommendations for select to authenticated
  using (tenant_id = (select private.auth_tenant_id()) or (select private.auth_role()) = 'admin');

create index recommendations_tenant_id_idx on recommendations (tenant_id);
