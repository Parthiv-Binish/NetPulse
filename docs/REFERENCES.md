# Reference projects, repositories and tools

These links are listed in the NetPulse Lite project guide. They are reference implementations and learning resources, not runtime dependencies copied into this repository.

## Reference monitoring projects

| Project | Why to study it | Repository |
|---|---|---|
| Uptime Kuma | Cross-check HTTP, TCP, ping and DNS availability | https://github.com/louislam/uptime-kuma |
| Gatus | Declarative health checks, conditions and alerting | https://github.com/TwiN/gatus |
| Prometheus | Metrics vocabulary and time-series concepts | https://github.com/prometheus/prometheus |
| Grafana | Dashboard and visualization patterns | https://github.com/grafana/grafana |

Use Uptime Kuma as an independent cross-check: add the same authorized targets to both systems, stop the local test service, and compare outage/recovery observations.

## Implementation tools

| Tool | Use | Official resource |
|---|---|---|
| Python 3 | Monitoring worker and local agent | https://docs.python.org/3/ |
| FastAPI | Worker API and interactive `/docs` | https://fastapi.tiangolo.com/ · https://github.com/fastapi/fastapi |
| Recharts | Bundled dashboard charts used by this repo | https://recharts.org/ |
| Chart.js | Alternative chart library in the guide | https://www.chartjs.org/ · https://github.com/chartjs/Chart.js |
| psutil | CPU, memory, disk and network counters | https://github.com/giampaolo/psutil |
| dnspython | Optional richer DNS record lookups | https://github.com/rthalley/dnspython |
| VS Code | Editor | https://code.visualstudio.com/ |
| Postman / Bruno | Manual API testing | https://www.postman.com/ · https://www.usebruno.com/ |
| VirtualBox | Optional second VM | https://www.virtualbox.org/manual/ |
| Wireshark | Optional observation of authorized test traffic | https://www.wireshark.org/docs/ |
| ntfy | Optional mobile push notifications | https://ntfy.sh/ |

## Optional cloud-provider references
- Render free web services: https://render.com/docs/free
- Supabase pricing: https://supabase.com/pricing
- Supabase free-plan pausing: https://supabase.com/docs/guides/platform/going-into-prod#free-plan-pausing

The guide recommends local-only monitoring for the most reliable zero-cost demonstration. A cloud worker cannot reach private laptop addresses, and free-host local files are not durable. NetPulse retains the deployed stack, but private checks originate from the local agent; no free-tier uptime SLA is claimed.
