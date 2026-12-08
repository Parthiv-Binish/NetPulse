alter table public.organization_members add column if not exists id uuid not null default gen_random_uuid();
create unique index if not exists organization_members_id_uidx on public.organization_members(id);
drop policy if exists "members can read own membership" on public.organization_members;
create policy "members read own or admins read workspace membership" on public.organization_members for select to authenticated using(user_id=(select auth.uid()) or private.is_netpulse_admin());
drop policy if exists "first user can bootstrap workspace" on public.organization_members;
create policy "admins or first owner can add members" on public.organization_members for insert to authenticated with check((user_id=(select auth.uid()) and private.is_first_workspace_member()) or private.is_netpulse_admin());
create policy "admins update workspace membership" on public.organization_members for update to authenticated using(private.is_netpulse_admin()) with check(private.is_netpulse_admin());
create policy "admins delete workspace membership" on public.organization_members for delete to authenticated using(private.is_netpulse_admin());
create or replace function private.guard_last_workspace_admin()
returns trigger language plpgsql security definer set search_path=pg_catalog,public
as $$
begin
 if TG_OP='DELETE' and OLD.role='admin' and not exists(select 1 from public.organization_members m where m.role='admin' and m.user_id<>OLD.user_id) then raise exception 'The last workspace administrator cannot be removed.';
 elsif TG_OP='UPDATE' and OLD.role='admin' and NEW.role<>'admin' and not exists(select 1 from public.organization_members m where m.role='admin' and m.user_id<>OLD.user_id) then raise exception 'The last workspace administrator cannot be demoted.';
 end if;
 if TG_OP='DELETE' then return OLD; end if; return NEW;
end $$;
revoke all on function private.guard_last_workspace_admin() from public,anon,authenticated;
drop trigger if exists guard_last_workspace_admin on public.organization_members;
create trigger guard_last_workspace_admin before update of role or delete on public.organization_members for each row execute function private.guard_last_workspace_admin();
