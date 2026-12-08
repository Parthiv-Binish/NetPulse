# NetPulse — Project Report

> This report describes the implemented NetPulse architecture. Replace every item marked **[record during your test]** with your own observed result and screenshots. Do not report a test as passed until you have run it on the target network.

## Abstract

NetPulse is a network availability monitoring system for authorized public endpoints and private LAN devices. It provides a web dashboard, a PostgreSQL-backed inventory and history store, a scheduled monitoring worker, and an optional local agent for private networks. The system supports HTTP/HTTPS response checks, TCP connection checks, DNS resolution checks, and ICMP echo checks. It records measured latency and check outcomes, opens an incident after three consecutive failures, and resolves an active incident when a later check succeeds.

## 1. Introduction

Network services are dependencies for applications, staff workflows, and connected infrastructure. Manual checks are reactive and do not provide a consistent history. NetPulse automates periodic reachability checks and centralizes device status, history, and incident handling.

## 2. Existing System

A basic manual process relies on a person opening a website, attempting a connection, resolving a hostname, or running a ping command after a fault is reported. This approach does not continuously record results and can delay fault detection.

## 3. Proposed System

NetPulse provides:
- Inventory for public and private targets.
- Four check types: HTTP/HTTPS, TCP, DNS, and ICMP.
- Configurable check intervals.
- Timestamped results with latency, packet loss where applicable, and error details.
- Incident creation after three consecutive failures and automatic recovery on success.
- Incident acknowledgement and audit logging.
- Device history, dashboard charts, CSV device export, and optional HTTPS webhook alerts.
- Flexible nested locations and private-LAN agents.

## 4. Architecture

### Web application
Next.js App Router and TypeScript provide the authenticated dashboard. Supabase Auth manages sessions; Postgres stores inventory, results, incidents, locations, maintenance windows, and audit records. Row Level Security restricts access to trusted organization members.

### Public monitoring
A Python FastAPI worker deployed on Render checks public targets. It validates public destinations before network probes to reduce server-side request forgery and private-network access risks.

### Private monitoring
A Python agent runs inside a network that can reach private targets. It polls the worker over outbound HTTPS, checks only devices assigned to its agent identity, and submits results using a hashed-token authentication scheme. The server verifies device-to-agent assignment before accepting results.

### Data flow
1. An authorized operator registers a device and selects its check type and interval.
2. The public worker or assigned private agent performs the probe.
3. The result is written to `ping_results`; current device state is updated.
4. Three consecutive failed results open one active incident.
5. A successful result resolves an active or acknowledged incident.
6. The dashboard reads persisted inventory, history, and incidents from Supabase.

## 5. Database Design

| Table | Purpose |
|---|---|
| `organization_members` | Trusted user membership and role |
| `organization_settings` | Organization-level settings |
| `locations` | Flexible nested location hierarchy |
| `monitoring_agents` | Agent identity, token hash, and last-seen state |
| `devices` | Monitored targets, network type, protocol, interval, and current state |
| `ping_results` | Timestamped probe outcomes |
| `ping_jobs` | Manual check queue |
| `incidents` | Open, acknowledged, and resolved incidents |
| `maintenance_windows` | Planned maintenance periods |
| `audit_log` | Operator and incident lifecycle audit trail |

## 6. Implementation

- `app/`: responsive Next.js dashboard and Supabase authentication.
- `worker.py`: public probes, scheduling, agent API, incident transitions, and webhook delivery.
- `agent.py`: private-network probe agent.
- `supabase/migrations/`: schema, access policies, operational indexes, audit trigger, and protocol column.
- `tests/`: automated Python validation and protocol tests.

## 7. Testing

Run the automated checks:

```bash
python -m unittest discover -s tests -v
npm run typecheck
npm run build
```

Record the actual manual test results here:

| Test | Procedure | Expected result | Actual result |
|---|---|---|---|
| HTTP success | Add an authorized reachable HTTP(S) URL | Success with measured latency | [record during your test] |
| HTTP failure | Use an authorized endpoint returning HTTP 4xx/5xx | Failed result with HTTP status | [record during your test] |
| TCP success | Check an authorized open host:port | Successful connection | [record during your test] |
| TCP failure | Check an authorized closed port | Failed connection | [record during your test] |
| DNS success | Resolve a valid hostname | Successful lookup | [record during your test] |
| DNS failure | Resolve a deliberately invalid test name | Failed lookup with error | [record during your test] |
| ICMP success | Ping an authorized reachable host | Echo response and latency | [record during your test] |
| Incident threshold | Cause three consecutive failures | One incident opens on the third failure | [record during your test] |
| Recovery | Restore the target | Incident resolves on next successful check | [record during your test] |
| Agent authorization | Submit a result for a device not assigned to that agent | HTTP 403 | [record during your test] |
| Acknowledge | Acknowledge an open incident as an operator | Status changes to acknowledged | [record during your test] |

Attach genuine screenshots and timestamps from your own run. A passing CI build does not replace these network-level tests.

## 8. Results and Limitations

NetPulse separates public checks from private checks so that a cloud worker does not attempt to reach private RFC1918 targets. HTTP, TCP, DNS, and ICMP checks measure different things and must not be treated as interchangeable. A successful ICMP check does not prove an application is healthy; an ICMP failure may be caused by filtering. Probe latency includes the relevant connection or lookup setup and is not necessarily pure network round-trip time.

The public worker's scheduler runs inside its deployed service. A sleeping or restarted free-tier service can delay checks. For dependable production monitoring, use an always-on worker and consider distributed job leasing/high availability. Private monitoring requires an agent running inside each relevant network. Webhook alerts require a separately configured and verified HTTPS endpoint. NetPulse does not implement SNMP polling, packet capture, multi-tenant isolation, or a high-availability scheduler.

Only monitor systems you own or have explicit permission to test. NetPulse is an educational/operational monitoring tool, not a safety system for medical or industrial equipment.

## 9. Future Scope

Potential extensions include SNMP polling, multi-location probe vantage points, notification routing, stronger scheduler leasing, service-specific HTTP assertions, and richer availability reporting based on scheduled intervals rather than a simple current-state snapshot.


## 9. PDF stretch goals and acceptance evidence

Implemented extensions:
- Daily/24-hour availability CSV export backed by timestamped check results.
- Optional ntfy phone alerts and optional HTTPS JSON webhook alerts on incident-open and recovery transitions.
- Optional psutil host telemetry (CPU, RAM, disk, network bytes) from each private-network agent host.
- Endpoint editing in the dashboard.
- Offline chart assets through locally bundled Recharts rather than a remote Chart.js CDN.
- PDF-compatible, worker-token-protected FastAPI routes for endpoint CRUD, history, incidents, acknowledgement and CSV reporting.

These implementation changes are not proof of live acceptance. Record actual ntfy delivery, agent host metrics, API responses and the T1–T9 controlled-network matrix after applying migration 008 and configuring optional secrets.
