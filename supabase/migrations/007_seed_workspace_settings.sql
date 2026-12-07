-- Provision the single-organization settings record used by the dashboard.
-- Safe to apply repeatedly and does not overwrite existing administrator settings.
insert into public.organization_settings (name, timezone)
select 'NetPulse Workspace', 'Asia/Kolkata'
where not exists (select 1 from public.organization_settings);
