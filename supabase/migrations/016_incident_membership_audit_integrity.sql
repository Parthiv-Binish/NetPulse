create unique index if not exists saved_dashboards_single_default_idx on public.saved_dashboards(is_default) where is_default=true;
create or replace function private.write_audit_log()
returns trigger language plpgsql security definer set search_path=pg_catalog,public,private
as $$
declare before_row jsonb; after_row jsonb; row_id text;
begin
 if TG_OP='INSERT' then after_row:=to_jsonb(NEW); row_id:=coalesce(after_row->>'id',after_row->>'user_id',after_row->>'device_id');
 elsif TG_OP='UPDATE' then before_row:=to_jsonb(OLD); after_row:=to_jsonb(NEW); row_id:=coalesce(after_row->>'id',after_row->>'user_id',after_row->>'device_id');
 else before_row:=to_jsonb(OLD); row_id:=coalesce(before_row->>'id',before_row->>'user_id',before_row->>'device_id'); end if;
 insert into public.audit_log(actor_id,action,entity_type,entity_id,details) values(auth.uid(),lower(TG_OP),TG_TABLE_NAME,row_id,jsonb_build_object('before',before_row,'after',after_row,'source','database_trigger'));
 if TG_OP='DELETE' then return OLD; end if; return NEW;
end $$;
revoke all on function private.write_audit_log() from public,anon,authenticated;
drop trigger if exists netpulse_audit_incidents on public.incidents;
create trigger netpulse_audit_incidents after insert or update or delete on public.incidents for each row execute function private.write_audit_log();
drop trigger if exists netpulse_audit_organization_members on public.organization_members;
create trigger netpulse_audit_organization_members after insert or update or delete on public.organization_members for each row execute function private.write_audit_log();
