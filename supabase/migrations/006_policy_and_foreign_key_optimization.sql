-- Keep read policies separate from operator write policies to avoid
-- overlapping permissive SELECT policies while preserving role behavior.
drop policy if exists "authenticated manage devices" on public.devices;
create policy "authenticated insert devices" on public.devices for insert to authenticated with check (private.is_netpulse_operator());
create policy "authenticated update devices" on public.devices for update to authenticated using (private.is_netpulse_operator()) with check (private.is_netpulse_operator());
create policy "authenticated delete devices" on public.devices for delete to authenticated using (private.is_netpulse_operator());

drop policy if exists "authenticated manage locations" on public.locations;
create policy "authenticated insert locations" on public.locations for insert to authenticated with check (private.is_netpulse_operator());
create policy "authenticated update locations" on public.locations for update to authenticated using (private.is_netpulse_operator()) with check (private.is_netpulse_operator());
create policy "authenticated delete locations" on public.locations for delete to authenticated using (private.is_netpulse_operator());

drop policy if exists "authenticated manage maintenance" on public.maintenance_windows;
create policy "authenticated insert maintenance" on public.maintenance_windows for insert to authenticated with check (private.is_netpulse_operator());
create policy "authenticated update maintenance" on public.maintenance_windows for update to authenticated using (private.is_netpulse_operator()) with check (private.is_netpulse_operator());
create policy "authenticated delete maintenance" on public.maintenance_windows for delete to authenticated using (private.is_netpulse_operator());

drop policy if exists "members can read own membership" on public.organization_members;
create policy "members can read own membership" on public.organization_members
  for select to authenticated using (user_id = (select auth.uid()));

create index if not exists audit_log_actor_id_idx on public.audit_log(actor_id);
create index if not exists incidents_acknowledged_by_idx on public.incidents(acknowledged_by);
create index if not exists maintenance_windows_created_by_idx on public.maintenance_windows(created_by);
create index if not exists maintenance_windows_device_id_idx on public.maintenance_windows(device_id);
create index if not exists maintenance_windows_location_id_idx on public.maintenance_windows(location_id);
create index if not exists monitoring_agents_location_id_idx on public.monitoring_agents(location_id);
create index if not exists ping_jobs_device_id_idx on public.ping_jobs(device_id);
create index if not exists ping_results_agent_id_idx on public.ping_results(agent_id);
