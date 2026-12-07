# NetPulse — Demo Runbook and Viva Preparation

## Two-minute demonstration

1. Open the NetPulse dashboard and sign in with a trusted organization member account.
2. Show the device inventory and explain public-worker versus private-agent monitoring.
3. Add an authorized test endpoint. Select HTTP, TCP, DNS, or ICMP and set an interval.
4. Show the first recorded result and its measured latency.
5. Make a controlled test target unavailable. Wait for three consecutive failed checks and show the incident.
6. Acknowledge the incident.
7. Restore the target and show automatic incident resolution.
8. Open device history and export the device inventory CSV.
9. Open the worker health endpoint and explain that process health does not by itself prove target-monitoring health.

Only demonstrate targets you own or have permission to test. For a private device, perform the demonstration from the enrolled LAN agent.

## Viva questions and answers

**Why require three failures before opening an incident?**  
A single missed probe can be transient. Three consecutive failures reduce alert flapping, at the cost of a short detection delay. The incident is opened only after the third consecutive failure.

**Why use both a cloud worker and a local agent?**  
A cloud service cannot route to a laptop or private RFC1918 network by default. Public checks can run in the worker; private checks must originate inside the relevant network. The agent sends results outbound over HTTPS.

**What does each probe type prove?**  
HTTP checks that an HTTP(S) request receives a response below status 400. TCP checks that a connection to a selected port can be established. DNS checks that a hostname resolves. ICMP checks that an echo reply is received. None of these alone proves every layer of an application is healthy.

**What does latency mean?**  
It is elapsed time for the implemented check, including connection or resolution setup as applicable. It is not necessarily raw network round-trip time.

**Why Supabase instead of SQLite?**  
The deployed dashboard and worker need shared persistent state. Supabase Postgres provides centralized storage and row-level security. A local SQLite file on an ephemeral web host would not be a safe shared production store.

**How are private agent credentials protected?**  
The server stores a SHA-256 token hash rather than the raw token. The agent sends the token over HTTPS. The worker authenticates the agent and checks that the device is assigned to that agent before accepting telemetry.

**What prevents public checks from reaching private infrastructure?**  
Public-target validation rejects non-global IP addresses and hostnames that resolve to non-public addresses. The private agent has separate private-target validation and only receives tasks assigned to its identity.

**What happens when a monitored target recovers?**  
The next successful check resolves an open or acknowledged incident and records its resolution time.

**What are the limitations?**  
ICMP can be filtered; a successful ping is not proof of application health. The scheduler depends on the worker being awake. Private monitoring depends on the agent being online. A single worker is not high availability, and webhook delivery must be configured and tested separately.

## Evidence checklist

- [ ] Screenshot of authenticated dashboard
- [ ] Screenshot showing configured HTTP/TCP/DNS/ICMP targets
- [ ] Screenshot of real check history and latency
- [ ] Screenshot of incident opened after three failures
- [ ] Screenshot of acknowledged incident
- [ ] Screenshot of resolved incident after recovery
- [ ] Screenshot of agent online and assigned private device
- [ ] Screenshot of API/worker health response
- [ ] CI run showing Python tests, TypeScript check, and production build
- [ ] Record date/time, target, network location, and actual result for each manual test

Do not fabricate screenshots, measurements, or test outcomes.
