# Production readiness report

**Project:** NetPulse Lite  
**Review date:** 2026-12-08  
**Deployment:** Vercel production + Render worker + Supabase

## Current state

The application is deployed and the database security posture has been materially hardened. This report distinguishes automated evidence from operational work that still requires a real environment.

### Verified in this review

- Supabase Security Advisor initially found ten public application tables with RLS disabled despite policies being present.
- Applied the `production_security_hardening` database migration.
- Verified all ten application tables now report RLS enabled.
- Verified anonymous SELECT privilege is false for all ten application tables.
- Verified anonymous EXECUTE is false for the three private membership helper functions; authenticated execution remains granted for RLS evaluation.
- Reran Supabase Security Advisor: the prior RLS errors are gone.
- Vercel production deployment was reported READY on commit `46d4ebf41264f86227caadef7f2747e26b17cf3f`.
- Render worker service is configured and not suspended; prior deploy logs showed successful process startup.

## Outstanding findings

- Supabase Security Advisor still reports leaked-password protection disabled. Enable this in Auth settings and rerun the advisor.
- Follow-up migration `006_policy_and_foreign_key_optimization` split read/write policies and added indexes for the previously unindexed foreign keys. The latest performance advisor no longer reports those two categories; it still reports indexes as unused because the production dataset has not exercised them yet.
- Expanded HTTP/TCP/DNS probe tests and updated CI to generate a temporary lockfile before `npm ci`, run Python tests, TypeScript checks, Next.js build, `pip-audit`, and `npm audit`.
- Added scheduled CodeQL `security-extended` analysis for TypeScript/JavaScript and Python.
- GitHub Actions runs observed in this review are stuck queued or end in `startup_failure` with no job records. Therefore none of the new CI or CodeQL checks is yet verified as passing. Investigate repository Actions/runner availability before treating CI as a gate.
- The repository still has no committed npm lockfile. CI generates a lockfile during the run; commit a reviewed lockfile when a maintainer can run npm in a network-enabled environment.
- Full external penetration testing has not been performed.
- Expanded unit tests were committed for HTTP success/failure, TCP success/malformed target, and DNS failure, but could not be run in this environment because outbound GitHub/network DNS was unavailable. End-to-end private LAN agent, protocol coverage, webhook delivery, backup restoration, and incident recovery have not been demonstrated in a controlled production-like test.
- Render currently reports a free plan. This is not an appropriate uptime guarantee for a business-critical monitoring service.
- Deployment metadata does not establish real user-facing health or successful real-world probe delivery.

## Release decision

**Status: deployed and security remediation applied; production acceptance remains conditional.**

Do not describe this as “security certified”, “penetration tested”, or “fully production validated” until the outstanding acceptance gates in [SECURITY.md](SECURITY.md) and [OPERATIONS.md](OPERATIONS.md) have been completed and recorded.
