create or replace function public.resolve_recovered_import_errors(p_tenant_id uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  resolved_count integer;
begin
  update public.import_errors as import_error
  set resolved = true
  from public.import_logs as import_log
  where import_error.import_id = import_log.id
    and import_error.resolved = false
    and import_log.tenant_id = p_tenant_id
    and nullif(btrim(import_error.raw ->> 'externalId'), '') is not null
    and (
      exists (
        select 1
        from public.appointments
        where tenant_id = p_tenant_id
          and external_id = import_error.raw ->> 'externalId'
      )
      or exists (
        select 1
        from public.transaction_lines
        where tenant_id = p_tenant_id
          and external_id = import_error.raw ->> 'externalId'
      )
    );

  get diagnostics resolved_count = row_count;
  return resolved_count;
end;
$$;

revoke all on function public.resolve_recovered_import_errors(uuid) from public, anon, authenticated;
grant execute on function public.resolve_recovered_import_errors(uuid) to service_role;

select public.resolve_recovered_import_errors(id)
from public.tenants;
