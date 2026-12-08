# NetPulse Lite

NetPulse Lite is a practical network availability monitor. Its core workflow follows the project guide: register a target, run scheduled HTTP/TCP/DNS/ICMP checks, store timestamped results, open an incident after three consecutive failures, and resolve it when the target recovers.

## Existing technology stack

The implementation keeps the current stack; this is a scope and code cleanup, not a platform migration.

- **Dashboard:** Next.js App Router, React, TypeScript and Recharts, deployed on Vercel.
- **Authentication and database:** Supabase Auth and PostgreSQL with Row Level Security.
- **Public monitoring worker:** Python, FastAPI, HTTPX and icmplib, deployed on Render.
- **Private-network monitoring:** optional Python agent running inside the network being monitored.
- **Tests:** Python unittest for probe validation and worker behavior.

## Core product workflow

1. Add a device using an authorized hostname, IP address, URL, or host/port.
2. Choose HTTP/HTTPS, TCP, DNS, or ICMP.
3. The worker checks public targets; a local agent checks private targets that a cloud service cannot reach.
4. Every result is stored with its timestamp, latency, packet loss, and error (if any).
5. Three consecutive failures open one active incident for the device.
6. A successful check resolves an open or acknowledged incident.
7. Operators can acknowledge incidents, inspect response-time history, and export device, incident, and 24-hour check reports.

The dashboard also retains optional workspace organization features already supported by the current database: nested locations, agent enrollment, maintenance windows, and workspace-level probe defaults. These are supporting capabilities, not prerequisites for the basic monitoring demonstration.

## Repository layout

- `app/`: dashboard, authentication screens, styling and responsive UI.
- `lib/`: Supabase browser client and shared application types.
- `supabase/migrations/`: ordered schema, RLS, operational hardening, policy/index optimization, and workspace setup migrations.
- `worker.py`: public-target checks, scheduler, incident lifecycle, agent API, and health endpoint.
- `agent.py`: optional private-network checker.
- `tests/`: probe validation and worker tests.
- `docs/`: security, operations, project report, demo/viva, and readiness notes.

## Local development

Requirements: Node.js 20+ and Python 3.11+.

```bash
# Dashboard
cp .env.example .env.local
npm install
npm run dev

# Worker (separate terminal)
python -m venv .venv
source .venv/bin/activate       # Windows: .venv\\Scripts\\activate
pip install -r requirements.txt
python worker.py
```

Open the dashboard at `http://localhost:3000`. The worker health endpoint is `http://localhost:10000/health` when run locally.

Apply the Supabase migrations in numeric order (`001` through `007`) to a dedicated project. Provision a trusted administrator in `organization_members` before using protected dashboard actions. Do not weaken RLS to work around an account or membership mismatch.

## Environment variables

### Vercel dashboard

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`

### Render worker

- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY` — server-side secret only.
- `WORKER_TOKEN` — required for protected worker preview endpoints.
- `ALERT_WEBHOOK_URL` — optional HTTPS JSON incident/recovery webhook.
- `CHECK_INTERVAL_SECONDS` — worker scheduling interval (default 60).
- `PING_ATTEMPTS` — ICMP attempts (default 3).
- `PING_TIMEOUT_SECONDS` — ICMP timeout (default 2).
- `PORT` — supplied by Render.

### Optional private-network agent

- `NETPULSE_API_URL`
- `NETPULSE_AGENT_ID`
- `NETPULSE_AGENT_TOKEN`
- `NETPULSE_LOCATION_ID` — optional default location.
- `NETPULSE_POLL_SECONDS` — default 30.

## Security and honest scope

- Only monitor systems you own or have permission to test.
- Public-target validation rejects non-global addresses and hostnames resolving to non-public addresses.
- Private targets must be checked from an agent inside the relevant network; a cloud worker cannot route to a laptop's private LAN.
- Never expose the Supabase service-role key or an agent token in browser code.
- ICMP failure alone does not prove an application is unavailable; firewalls and rate limits can block echo replies.
- HTTP checks validate an HTTP response, TCP checks validate connection establishment, DNS checks validate resolution, and ICMP checks validate echo reachability. Measured latency includes connection/setup time and is not necessarily raw network RTT.
- This is a software monitoring project. It does not simulate or control physical routers/switches, implement SNMP polling, or certify medical-device/network safety.
- Free hosting plans can sleep or impose resource limits. A sleeping worker is not a reliable continuous-monitoring service; verify the actual hosting plan before making uptime claims.

## Tests

```bash
python -m unittest discover -s tests -v
npm run typecheck
npm run build
```

## Deployment

