-- Secure first-member workspace bootstrap and configuration audit trail.
create or replace function private.is_first_workspace_member()
returns boolean language sql stable security definer set search_path=pg_catalog,public
as $$ select not exists(select 1 from public.organization_members) $$;
revoke all on function private.is_first_workspace_member() from public,anon;
grant execute on function private.is_first_workspace_member() to authenticated;
drop policy if exists "first user can bootstrap workspace" on public.organization_members;
create policy "first user can bootstrap workspace" on public.organization_members for insert to authenticated
with check(user_id=(select auth.uid()) and private.is_first_workspace_member());
create or replace function private.write_audit_log()
returns trigger language plpgsql security definer set search_path=pg_catalog,public,private
as $$
declare before_row jsonb; after_row jsonb; row_id text;
begin
 if TG_OP='INSERT' then after_row:=to_jsonb(NEW); row_id:=after_row->>'id';
 elsif TG_OP='UPDATE' then before_row:=to_jsonb(OLD); after_row:=to_jsonb(NEW); row_id:=after_row->>'id';
 else before_row:=to_jsonb(OLD); row_id:=before_row->>'id'; end if;
 insert into public.audit_log(actor_id,action,entity_type,entity_id,details)
 values(auth.uid(),lower(TG_OP),TG_TABLE_NAME,row_id,jsonb_build_object('before',before_row,'after',after_row,'source','database_trigger'));
 if TG_OP='DELETE' then return OLD; end if; return NEW;
end $$;
revoke all on function private.write_audit_log() from public,anon,authenticated;
do $$ declare t text; begin
 foreach t in array array['devices','locations','device_groups','device_tags','check_profiles','alert_policies','notification_channels','service_dependencies','saved_dashboards','dashboard_panels','maintenance_windows'] loop
 execute format('drop trigger if exists netpulse_audit_%I on public.%I',t,t);
 execute format('create trigger netpulse_audit_%I after insert or update or delete on public.%I for each row execute function private.write_audit_log()',t,t);
 end loop;
end $$;
