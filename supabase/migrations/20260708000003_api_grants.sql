grant usage on schema public to authenticated, service_role;

grant select on table public.tenants to authenticated;
grant select on table public.profiles to authenticated;
grant select on table public.monthly_summaries to authenticated;
grant select on table public.weekly_metrics to authenticated;
grant select on table public.service_revenue to authenticated;
grant select on table public.equipment_metrics to authenticated;
grant select on table public.staff_metrics to authenticated;
grant select on table public.recommendations to authenticated;

grant all privileges on table public.tenants to service_role;
grant all privileges on table public.profiles to service_role;
grant all privileges on table public.monthly_summaries to service_role;
grant all privileges on table public.weekly_metrics to service_role;
grant all privileges on table public.service_revenue to service_role;
grant all privileges on table public.equipment_metrics to service_role;
grant all privileges on table public.staff_metrics to service_role;
grant all privileges on table public.recommendations to service_role;

grant execute on function private.auth_tenant_id() to authenticated;
grant execute on function private.auth_role() to authenticated;
