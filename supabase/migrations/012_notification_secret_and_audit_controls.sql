-- Keep notification credentials in Render environment variables.
alter table public.notification_channels add constraint notification_channels_enabled_secret_key_check check(not enabled or secret_env_key is not null);
drop trigger if exists netpulse_audit_alert_policy_channels on public.alert_policy_channels;
create trigger netpulse_audit_alert_policy_channels after insert or update or delete on public.alert_policy_channels for each row execute function private.write_audit_log();
drop trigger if exists netpulse_audit_metric_catalog on public.metric_catalog;
create trigger netpulse_audit_metric_catalog after insert or update or delete on public.metric_catalog for each row execute function private.write_audit_log();
drop trigger if exists netpulse_audit_device_tag_assignments on public.device_tag_assignments;
create trigger netpulse_audit_device_tag_assignments after insert or update or delete on public.device_tag_assignments for each row execute function private.write_audit_log();
