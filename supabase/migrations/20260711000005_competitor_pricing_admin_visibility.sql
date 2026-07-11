-- Admin review requires visibility into pending and rejected observations; client
-- visibility remains limited to published rows for tracked competitors.
drop policy if exists "tenant read published offerings" on public.competitor_offering_observations;
create policy "tenant read published offerings" on public.competitor_offering_observations for select to authenticated
  using (
    (select private.auth_role()) = 'admin'
    or (
      publication_status = 'published'
      and exists (
        select 1 from public.tenant_competitors tracking
        where tracking.competitor_id = competitor_offering_observations.competitor_id
          and tracking.tenant_id = (select private.auth_tenant_id())
          and tracking.tracked = true
      )
    )
  );
