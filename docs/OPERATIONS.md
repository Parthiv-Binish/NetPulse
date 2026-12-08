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


## NetPulse Lite PDF feature operations

### ntfy phone alerts
1. Install the ntfy app and subscribe to a private topic.
2. Set `NTFY_TOPIC` on the Render worker and redeploy.
3. Trigger a controlled incident and recovery; verify both notifications.
4. Keep the topic name private. Do not put it in browser variables or public docs.

### Local-agent host health
1. Apply migration 008.
2. Upgrade agent dependencies with `pip install -r requirements.txt`.
3. Start the agent on the host whose CPU, memory, disk and network counters you want to observe.
4. Confirm the Agents page shows host metrics and a recent heartbeat. Metrics describe the agent host, not each monitored target.

### API compatibility
The PDF-style management API is protected by `X-Worker-Token`. Never put `WORKER_TOKEN` in frontend code. Use the authenticated Supabase dashboard for normal operator workflows. FastAPI's `/docs` is available for API exploration.

### Offline dashboard
Recharts is bundled with the Next.js build, so charts do not depend on a runtime CDN. Live inventory/history still requires the configured Supabase backend.