1. Apply Supabase migrations `001`–`007` and provision the trusted workspace administrator.
2. Deploy the dashboard to Vercel with the two public Supabase environment variables.
3. Deploy `worker.py` to Render with the server-side Supabase credentials and worker configuration.
4. For private LAN targets, install `agent.py` inside the relevant network and configure its agent credentials.
5. Verify a reachable target, an intentionally unavailable target, the three-failure incident threshold, acknowledgement, recovery, and CSV export before presenting the project.

## Project documentation

- [Security model](docs/SECURITY.md)
- [Operations runbook](docs/OPERATIONS.md)
- [Production readiness and open checks](docs/PRODUCTION_READINESS.md)
- [Project report](docs/PROJECT_REPORT.md)
- [Demo and viva guide](docs/DEMO_AND_VIVA.md)

A successful build or deployment is not the same as a completed end-to-end acceptance test. The readiness document records what has and has not been verified.


## Full PDF feature checklist

The implementation follows the NetPulse Lite guide while retaining this repository's existing Next.js + Supabase + Render stack.

| PDF requirement | Implementation |
|---|---|
| Add, list and delete HTTP, TCP, DNS and ping targets | Dashboard inventory and worker API |
| Scheduled checks and measured response time | Render worker for public targets; local agent for private targets |
| Three consecutive failures create one incident | Shared worker incident transition logic |
| Successful check auto-resolves open/acknowledged incident | Worker and agent result handling |
| Incident duration and acknowledgement | Incident lifecycle and acknowledgement UI/API |
| 24-hour uptime per target | Protected `/api/endpoints` computes success ratio from stored checks |
| Per-target response-time history | Device history chart and API |
| Daily availability CSV | Dashboard export and protected `/api/report.csv` |
| Phone notifications | Optional ntfy topic and HTTPS webhook |
| Host CPU, RAM, disk and network counters | Local agent telemetry via psutil |
| Edit endpoint | Device edit workflow in dashboard |
| Offline chart | Recharts is bundled with Next.js; no chart CDN is required at runtime |

### New environment variables
- `NTFY_TOPIC`: private/unpredictable ntfy topic name. Leave blank to disable.
- `NTFY_SERVER_URL`: defaults to `https://ntfy.sh`; HTTPS only.
- `ALERT_WEBHOOK_URL`: optional additional HTTPS JSON webhook.

Treat the ntfy topic as a secret. Configure the same topic in the ntfy mobile app.

### Database migration
Apply `supabase/migrations/008_agent_host_health.sql` after migration 007 before deploying the updated local agent. It adds optional host telemetry columns and lowers the device interval minimum to two seconds. It does not delete or rewrite monitoring data.

### PDF API compatibility routes
The Render worker exposes token-protected endpoints: `GET/POST /api/endpoints`, `DELETE /api/endpoints/{id}`, `GET /api/endpoints/{id}/history`, `GET /api/incidents`, `POST /api/incidents/{id}/ack`, and `GET /api/report.csv`. Supply `X-Worker-Token: <WORKER_TOKEN>`. These are server/admin integration routes, not browser-public routes. Interactive API docs are at `/docs`.

See [docs/REFERENCES.md](docs/REFERENCES.md) for all reference repositories and tools linked in the PDF.


## Enterprise observability model

The enterprise extension adds database-backed master data and operational workflows without replacing the existing stack. See [Enterprise data model](docs/ENTERPRISE_DATA_MODEL.md) for the full schema, RLS model, workflow and reference-project mapping.

- **Inventory:** device groups, tags, check profiles, environments, criticality, ownership and service dependencies.
- **Alerting:** configurable alert policies, incident debounce/recovery thresholds and notification channel metadata.
- **Metrics:** metric catalog and time-series samples; agent CPU, RAM, disk and network telemetry is persisted when matching definitions exist. Prometheus can scrape the authenticated worker `/metrics` endpoint using `WORKER_TOKEN` as a Bearer token.
- **Dashboards:** persisted dashboard and panel definitions with JSON query/layout configuration, rendered from live Supabase inventory, incident, dependency, check-history and metric data at `/dashboards`.
- **Governance:** oldest-confirmed-account first-admin bootstrap, admin-managed membership roles, last-admin protection, RLS on all new tables, and database-triggered audit history.
- **Master data:** use the authenticated **Master data** workspace. It has real database entry/edit/delete forms and empty states; migrations do not seed demo records.

Notification credentials are never stored in Postgres. Put the secret value in Render and store only its environment-variable name in notification_channels.secret_env_key. The current worker supports ntfy, generic HTTPS webhooks, Slack incoming webhooks and Discord webhooks; email delivery is not yet implemented.

Apply migrations 009 through 018 after the existing migrations. Only the oldest confirmed Auth account can bootstrap itself as workspace admin while organization_members is empty; subsequent membership changes require an existing admin.
