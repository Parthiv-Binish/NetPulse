# NetPulse security model and verification

## Scope

NetPulse is a single-organization monitoring application. Supabase Auth identifies users; the `organization_members` allowlist authorizes access. The browser uses only the Supabase publishable key. The Render worker uses a server-side service-role credential and a separate worker token. LAN agents use individual bearer tokens stored as SHA-256 hashes.

## Authorization matrix

| Role | Read monitoring data | Manage devices/locations/maintenance | Acknowledge incidents | Change organization settings |
|---|---:|---:|---:|---:|
| Admin | Yes | Yes | Yes | Yes |
| Operator | Yes | Yes | Yes | No |
| Viewer | Yes | No | No | No |
| Authenticated non-member | No | No | No | No |
| Anonymous | No | No | No | No |

RLS policies are the enforcement boundary. Do not rely on UI hiding or client-side checks.

## Database controls

- RLS is enabled on all ten exposed application tables.
- Anonymous table privileges are revoked.
- Membership helper functions live in the non-exposed `private` schema.
- Helper functions use a fixed `pg_catalog` search path and fully qualified table references.
- Default PUBLIC/anon EXECUTE is revoked; authenticated execution is granted for policy evaluation.
- The worker uses service-role access only on the server. Never put that key in a `NEXT_PUBLIC_*` variable, source file, browser bundle, or issue.
- Public sign-up should remain disabled. Provision users through Supabase Auth, then add the trusted user UUID to `organization_members`.

## Network and agent controls

- Public targets are checked for globally routable DNS/IP addresses before probing.
- Private targets are assigned to an authenticated LAN agent.
- Agent results are accepted only for enabled private devices assigned to that exact agent.
- Worker endpoints that initiate privileged work require the worker token.
- Agent bearer tokens are stored as hashes in the database.
- Keep Render worker, Supabase, and agent credentials separate; rotate any credential suspected to be exposed.

## Required Supabase Auth dashboard settings

The database advisor currently reports **Leaked Password Protection disabled**. Enable it in Supabase Dashboard → Authentication → Settings / Password Security (label may vary), then rerun the Security Advisor. Also verify email confirmation, disable public sign-ups, configure an appropriate minimum password length, and set MFA policy appropriate to the deployment.

## Verification performed

Run the Supabase Security Advisor and verify:
- no `rls_disabled_in_public` findings;
- no `policy_exists_rls_disabled` findings;
- no anonymous access to application tables;
- no anonymous execution of private authorization helpers.

SQL verification:

```sql
select relname, relrowsecurity
from pg_class
where relnamespace = 'public'::regnamespace and relkind = 'r'
order by relname;

select has_table_privilege('anon', 'public.devices', 'SELECT') as anon_can_read_devices;

select p.proname,
       has_function_privilege('anon', p.oid, 'EXECUTE') as anon_can_execute
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'private' and p.proname like 'is_netpulse_%';
```

Expected: RLS true for every application table; anonymous SELECT and helper EXECUTE false.

## Known residual risks / acceptance gates

A clean database advisor is not a penetration test. Before production customer data:
1. Enable leaked-password protection and confirm the advisor warning is gone.
2. Verify sign-up is disabled and test admin/operator/viewer/non-member accounts against every CRUD operation.
3. Run a controlled LAN-agent enrollment and cross-agent authorization test.
4. Test all probe protocols against authorized targets, including DNS rebinding/redirect cases.
5. Configure and test a trusted HTTPS alert webhook.
6. Configure backups/PITR and perform a restore rehearsal.
7. Add alerting for worker downtime, queue age, database saturation, and failed webhook delivery.
8. Confirm the hosting plan supports the required monitoring cadence and uptime. Free/sleeping worker plans are not a production SLA.
9. Review and pin dependency versions, commit the package lockfile, and run dependency/security scans on every release.
10. Review retention, privacy notice, incident response, and access revocation procedures.

Do not advertise the system as independently penetration-tested or certified unless that assessment has actually been completed.
