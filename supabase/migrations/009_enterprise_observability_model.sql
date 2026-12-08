-- NetPulse enterprise observability data model (additive; no demo records).
create table if not exists public.device_groups (
 id uuid primary key default gen_random_uuid(), name text not null check(length(trim(name)) between 1 and 120),
 description text, parent_id uuid references public.device_groups(id) on delete restrict, owner_team text,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(), check(parent_id is null or parent_id <> id)
);
create index if not exists device_groups_parent_idx on public.device_groups(parent_id);
create table if not exists public.device_tags (
 id uuid primary key default gen_random_uuid(), name text not null unique check(length(trim(name)) between 1 and 64),
 color text not null default 'slate' check(color in ('slate','blue','green','amber','red','violet')), description text, created_at timestamptz not null default now()
);
create table if not exists public.device_tag_assignments (
 device_id uuid not null references public.devices(id) on delete cascade, tag_id uuid not null references public.device_tags(id) on delete cascade,
 assigned_by uuid references auth.users(id) on delete set null, created_at timestamptz not null default now(), primary key(device_id,tag_id)
);
create index if not exists device_tag_assignments_tag_idx on public.device_tag_assignments(tag_id);
create table if not exists public.check_profiles (
 id uuid primary key default gen_random_uuid(), name text not null unique check(length(trim(name)) between 1 and 120),
 protocol text not null check(protocol in ('http','tcp','dns','ping')), description text,
 interval_seconds integer not null default 60 check(interval_seconds between 2 and 3600),
 timeout_seconds integer not null default 5 check(timeout_seconds between 1 and 60),
 failure_threshold integer not null default 3 check(failure_threshold between 1 and 20),
 recovery_threshold integer not null default 1 check(recovery_threshold between 1 and 20),
 request_method text check(request_method is null or request_method in ('GET','HEAD','POST')),
 expected_status_min integer check(expected_status_min is null or expected_status_min between 100 and 599),
 expected_status_max integer check(expected_status_max is null or expected_status_max between 100 and 599),
 dns_record_type text check(dns_record_type is null or dns_record_type in ('A','AAAA','CNAME','MX','TXT','NS')),
 enabled boolean not null default true, created_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
alter table public.devices add column if not exists group_id uuid references public.device_groups(id) on delete set null;
alter table public.devices add column if not exists check_profile_id uuid references public.check_profiles(id) on delete set null;
alter table public.devices add column if not exists description text;
alter table public.devices add column if not exists owner_team text;
alter table public.devices add column if not exists environment text not null default 'production' check(environment in ('production','staging','development','test','other'));
alter table public.devices add column if not exists criticality text not null default 'medium' check(criticality in ('low','medium','high','critical'));
alter table public.devices add column if not exists escalation_policy text;
create index if not exists devices_group_id_idx on public.devices(group_id);
create index if not exists devices_check_profile_id_idx on public.devices(check_profile_id);
create table if not exists public.alert_policies (
 id uuid primary key default gen_random_uuid(), name text not null unique check(length(trim(name)) between 1 and 120), description text,
 enabled boolean not null default true, severity text not null default 'critical' check(severity in ('info','warning','critical')),
 failure_threshold integer not null default 3 check(failure_threshold between 1 and 20),
 recovery_threshold integer not null default 1 check(recovery_threshold between 1 and 20),
 evaluation_window_seconds integer not null default 300 check(evaluation_window_seconds between 10 and 86400),
 repeat_interval_seconds integer not null default 1800 check(repeat_interval_seconds between 60 and 604800),
 applies_to_environment text, created_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists public.notification_channels (
 id uuid primary key default gen_random_uuid(), name text not null unique check(length(trim(name)) between 1 and 120),
 provider text not null check(provider in ('ntfy','webhook','email','slack','discord')), enabled boolean not null default false,
 destination text, secret_env_key text, description text, created_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 check(secret_env_key is null or secret_env_key ~ '^[A-Z][A-Z0-9_]{1,79}$')
);
create table if not exists public.alert_policy_channels (
 policy_id uuid not null references public.alert_policies(id) on delete cascade,
 channel_id uuid not null references public.notification_channels(id) on delete cascade,
 created_at timestamptz not null default now(), primary key(policy_id,channel_id)
);
create table if not exists public.metric_catalog (
 id uuid primary key default gen_random_uuid(), metric_key text not null unique check(metric_key ~ '^[a-z][a-z0-9_.]{1,120}$'),
 display_name text not null, description text, unit text not null default 'count',
 metric_type text not null default 'gauge' check(metric_type in ('gauge','counter','histogram')),
 source text not null default 'agent' check(source in ('agent','probe','worker','custom')),
 enabled boolean not null default true, created_at timestamptz not null default now()
);
create table if not exists public.metric_samples (
 id bigint generated always as identity primary key, metric_id uuid not null references public.metric_catalog(id) on delete cascade,
 device_id uuid references public.devices(id) on delete cascade, agent_id uuid references public.monitoring_agents(id) on delete set null,
 sampled_at timestamptz not null default now(), value numeric not null, labels jsonb not null default '{}'::jsonb,
 source text not null default 'agent' check(source in ('agent','probe','worker','custom')), created_at timestamptz not null default now()
);
create index if not exists metric_samples_metric_time_idx on public.metric_samples(metric_id,sampled_at desc);
create index if not exists metric_samples_device_time_idx on public.metric_samples(device_id,sampled_at desc) where device_id is not null;
create table if not exists public.service_dependencies (
 id uuid primary key default gen_random_uuid(), service_device_id uuid not null references public.devices(id) on delete cascade,
 dependency_device_id uuid not null references public.devices(id) on delete cascade,
 dependency_type text not null default 'requires' check(dependency_type in ('requires','degrades_with','connects_to')),
 description text, created_at timestamptz not null default now(),
 check(service_device_id <> dependency_device_id), unique(service_device_id,dependency_device_id,dependency_type)
);
create index if not exists service_dependencies_dependency_idx on public.service_dependencies(dependency_device_id);
create table if not exists public.saved_dashboards (
 id uuid primary key default gen_random_uuid(), name text not null check(length(trim(name)) between 1 and 120), description text,
 is_default boolean not null default false, visibility text not null default 'workspace' check(visibility in ('workspace','private')),
 created_by uuid references auth.users(id) on delete set null, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists public.dashboard_panels (
 id uuid primary key default gen_random_uuid(), dashboard_id uuid not null references public.saved_dashboards(id) on delete cascade,
 title text not null, panel_type text not null check(panel_type in ('stat','timeseries','table','status','incidents','topology')),
 query_config jsonb not null default '{}'::jsonb, layout_config jsonb not null default '{}'::jsonb,
 position integer not null default 0, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists dashboard_panels_order_idx on public.dashboard_panels(dashboard_id,position);
alter table public.incidents add column if not exists description text;
alter table public.incidents add column if not exists fingerprint text;
alter table public.incidents add column if not exists assigned_to uuid references auth.users(id) on delete set null;
alter table public.incidents add column if not exists resolution_note text;
alter table public.incidents add column if not exists source text not null default 'probe' check(source in ('probe','agent','manual','alert'));
create unique index if not exists incidents_active_device_fingerprint_idx on public.incidents(device_id,coalesce(fingerprint,'default')) where status in ('open','acknowledged');
alter table public.maintenance_windows add column if not exists description text;
alter table public.maintenance_windows add column if not exists recurrence_rule text;
alter table public.maintenance_windows add column if not exists suppress_notifications boolean not null default true;
create index if not exists alert_policies_enabled_idx on public.alert_policies(enabled);
create index if not exists notification_channels_enabled_idx on public.notification_channels(enabled);
create index if not exists metric_catalog_enabled_idx on public.metric_catalog(enabled);
create index if not exists saved_dashboards_created_by_idx on public.saved_dashboards(created_by);
drop trigger if exists device_groups_set_updated_at on public.device_groups;
create trigger device_groups_set_updated_at before update on public.device_groups for each row execute function public.set_updated_at();
drop trigger if exists check_profiles_set_updated_at on public.check_profiles;
create trigger check_profiles_set_updated_at before update on public.check_profiles for each row execute function public.set_updated_at();
drop trigger if exists alert_policies_set_updated_at on public.alert_policies;
create trigger alert_policies_set_updated_at before update on public.alert_policies for each row execute function public.set_updated_at();
drop trigger if exists notification_channels_set_updated_at on public.notification_channels;
create trigger notification_channels_set_updated_at before update on public.notification_channels for each row execute function public.set_updated_at();
drop trigger if exists saved_dashboards_set_updated_at on public.saved_dashboards;
create trigger saved_dashboards_set_updated_at before update on public.saved_dashboards for each row execute function public.set_updated_at();
drop trigger if exists dashboard_panels_set_updated_at on public.dashboard_panels;
create trigger dashboard_panels_set_updated_at before update on public.dashboard_panels for each row execute function public.set_updated_at();
do $$ declare t text; begin
 foreach t in array array['device_groups','device_tags','device_tag_assignments','check_profiles','alert_policies','notification_channels','alert_policy_channels','metric_catalog','metric_samples','service_dependencies','saved_dashboards','dashboard_panels'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all privileges on table public.%I from anon',t);
 execute format('grant select,insert,update,delete on table public.%I to authenticated',t);
 end loop;
end $$;
create policy "members read device groups" on public.device_groups for select to authenticated using(private.is_netpulse_member());
create policy "operators manage device groups" on public.device_groups for all to authenticated using(private.is_netpulse_operator()) with check(private.is_netpulse_operator());
create policy "members read device tags" on public.device_tags for select to authenticated using(private.is_netpulse_member());
create policy "operators manage device tags" on public.device_tags for all to authenticated using(private.is_netpulse_operator()) with check(private.is_netpulse_operator());
create policy "members read device tag assignments" on public.device_tag_assignments for select to authenticated using(private.is_netpulse_member());
create policy "operators manage device tag assignments" on public.device_tag_assignments for all to authenticated using(private.is_netpulse_operator()) with check(private.is_netpulse_operator());
create policy "members read check profiles" on public.check_profiles for select to authenticated using(private.is_netpulse_member());
create policy "admins manage check profiles" on public.check_profiles for all to authenticated using(private.is_netpulse_admin()) with check(private.is_netpulse_admin());
create policy "members read alert policies" on public.alert_policies for select to authenticated using(private.is_netpulse_member());
create policy "admins manage alert policies" on public.alert_policies for all to authenticated using(private.is_netpulse_admin()) with check(private.is_netpulse_admin());
create policy "members read notification channels" on public.notification_channels for select to authenticated using(private.is_netpulse_member());
create policy "admins manage notification channels" on public.notification_channels for all to authenticated using(private.is_netpulse_admin()) with check(private.is_netpulse_admin());
create policy "members read alert policy channels" on public.alert_policy_channels for select to authenticated using(private.is_netpulse_member());
create policy "admins manage alert policy channels" on public.alert_policy_channels for all to authenticated using(private.is_netpulse_admin()) with check(private.is_netpulse_admin());
create policy "members read metric catalog" on public.metric_catalog for select to authenticated using(private.is_netpulse_member());
create policy "admins manage metric catalog" on public.metric_catalog for all to authenticated using(private.is_netpulse_admin()) with check(private.is_netpulse_admin());
create policy "members read metric samples" on public.metric_samples for select to authenticated using(private.is_netpulse_member());
create policy "operators manage metric samples" on public.metric_samples for all to authenticated using(private.is_netpulse_operator()) with check(private.is_netpulse_operator());
create policy "members read service dependencies" on public.service_dependencies for select to authenticated using(private.is_netpulse_member());
create policy "operators manage service dependencies" on public.service_dependencies for all to authenticated using(private.is_netpulse_operator()) with check(private.is_netpulse_operator());
create policy "members read saved dashboards" on public.saved_dashboards for select to authenticated using(private.is_netpulse_member() and (visibility='workspace' or created_by=(select auth.uid())));
create policy "members create dashboards" on public.saved_dashboards for insert to authenticated with check(private.is_netpulse_member() and created_by=(select auth.uid()));
create policy "owners update dashboards" on public.saved_dashboards for update to authenticated using(created_by=(select auth.uid()) or private.is_netpulse_admin()) with check(created_by=(select auth.uid()) or private.is_netpulse_admin());
create policy "owners delete dashboards" on public.saved_dashboards for delete to authenticated using(created_by=(select auth.uid()) or private.is_netpulse_admin());
create policy "members read dashboard panels" on public.dashboard_panels for select to authenticated using(private.is_netpulse_member());
create policy "dashboard owners manage panels" on public.dashboard_panels for all to authenticated using(exists(select 1 from public.saved_dashboards d where d.id=dashboard_id and (d.created_by=(select auth.uid()) or private.is_netpulse_admin()))) with check(exists(select 1 from public.saved_dashboards d where d.id=dashboard_id and (d.created_by=(select auth.uid()) or private.is_netpulse_admin())));
comment on table public.check_profiles is 'Reusable probe configuration master data; no preloaded demo profiles.';
comment on table public.alert_policies is 'Workspace alert evaluation and escalation policy master data.';
comment on table public.notification_channels is 'Notification metadata only. Credentials must remain in Render environment variables.';
comment on table public.metric_samples is 'Timestamped numeric telemetry samples for metrics exploration.';
comment on table public.service_dependencies is 'Service relationship graph edges used for dependency impact views.';
comment on table public.saved_dashboards is 'User-created dashboards with persisted panels.';
