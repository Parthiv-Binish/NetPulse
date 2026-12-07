-- Add explicit probe type while preserving existing ICMP devices.
alter table public.devices
  add column if not exists check_type text not null default 'ping'
  check (check_type in ('ping','http','tcp','dns'));

comment on column public.devices.check_type is
  'Probe protocol: ping, http, tcp, or dns. Public targets run on the worker; private targets run on their assigned LAN agent.';
