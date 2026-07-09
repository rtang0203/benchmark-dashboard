-- Add ON DELETE CASCADE to rollup table FKs that predate the event backbone migration.
-- Without this, deleting a tenant row is blocked by child rows in these tables.

alter table public.monthly_summaries
  drop constraint monthly_summaries_tenant_id_fkey,
  add constraint monthly_summaries_tenant_id_fkey
    foreign key (tenant_id) references public.tenants(id) on delete cascade;

alter table public.weekly_metrics
  drop constraint weekly_metrics_tenant_id_fkey,
  add constraint weekly_metrics_tenant_id_fkey
    foreign key (tenant_id) references public.tenants(id) on delete cascade;

alter table public.service_revenue
  drop constraint service_revenue_tenant_id_fkey,
  add constraint service_revenue_tenant_id_fkey
    foreign key (tenant_id) references public.tenants(id) on delete cascade;

alter table public.equipment_metrics
  drop constraint equipment_metrics_tenant_id_fkey,
  add constraint equipment_metrics_tenant_id_fkey
    foreign key (tenant_id) references public.tenants(id) on delete cascade;

alter table public.staff_metrics
  drop constraint staff_metrics_tenant_id_fkey,
  add constraint staff_metrics_tenant_id_fkey
    foreign key (tenant_id) references public.tenants(id) on delete cascade;

alter table public.recommendations
  drop constraint recommendations_tenant_id_fkey,
  add constraint recommendations_tenant_id_fkey
    foreign key (tenant_id) references public.tenants(id) on delete cascade;
