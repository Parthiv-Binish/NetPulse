# NetPulse Lite acceptance test matrix

Run against a controlled lab target that you own or are authorized to test. Record actual results and screenshots; do not mark a test passed from code inspection alone.

| ID | Action | Expected result | Evidence to record |
|---|---|---|---|
| T1 | Add an HTTP endpoint for a running local test server using a local agent | Reachable status and measured latency | Endpoint, timestamp, result row |
| T2 | Stop the test server and allow three scheduled failures | Status becomes DOWN and exactly one incident opens after failure three | Three failed checks and incident timestamp |
| T3 | Start the server again | Status returns UP; incident resolves and duration is recorded | Successful check and resolved incident |
| T4 | Submit an unsupported check kind such as smtp to the protected endpoint API | HTTP 400 with a clear validation message | Request and response |
| T5 | Submit an interval of one second | HTTP 422 validation error; two seconds is accepted by the API/schema | Request and response |
| T6 | Acknowledge an open incident as an authorized operator | Incident changes to acknowledged | Updated incident row/UI |
| T7 | Perform a DNS lookup for a deliberately nonexistent test hostname | Failed result with a useful resolver error | Check result and error |
| T8 | Ping loopback from the local agent host | Successful ICMP result when OS permissions and local firewall allow it | Agent result and manual OS ping comparison |
| T9 | Delete a test endpoint | Endpoint, associated check history, and incidents are removed by FK cascade | Before/after database and UI evidence |

## Additional PDF stretch-goal checks

- CSV: download the 24-hour availability report and compare sample rows with ping_results.
- ntfy: verify both incident-open and recovery notifications on a phone subscribed to the configured private topic.
- Host health: verify CPU, RAM, disk and network byte counters update for the agent host.
- Offline chart: disconnect external network access after loading the app bundle; verify chart assets are not requested from a CDN. Live Supabase data still needs backend connectivity.
- Reference cross-check: configure the same authorized HTTP/TCP/DNS/ICMP targets in Uptime Kuma and compare outage and recovery observations.

## Local demo target

In a terminal, run:

```bash
mkdir demo-site
cd demo-site
python -m http.server 8001
```

Register http://127.0.0.1:8001 as an HTTP target through a local agent on the same machine. Stop and restart the server during T2/T3. A cloud worker must not be used to probe a laptop's loopback or private LAN.
