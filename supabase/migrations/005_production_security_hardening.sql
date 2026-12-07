-- NetPulse production security hardening.
-- RLS policies existed but were not enabled on the live public tables.
alter table public.organization_members enable row level security;
alter table public.organization_settings enable row level security;
alter table public.locations enable row level security;
alter table public.monitoring_agents enable row level security;
alter table public.devices enable row level security;
alter table public.ping_results enable row level security;
alter table public.ping_jobs enable row level security;
alter table public.incidents enable row level security;
alter table public.maintenance_windows enable row level security;
alter table public.audit_log enable row level security;

revoke all privileges on table
  public.organization_members,
  public.organization_settings,
  public.locations,
  public.monitoring_agents,
  public.devices,
  public.ping_results,
  public.ping_jobs,
  public.incidents,
  public.maintenance_windows,
  public.audit_log
from anon;

revoke all on function private.is_netpulse_member() from public, anon;
revoke all on function private.is_netpulse_operator() from public, anon;
revoke all on function private.is_netpulse_admin() from public, anon;
grant usage on schema private to authenticated;
grant execute on function private.is_netpulse_member() to authenticated;
grant execute on function private.is_netpulse_operator() to authenticated;
grant execute on function private.is_netpulse_admin() to authenticated;

comment on schema private is 'Non-exposed internal authorization helpers for NetPulse RLS policies.';
