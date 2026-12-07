# NetPulse production operations runbook

## Components

- **Web:** Next.js App Router on Vercel.
- **Data/auth:** Supabase Postgres and Auth.
- **Public checks + API:** FastAPI worker on Render.
- **Private checks:** Python LAN agent installed inside the monitored network.
- **Source of truth:** GitHub `main` branch and committed SQL migrations.

## Deploy sequence

1. Review the pull request and CI checks.
2. Apply the numbered Supabase migration to the intended project.
3. Verify the database schema and RLS advisor output.
4. Deploy the Render worker and confirm startup logs and `/health`.
5. Deploy the Vercel web app and confirm the production alias resolves.
6. Perform a smoke test using an authorized test endpoint.
7. Confirm a result row, dashboard state, and incident lifecycle.

## Environment variables

### Vercel
- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY` (publishable key only)

### Render worker
- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY` (secret; server-side only)
- `WORKER_TOKEN` (long random secret)
- Optional: `ALERT_WEBHOOK_URL`, `CHECK_INTERVAL_SECONDS`, `PING_ATTEMPTS`, `PING_TIMEOUT_SECONDS`

Never commit real values. Keep production and development projects/credentials separate.

## Health and incident response

- Worker health: `GET /health`. The response indicates process state and scheduler status; it is not a full dependency readiness probe.
- If checks stop: inspect Render application logs, worker scheduler state, Supabase availability, and worker credentials.
- If agents go offline: verify LAN connectivity, agent process, assigned agent ID, token rotation, and device assignment.
- If incident state is wrong: inspect recent `ping_results`, the device's `current_status`, and open/acknowledged incidents.
- If alerts fail: inspect worker logs and validate the configured HTTPS webhook endpoint.
- If a credential leaks: rotate it immediately, redeploy the worker/agent, revoke affected sessions, and review audit logs.

## Backup and recovery

Enable Supabase point-in-time recovery/backups according to the selected plan. Export schema/migrations to source control. Rehearse restoring to a separate project before relying on backups. Never test destructive recovery on production.

## Release checklist

- [ ] CI green (Python tests, TypeScript, Next build, dependency audits)
- [ ] Migration reviewed and applied
- [ ] Supabase Security Advisor clear of errors
- [ ] Auth and role matrix tested
- [ ] Render worker health and logs checked
- [ ] Vercel production deployment READY
- [ ] Public and private probe smoke tests passed
- [ ] Incident open/acknowledge/recovery tested
- [ ] Webhook delivery tested
- [ ] Backup/restore rehearsal completed
- [ ] Rollback commit/deployment identified
