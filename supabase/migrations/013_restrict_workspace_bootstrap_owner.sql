-- Restrict one-time bootstrap to the oldest confirmed Auth account.
create or replace function private.is_first_workspace_member()
returns boolean language sql stable security definer set search_path=pg_catalog,public
as $$
 select not exists(select 1 from public.organization_members)
 and (select auth.uid())=(select u.id from auth.users u where u.email_confirmed_at is not null order by u.created_at asc,u.id asc limit 1)
$$;
revoke all on function private.is_first_workspace_member() from public,anon;
grant execute on function private.is_first_workspace_member() to authenticated;
comment on function private.is_first_workspace_member() is 'Only the oldest confirmed Auth account may bootstrap an empty NetPulse workspace as the first administrator.';
