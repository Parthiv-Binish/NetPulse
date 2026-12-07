# Production readiness report

**Project:** NetPulse Lite  
**Review date:** 2026-12-08  
**Deployment:** Vercel production + Render worker + Supabase

## Current state

The application is deployed and the main database security issues have been remediated. This report separates verified automation from controls that still need a real-world operational check.

### Verified in this review

- Supabase RLS is enabled on all ten application tables.
- Anonymous SELECT privileges are revoked on the ten application tables; anonymous execution is revoked on private membership helper functions.
- Supabase Security Advisor no longer reports the previous RLS errors.
- Migration `006_policy_and_foreign_key_optimization` split read/write policies and added indexes for previously unindexed foreign keys.
- Migration `007_seed_workspace_settings` is applied. The live database has a single `NetPulse Workspace` settings row in `Asia/Kolkata`; the active organization member is an admin.
- The dashboard now loads and saves organization settings, including timezone, default interval, attempts, timeout, and retention preference.
- New device forms inherit the configured default interval. The Render worker reloads persisted attempt and timeout defaults before scheduled checks.
- Maintenance scheduling UI now creates, lists, and removes device- or location-scoped windows. The worker records probe results but suppresses creation of new incidents while the device or its location is inside an active maintenance window.
- GitHub Actions CI run [47905568770](https://github.com/Parthiv-Binish/NetPulse/actions/runs/47905568770) completed successfully on commit `5101f8bee166187d6ce0e4be4a8871833a4a4fe6`: Python unit tests, `pip-audit`, TypeScript typecheck, Next.js production build, and `npm audit` all passed.
- CodeQL run [47905568585](https://github.com/Parthiv-Binish/NetPulse/actions/runs/47905568585) completed successfully on the same commit.
- Added an npm override to ensure the transitive PostCSS dependency is patched; the prior high-severity npm audit finding no longer fails CI.
- Render worker deploy for commit `5101f8bee166187d6ce0e4be4a8871833a4a4fe6` is live. Render logs from the preceding successful deployment show FastAPI startup completed.
- Valo Community and unrelated Render services were not changed or suspended.

## Outstanding findings and acceptance gates

- Supabase Security Advisor still reports **Leaked Password Protection Disabled**. This project setting must be enabled in Supabase Dashboard → Authentication → Security and Protection (password security), then the advisor should be rerun. The available project API integration does not expose this Auth setting.
- Public hostname validation checks resolved addresses and the ICMP path pins to a verified address. HTTP/TCP hostname checks still have a residual DNS-rebinding window between validation and connection; treat this as a remaining SSRF-hardening item.
- Full external penetration testing has not been performed.
- End-to-end private LAN agent operation, all protocol checks against controlled targets, webhook delivery, backup restoration, and incident recovery have not been demonstrated in a production-like environment.
- `ALERT_WEBHOOK_URL` is optional and is not currently configured on the Render service; notifications will not be delivered to an external webhook until one is supplied.
- Render is on the free plan. This is not an uptime guarantee and may introduce cold starts or service limitations unsuitable for business-critical monitoring.
- The repository does not yet commit an npm lockfile. CI currently generates a lockfile during each run, so dependency resolution is not as reproducible as a reviewed committed lockfile.
- A green build and deployment record do not prove real-world probe delivery or user-facing health. The Render public health endpoint could not be independently fetched from this review environment.

## Release decision

**Status: deployed, CI green, and database security remediation applied; production acceptance remains conditional.**

Do not describe NetPulse as security-certified, penetration-tested, or fully production-validated until the outstanding gates above and the operational acceptance checks in [SECURITY.md](SECURITY.md) and [OPERATIONS.md](OPERATIONS.md) are completed and recorded.
