-- Link incidents to policies and give alert routes stable row identifiers.
alter table public.incidents add column if not exists alert_policy_id uuid references public.alert_policies(id) on delete set null;
create index if not exists incidents_alert_policy_id_idx on public.incidents(alert_policy_id);
alter table public.alert_policy_channels add column if not exists id uuid not null default gen_random_uuid();
create unique index if not exists alert_policy_channels_id_uidx on public.alert_policy_channels(id);
create index if not exists incidents_active_policy_idx on public.incidents(alert_policy_id,status) where status in ('open','acknowledged');
