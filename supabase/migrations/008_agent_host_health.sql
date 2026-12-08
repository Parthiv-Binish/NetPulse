-- NetPulse agent host-health telemetry and PDF-compatible interval minimum.
alter table public.devices drop constraint if exists devices_interval_seconds_check;
alter table public.devices add constraint devices_interval_seconds_check check (interval_seconds between 2 and 3600);

alter table public.monitoring_agents
  add column if not exists hostname text,
  add column if not exists platform text,
  add column if not exists cpu_percent numeric(5,2),
  add column if not exists memory_percent numeric(5,2),
  add column if not exists disk_percent numeric(5,2),
  add column if not exists network_sent_bytes bigint,
  add column if not exists network_recv_bytes bigint,
  add column if not exists health_updated_at timestamptz;

alter table public.monitoring_agents drop constraint if exists monitoring_agents_cpu_percent_check;
alter table public.monitoring_agents drop constraint if exists monitoring_agents_memory_percent_check;
alter table public.monitoring_agents drop constraint if exists monitoring_agents_disk_percent_check;
alter table public.monitoring_agents
  add constraint monitoring_agents_cpu_percent_check check (cpu_percent is null or cpu_percent between 0 and 100),
  add constraint monitoring_agents_memory_percent_check check (memory_percent is null or memory_percent between 0 and 100),
  add constraint monitoring_agents_disk_percent_check check (disk_percent is null or disk_percent between 0 and 100);
