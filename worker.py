"""NetPulse public-target ping worker and small health/API service.

This process is intentionally explicit about ICMP scope. A web service on a
free/sleeping plan is not suitable for reliable continuous monitoring.
"""
from __future__ import annotations

import asyncio
import csv
import hashlib
import ipaddress
import os
import re
import socket
import time
import hmac
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from io import StringIO
from typing import Any
from urllib.parse import urlparse

import httpx
import dns.resolver
from fastapi import Depends, FastAPI, Header, HTTPException
from fastapi.responses import PlainTextResponse
from pydantic import BaseModel, Field
from icmplib import ping as icmp_ping

SUPABASE_URL = os.getenv("SUPABASE_URL", "").rstrip("/")
SERVICE_KEY = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "")
WORKER_TOKEN = os.getenv("WORKER_TOKEN", "")
ALERT_WEBHOOK_URL = os.getenv("ALERT_WEBHOOK_URL", "").strip()
NTFY_TOPIC = os.getenv("NTFY_TOPIC", "").strip()
NTFY_SERVER_URL = os.getenv("NTFY_SERVER_URL", "https://ntfy.sh").rstrip("/")
INTERVAL = max(1, int(os.getenv("CHECK_INTERVAL_SECONDS", "60")))
ATTEMPTS = max(1, min(5, int(os.getenv("PING_ATTEMPTS", "3"))))
TIMEOUT = max(1, min(5, int(os.getenv("PING_TIMEOUT_SECONDS", "2"))))
PORT = int(os.getenv("PORT", "10000"))
scheduler_task: asyncio.Task | None = None
last_scheduler_run: str | None = None
last_retention_cleanup: datetime | None = None
last_repeat_alert_check: datetime | None = None

@asynccontextmanager
async def lifespan(_app: FastAPI):
    global scheduler_task
    if SUPABASE_URL and SERVICE_KEY:
        scheduler_task = asyncio.create_task(check_due_devices())
    try:
        yield
    finally:
        if scheduler_task:
            scheduler_task.cancel()
            try:
                await scheduler_task
            except asyncio.CancelledError:
                pass
            scheduler_task = None

app = FastAPI(title="NetPulse Worker", version="0.1.0", lifespan=lifespan)

class PingRequest(BaseModel):
    host: str = Field(min_length=1, max_length=253)
    target_type: str = "public"

class EndpointIn(BaseModel):
    name: str = Field(min_length=1, max_length=160)
    kind: str
    target: str = Field(min_length=1, max_length=2048)
    interval: int = Field(default=60)

class AgentHealth(BaseModel):
    agent_id: str
    hostname: str = Field(min_length=1, max_length=255)
    platform: str = Field(min_length=1, max_length=120)
    cpu_percent: float = Field(ge=0, le=100)
    memory_percent: float = Field(ge=0, le=100)
    disk_percent: float = Field(ge=0, le=100)
    network_sent_bytes: int = Field(ge=0)
    network_recv_bytes: int = Field(ge=0)
    captured_at: datetime | None = None

class AgentResult(BaseModel):
    agent_id: str
    device_id: str
    job_id: str | None = None
    success: bool
    latency_ms: float | None = Field(default=None, ge=0)
    packet_loss: int = Field(ge=0, le=100)
    error: str | None = None
    checked_at: datetime | None = None

def validate_public_target(host: str) -> str:
    """Reject dangerous/non-public literals; DNS results are checked as well."""
    host = host.strip().rstrip(".")
    if not host or any(c in host for c in "/\\@?#") or host.lower() in {"localhost", "metadata.google.internal"}:
        raise ValueError("Enter a valid public IP address or hostname.")
    try:
        ip = ipaddress.ip_address(host)
        if not ip.is_global:
            raise ValueError("Public checks only accept globally routable IP addresses.")
        return str(ip)
    except ValueError as exc:
        if "globally routable" in str(exc):
            raise
    if not re.fullmatch(r"(?=.{1,253}$)(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)(?:\.(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?))*", host):
        raise ValueError("Enter a valid hostname.")
    try:
        addresses = {item[4][0] for item in socket.getaddrinfo(host, None, type=socket.SOCK_STREAM)}
    except socket.gaierror as exc:
        raise ValueError("Hostname could not be resolved.") from exc
    for address in addresses:
        if not ipaddress.ip_address(address).is_global:
            raise ValueError("Public hostname resolves to a non-public address.")
    return host

def ping(host: str, attempts: int | None = None, timeout: int | None = None) -> dict[str, Any]:
    """Probe with icmplib's unprivileged ICMP datagram sockets (no system ping binary)."""
    attempts = ATTEMPTS if attempts is None else max(1, min(5, attempts))
    timeout = TIMEOUT if timeout is None else max(1, min(5, timeout))
    host = validate_public_target(host)
    # Pin hostname checks to a freshly resolved, verified public IP to avoid a
    # second DNS lookup inside the ICMP library changing the destination.
    try:
        ipaddress.ip_address(host)
        probe_host = host
    except ValueError:
        addresses = {item[4][0] for item in socket.getaddrinfo(host, None, type=socket.SOCK_DGRAM)}
        if not addresses or any(not ipaddress.ip_address(address).is_global for address in addresses):
            raise ValueError("Public hostname resolved to a non-public address.")
        probe_host = sorted(addresses)[0]
    try:
        result = icmp_ping(
            probe_host,
            count=attempts,
            interval=0.2,
            timeout=timeout,
            privileged=False,
        )
    except (OSError, TimeoutError, ValueError) as exc:
        return {
            "success": False,
            "latency_ms": None,
            "packet_loss": 100,
            "error": f"ICMP probe failed: {type(exc).__name__}",
        }
    received = int(getattr(result, "packets_received", 0) or 0)
    loss = int(round(float(getattr(result, "packet_loss", 100) or 0)))
    success = bool(getattr(result, "is_alive", False)) and received > 0
    avg = float(getattr(result, "avg_rtt", 0) or 0)
    return {
        "success": success,
        "latency_ms": round(avg, 2) if success else None,
        "packet_loss": max(0, min(100, loss)),
        "error": None if success else "No ICMP echo reply",
    }

def check_target(check_type: str, target: str, profile: dict[str, Any] | None = None) -> dict[str, Any]:
    """Run a profile-driven public check with SSRF-safe target validation."""
    started = time.perf_counter()
    profile = profile or {}
    try:
        kind = (profile.get("protocol") or check_type or "ping").lower()
        timeout = max(1, min(60, int(profile.get("timeout_seconds") or TIMEOUT)))
        if kind == "ping":
            return ping(target, timeout=min(5, timeout))
        if kind == "dns":
            host = validate_public_target(target)
            record_type = (profile.get("dns_record_type") or "A").upper()
            if record_type not in {"A", "AAAA", "CNAME", "MX", "TXT", "NS"}:
                raise ValueError("Unsupported DNS record type in check profile.")
            resolver = dns.resolver.Resolver(configure=True)
            resolver.resolve(host, record_type, lifetime=timeout)
        elif kind == "tcp":
            raw = target.strip()
            if raw.count(":") != 1:
                raise ValueError("TCP target must be hostname:port.")
            host, raw_port = raw.rsplit(":", 1)
            port = int(raw_port)
            if not 1 <= port <= 65535:
                raise ValueError("TCP port must be between 1 and 65535.")
            host = validate_public_target(host)
            with socket.create_connection((host, port), timeout=timeout):
                pass
        elif kind == "http":
            parsed = urlparse(target)
            if parsed.scheme not in {"http", "https"} or not parsed.hostname or parsed.username or parsed.password:
                raise ValueError("HTTP target must be a valid http:// or https:// URL.")
            validate_public_target(parsed.hostname)
            method = (profile.get("request_method") or "GET").upper()
            if method not in {"GET", "HEAD", "POST"}:
                raise ValueError("Unsupported HTTP method in check profile.")
            with httpx.Client(timeout=timeout, follow_redirects=False) as client:
                response = client.request(method, target)
                low = int(profile.get("expected_status_min") or 200)
                high = int(profile.get("expected_status_max") or 399)
                if not low <= response.status_code <= high:
                    raise RuntimeError(f"HTTP {response.status_code}; expected {low}-{high}")
        else:
            raise ValueError("Check type must be ping, http, tcp, or dns.")
        return {"success": True, "latency_ms": round((time.perf_counter()-started)*1000, 2), "packet_loss": 0, "error": None}
    except Exception as exc:
        return {"success": False, "latency_ms": None, "packet_loss": 100, "error": str(exc)[:180]}

async def sb_request(method: str, table: str, *, params: dict[str, str] | None = None, body: Any = None) -> Any:
    if not SUPABASE_URL or not SERVICE_KEY:
        raise RuntimeError("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.")
    headers = {"apikey": SERVICE_KEY, "Authorization": f"Bearer {SERVICE_KEY}", "Content-Type": "application/json", "Prefer": "return=representation"}
    async with httpx.AsyncClient(timeout=15) as client:
        response = await client.request(method, f"{SUPABASE_URL}/rest/v1/{table}", headers=headers, params=params, json=body)
        response.raise_for_status()
        return response.json() if response.content else None

async def authorize_metrics(authorization: str | None = Header(default=None), x_worker_token: str | None = Header(default=None)):
    token = (authorization.removeprefix("Bearer ").strip() if authorization and authorization.startswith("Bearer ") else x_worker_token or "")
    if not WORKER_TOKEN or not token or not hmac.compare_digest(token, WORKER_TOKEN):
        raise HTTPException(status_code=401, detail="Invalid metrics credentials.")

async def authorize(x_worker_token: str | None = Header(default=None)):
    if not WORKER_TOKEN or not x_worker_token or not hmac.compare_digest(x_worker_token, WORKER_TOKEN):
        raise HTTPException(status_code=401, detail="Invalid worker token.")

async def authorize_agent(agent_id: str, authorization: str | None) -> dict[str, Any]:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Agent token required.")
    token = authorization.removeprefix("Bearer ").strip()
    if len(token) < 24:
        raise HTTPException(status_code=401, detail="Invalid agent token.")
    try:
        rows = await sb_request("GET", "monitoring_agents", params={"select": "id,token_hash", "id": f"eq.{agent_id}", "limit": "1"})
    except Exception as exc:
        raise HTTPException(status_code=503, detail="Agent authentication unavailable.") from exc
    digest = hashlib.sha256(token.encode()).hexdigest()
    if not rows or not __import__("hmac").compare_digest(str(rows[0].get("token_hash", "")), digest):
        raise HTTPException(status_code=401, detail="Invalid agent credentials.")
    return rows[0]

@app.get("/health")
async def health():
    return {"status": "ok", "service": "netpulse-worker", "time": datetime.now(timezone.utc).isoformat(), "database_configured": bool(SUPABASE_URL and SERVICE_KEY), "scheduler_enabled": scheduler_task is not None and not scheduler_task.done(), "last_scheduler_run": last_scheduler_run}

@app.post("/api/ping")
async def ping_preview(request: PingRequest, _=Depends(authorize)):
    if request.target_type != "public":
        raise HTTPException(status_code=400, detail="Private targets must be checked by a local agent.")
    try:
        host = validate_public_target(request.host)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    result = await asyncio.to_thread(ping, host)
    return {**result, "host": host, "checked_at": datetime.now(timezone.utc).isoformat()}

@app.get("/api/agents/{agent_id}/tasks")
async def agent_tasks(agent_id: str, authorization: str | None = Header(default=None)):
    await authorize_agent(agent_id, authorization)
    now = datetime.now(timezone.utc)
    await sb_request("PATCH", "monitoring_agents", params={"id": f"eq.{agent_id}"}, body={"status": "online", "last_seen_at": now.isoformat()})
    rows = await sb_request("GET", "devices", params={"select": "id,host,check_type,check_profile_id,interval_seconds,last_checked_at", "agent_id": f"eq.{agent_id}", "target_type": "eq.private", "enabled": "eq.true"})
    pending = await sb_request("GET", "ping_jobs", params={"select": "id,device_id", "status": "eq.queued", "order": "created_at.asc", "limit": "100"})
    pending_by_device: dict[str, str] = {row["device_id"]: row["id"] for row in (pending or [])}
    tasks = []
    for device in rows or []:
        profile = {}
        if device.get("check_profile_id"):
            profiles = await sb_request("GET", "check_profiles", params={"select": "protocol,interval_seconds,timeout_seconds,request_method,expected_status_min,expected_status_max,dns_record_type,enabled", "id": f"eq.{device['check_profile_id']}", "limit": "1"})
            if profiles and profiles[0].get("enabled", True):
                profile = profiles[0]
        last = device.get("last_checked_at")
        due = True
        if last:
            try:
                elapsed = (now - datetime.fromisoformat(last.replace("Z", "+00:00"))).total_seconds()
                due = elapsed >= int(profile.get("interval_seconds") or device.get("interval_seconds") or INTERVAL)
            except (ValueError, TypeError):
                pass
        job_id = pending_by_device.get(device["id"])
        if due or job_id:
            task = {"device_id": device["id"], "host": device["host"], "check_type": device.get("check_type") or "ping", "profile": profile}
            if job_id:
                task["job_id"] = job_id
            tasks.append(task)
    return {"tasks": tasks, "server_time": now.isoformat()}

@app.post("/api/agent-results")
async def agent_results(result: AgentResult, authorization: str | None = Header(default=None)):
    await authorize_agent(result.agent_id, authorization)
    # A valid agent token must never let an agent submit telemetry for another
    # agent's device (or for a public/disabled device).
    assigned = await sb_request(
        "GET", "devices",
        params={
            "select": "id",
            "id": f"eq.{result.device_id}",
            "agent_id": f"eq.{result.agent_id}",
            "target_type": "eq.private",
            "enabled": "eq.true",
            "limit": "1",
        },
    )
    if not assigned:
        raise HTTPException(status_code=403, detail="Device is not assigned to this active agent.")
    checked_at = (result.checked_at or datetime.now(timezone.utc)).isoformat()
    payload = {"device_id": result.device_id, "checked_at": checked_at, "success": result.success, "latency_ms": result.latency_ms, "packet_loss": result.packet_loss, "error": result.error, "source": "agent", "agent_id": result.agent_id}
    await sb_request("POST", "ping_results", body=payload)
    await sb_request("PATCH", "devices", params={"id": f"eq.{result.device_id}", "agent_id": f"eq.{result.agent_id}", "target_type": "eq.private"}, body={"last_checked_at": checked_at, "current_status": "up" if result.success else "down", "current_latency_ms": result.latency_ms, "current_packet_loss": result.packet_loss})
    if result.job_id:
        await sb_request("PATCH", "ping_jobs", params={"id": f"eq.{result.job_id}", "device_id": f"eq.{result.device_id}", "status": "eq.queued"}, body={"status": "complete", "completed_at": checked_at})
    await update_incident_state(result.device_id, result.success, checked_at)
    return {"accepted": True}

async def notify_event(event: str, device_id: str, title: str, checked_at: str, policy_id: str | None = None) -> None:
    """Deliver alerts through enabled database channels; delivery never blocks monitoring."""
    message = f"NetPulse {event}: {title} (device {device_id}) at {checked_at}"
    payload = {"text": message, "event": event, "device_id": device_id, "title": title, "checked_at": checked_at, "service": "netpulse"}
    routed = False
    channel_params = {"select": "id,name,provider,destination,secret_env_key,enabled", "enabled": "eq.true", "limit": "100"}
    if policy_id:
        links = await sb_request("GET", "alert_policy_channels", params={"select": "channel_id", "policy_id": f"eq.{policy_id}"})
        channel_ids = [row["channel_id"] for row in (links or []) if row.get("channel_id")]
        if channel_ids:
            channel_params["id"] = "in.(" + ",".join(channel_ids) + ")"
            routed = True
    channels = await sb_request("GET", "notification_channels", params=channel_params)
    configured = False
    for channel in channels or []:
        provider = channel.get("provider")
        secret_key = channel.get("secret_env_key")
        destination = os.getenv(secret_key, "") if secret_key else ""
        try:
            if provider == "ntfy":
                topic = destination.strip()
                if not topic or not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", topic):
                    print(f"NetPulse channel {channel.get('name')}: ntfy topic must come from its configured secret environment variable.")
                    continue
                server = urlparse(NTFY_SERVER_URL)
                if server.scheme != "https" or not server.hostname or not validate_public_target(server.hostname):
                    continue
                async with httpx.AsyncClient(timeout=5, follow_redirects=False) as client:
                    response = await client.post(f"{NTFY_SERVER_URL.rstrip('/')}/{topic}", content=message, headers={"Title": f"NetPulse {event.replace('_',' ').title()}", "Priority": "high" if event == "incident_opened" else "default"})
                    response.raise_for_status()
                configured = True
            elif provider in {"webhook", "slack", "discord"}:
                parsed = urlparse(destination)
                if not destination or parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password:
                    print(f"NetPulse channel {channel.get('name')}: destination must be HTTPS without embedded credentials.")
                    continue
                validate_public_target(parsed.hostname)
                body = {"content": message} if provider == "discord" else payload
                async with httpx.AsyncClient(timeout=5, follow_redirects=False) as client:
                    response = await client.post(destination, json=body)
                    response.raise_for_status()
                configured = True
            else:
                print(f"NetPulse channel {channel.get('name')}: provider {provider} is not enabled by this worker build.")
        except Exception as exc:
            print(f"NetPulse channel {channel.get('name')} delivery failed: {type(exc).__name__}")
    # Backward-compatible environment variables remain available during migration.
    if not configured and not routed and NTFY_TOPIC:
        if re.fullmatch(r"[A-Za-z0-9_-]{1,64}", NTFY_TOPIC):
            try:
                async with httpx.AsyncClient(timeout=5, follow_redirects=False) as client:
                    response = await client.post(f"{NTFY_SERVER_URL.rstrip('/')}/{NTFY_TOPIC}", content=message, headers={"Title": f"NetPulse {event.replace('_',' ').title()}", "Priority": "high" if event == "incident_opened" else "default"})
                    response.raise_for_status()
            except Exception as exc:
                print(f"NetPulse ntfy delivery failed: {type(exc).__name__}")
    if not configured and not routed and ALERT_WEBHOOK_URL:
        parsed = urlparse(ALERT_WEBHOOK_URL)
        try:
            if parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password:
                raise ValueError("Webhook URL must be HTTPS without embedded credentials.")
            validate_public_target(parsed.hostname)
            async with httpx.AsyncClient(timeout=5, follow_redirects=False) as client:
                response = await client.post(ALERT_WEBHOOK_URL, json=payload)
                response.raise_for_status()
        except Exception as exc:
            print(f"NetPulse alert webhook failed: {type(exc).__name__}")


async def is_in_maintenance(device_id: str, checked_at: str) -> bool:
    """Return true when a device or its location is covered by an active window."""
    devices = await sb_request(
        "GET", "devices",
        params={"select": "location_id", "id": f"eq.{device_id}", "limit": "1"},
    )
    if not devices:
        return False
    scopes = [f"device_id.eq.{device_id}"]
    location_id = devices[0].get("location_id")
    if location_id:
        scopes.append(f"location_id.eq.{location_id}")
    windows = await sb_request(
        "GET", "maintenance_windows",
        params={
            "select": "id",
            "or": f"({','.join(scopes)})",
            "starts_at": f"lte.{checked_at}",
            "ends_at": f"gt.{checked_at}",
            "limit": "1",
        },
    )
    return bool(windows)


async def update_incident_state(device_id: str, success: bool, checked_at: str):
    """Apply persisted check-profile and alert-policy thresholds to incident transitions."""
    active = await sb_request(
        "GET", "incidents",
        params={"select": "id,status,alert_policy_id", "device_id": f"eq.{device_id}", "status": "in.(open,acknowledged)", "limit": "1"},
    )
    device_rows = await sb_request("GET", "devices", params={"select": "check_profile_id,environment", "id": f"eq.{device_id}", "limit": "1"})
    device = (device_rows or [{}])[0]
    profile = {}
    if device.get("check_profile_id"):
        profile_rows = await sb_request("GET", "check_profiles", params={"select": "failure_threshold,recovery_threshold,enabled", "id": f"eq.{device['check_profile_id']}", "limit": "1"})
        if profile_rows and profile_rows[0].get("enabled", True):
            profile = profile_rows[0]
    policies = await sb_request("GET", "alert_policies", params={"select": "id,failure_threshold,recovery_threshold,severity,applies_to_environment,repeat_interval_seconds", "enabled": "eq.true", "order": "created_at.asc", "limit": "100"})
    policy = next((p for p in (policies or []) if not p.get("applies_to_environment") or p.get("applies_to_environment") == device.get("environment")), {})
    fail_threshold = max(1, min(20, int(policy.get("failure_threshold") or profile.get("failure_threshold") or 3)))
    recovery_threshold = max(1, min(20, int(policy.get("recovery_threshold") or profile.get("recovery_threshold") or 1)))
    if success:
        if active:
            recent_successes = await sb_request("GET", "ping_results", params={"select": "success", "device_id": f"eq.{device_id}", "order": "checked_at.desc", "limit": str(recovery_threshold)})
            recovered = len(recent_successes or []) >= recovery_threshold and all(row.get("success") is True for row in recent_successes[:recovery_threshold])
            if recovered:
                await sb_request("PATCH", "incidents", params={"device_id": f"eq.{device_id}", "status": "in.(open,acknowledged)"}, body={"status": "resolved", "resolved_at": checked_at})
                await notify_event("recovered", device_id, "Target reachable again", checked_at, active[0].get("alert_policy_id"))
        return
    if await is_in_maintenance(device_id, checked_at):
        return
    recent = await sb_request("GET", "ping_results", params={"select": "success", "device_id": f"eq.{device_id}", "order": "checked_at.desc", "limit": str(fail_threshold)})
    consecutive_failures = len(recent or []) >= fail_threshold and all(row.get("success") is False for row in recent[:fail_threshold])
    if consecutive_failures and not active:
        severity = "warning" if policy.get("severity") == "info" else (policy.get("severity") or "critical")
        await sb_request("POST", "incidents", body={"device_id": device_id, "alert_policy_id": policy.get("id"), "title": "Monitor check failed", "severity": severity if severity in {"warning", "critical"} else "critical", "status": "open", "started_at": checked_at, "last_notified_at": checked_at, "source": "probe"})
        await notify_event("incident_opened", device_id, "Monitor check failed", checked_at, policy.get("id"))

async def process_repeat_alerts() -> None:
    """Re-notify active incidents at the repeat cadence defined by their policy."""
    rows = await sb_request("GET", "incidents", params={"select": "id,device_id,title,last_notified_at,alert_policy_id", "status": "in.(open,acknowledged)", "alert_policy_id": "not.is.null", "limit": "200"})
    now = datetime.now(timezone.utc)
    for incident in rows or []:
        policies = await sb_request("GET", "alert_policies", params={"select": "repeat_interval_seconds,enabled", "id": f"eq.{incident['alert_policy_id']}", "limit": "1"})
        if not policies or not policies[0].get("enabled", True):
            continue
        interval = max(60, min(604800, int(policies[0].get("repeat_interval_seconds") or 1800)))
        last = incident.get("last_notified_at")
        if last:
            try:
                elapsed = (now - datetime.fromisoformat(last.replace("Z", "+00:00"))).total_seconds()
                if elapsed < interval:
                    continue
            except (ValueError, TypeError):
                pass
        checked = now.isoformat()
        await notify_event("incident_reminder", incident["device_id"], incident.get("title") or "Active incident", checked, incident.get("alert_policy_id"))
        await sb_request("PATCH", "incidents", params={"id": f"eq.{incident['id']}", "status": "in.(open,acknowledged)"}, body={"last_notified_at": checked})

async def process_public_jobs():
    jobs = await sb_request("GET", "ping_jobs", params={"select": "id,device_id", "status": "eq.queued", "order": "created_at.asc", "limit": "100"})
    for job in jobs or []:
        rows = await sb_request("GET", "devices", params={"select": "id,host,check_type,enabled,target_type", "id": f"eq.{job['device_id']}", "limit": "1"})
        if not rows or not rows[0].get("enabled") or rows[0].get("target_type") != "public":
            continue
        device = rows[0]
        await sb_request("PATCH", "ping_jobs", params={"id": f"eq.{job['id']}", "status": "eq.queued"}, body={"status": "running", "claimed_at": datetime.now(timezone.utc).isoformat()})
        try:
            result = await asyncio.to_thread(check_target, device.get("check_type") or "ping", device["host"])
        except ValueError as exc:
            result = {"success": False, "latency_ms": None, "packet_loss": 100, "error": str(exc)}
        checked = datetime.now(timezone.utc).isoformat()
        await sb_request("POST", "ping_results", body={"device_id": device["id"], "checked_at": checked, **result, "source": "manual"})
        await sb_request("PATCH", "devices", params={"id": f"eq.{device['id']}"}, body={"last_checked_at": checked, "current_status": "up" if result["success"] else "down", "current_latency_ms": result["latency_ms"], "current_packet_loss": result["packet_loss"]})
        await sb_request("PATCH", "ping_jobs", params={"id": f"eq.{job['id']}"}, body={"status": "complete", "completed_at": checked})
        await update_incident_state(device["id"], result["success"], checked)

async def refresh_workspace_probe_settings() -> None:
    """Apply the persisted organization probe defaults to public worker checks."""
    global ATTEMPTS, TIMEOUT
    rows = await sb_request(
        "GET", "organization_settings",
        params={"select": "ping_attempts,ping_timeout_seconds", "order": "created_at.asc", "limit": "1"},
    )
    if rows:
        ATTEMPTS = max(1, min(5, int(rows[0].get("ping_attempts") or 3)))
        TIMEOUT = max(1, min(5, int(rows[0].get("ping_timeout_seconds") or 2)))


async def prune_expired_history() -> None:
    """Enforce the workspace retention setting for high-volume time-series tables."""
    settings = await sb_request("GET", "organization_settings", params={"select": "history_retention_days", "order": "created_at.asc", "limit": "1"})
    days = max(1, min(3650, int((settings or [{}])[0].get("history_retention_days") or 30)))
    cutoff = (datetime.now(timezone.utc) - timedelta(days=days)).isoformat()
    await sb_request("DELETE", "ping_results", params={"checked_at": f"lt.{cutoff}"})
    await sb_request("DELETE", "metric_samples", params={"sampled_at": f"lt.{cutoff}"})

async def check_due_devices():
    global last_scheduler_run, last_retention_cleanup, last_repeat_alert_check
    while True:
        try:
            await refresh_workspace_probe_settings()
            if last_retention_cleanup is None or (datetime.now(timezone.utc) - last_retention_cleanup).total_seconds() >= 21600:
                await prune_expired_history()
                last_retention_cleanup = datetime.now(timezone.utc)
            await process_public_jobs()
            if last_repeat_alert_check is None or (datetime.now(timezone.utc) - last_repeat_alert_check).total_seconds() >= 30:
                await process_repeat_alerts()
                last_repeat_alert_check = datetime.now(timezone.utc)
            rows = await sb_request("GET", "devices", params={"select": "id,host,check_type,check_profile_id,enabled,target_type,interval_seconds,last_checked_at", "enabled": "eq.true", "target_type": "eq.public"})
            now = datetime.now(timezone.utc)
            for device in rows or []:
                profile = {}
                if device.get("check_profile_id"):
                    profiles = await sb_request("GET", "check_profiles", params={"select": "protocol,interval_seconds,timeout_seconds,request_method,expected_status_min,expected_status_max,dns_record_type,enabled", "id": f"eq.{device['check_profile_id']}", "limit": "1"})
                    if profiles and profiles[0].get("enabled", True):
                        profile = profiles[0]
                interval = int(profile.get("interval_seconds") or device.get("interval_seconds") or INTERVAL)
                last = device.get("last_checked_at")
                if last:
                    try:
                        elapsed = (now - datetime.fromisoformat(last.replace("Z", "+00:00"))).total_seconds()
                        if elapsed < interval:
                            continue
                    except (ValueError, TypeError):
                        pass
                try:
                    result = await asyncio.to_thread(check_target, device.get("check_type") or "ping", device["host"], profile)
                except ValueError as exc:
                    result = {"success": False, "latency_ms": None, "packet_loss": 100, "error": str(exc)}
                checked = datetime.now(timezone.utc).isoformat()
                await sb_request("POST", "ping_results", body={"device_id": device["id"], "checked_at": checked, **result, "source": "render"})
                await sb_request("PATCH", "devices", params={"id": f"eq.{device['id']}"}, body={"last_checked_at": checked, "current_status": "up" if result["success"] else "down", "current_latency_ms": result["latency_ms"], "current_packet_loss": result["packet_loss"]})
                await update_incident_state(device["id"], result["success"], checked)
            last_scheduler_run = now.isoformat()
        except Exception as exc:  # keep the scheduler alive; do not leak secrets
            print(f"NetPulse scheduler error: {type(exc).__name__}: {exc}")
        await asyncio.sleep(min(INTERVAL, 2))


def render_prometheus_metrics(definitions: list[dict[str, Any]], samples: list[dict[str, Any]], device_count: int = 0, active_incidents: int = 0) -> str:
    """Render registered samples as Prometheus text exposition format."""
    lines = [ "# HELP netpulse_monitored_devices Number of monitored devices.", "# TYPE netpulse_monitored_devices gauge", f"netpulse_monitored_devices {int(device_count)}",
              "# HELP netpulse_active_incidents Number of open or acknowledged incidents.", "# TYPE netpulse_active_incidents gauge", f"netpulse_active_incidents {int(active_incidents)}" ]
    by_id = {row["id"]: row for row in definitions if row.get("id") and row.get("metric_key")}
    emitted: set[str] = set()
    for sample in samples:
        definition = by_id.get(sample.get("metric_id"))
        if not definition:
            continue
        key = re.sub(r"[^a-zA-Z0-9_:]", "_", definition["metric_key"])
        if not key or not re.match(r"^[a-zA-Z_:]", key):
            continue
        if key not in emitted:
            help_text = str(definition.get("description") or definition.get("display_name") or key).replace("\\", "\\\\").replace("\n", " ")
            metric_type = definition.get("metric_type") if definition.get("metric_type") in {"counter", "gauge"} else "gauge"
            lines.extend([f"# HELP {key} {help_text}", f"# TYPE {key} {metric_type}"])
            emitted.add(key)
        labels = sample.get("device_id")
        suffix = f'{{device_id="{labels}"}}' if labels else ""
        try:
            value = float(sample["value"])
        except (KeyError, TypeError, ValueError):
            continue
        lines.append(f"{key}{suffix} {value:g}")
    return "\n".join(lines) + "\n"


@app.get("/metrics", response_class=PlainTextResponse)
async def prometheus_metrics(_=Depends(authorize_metrics)):
    definitions = await sb_request("GET", "metric_catalog", params={"select": "id,metric_key,display_name,description,metric_type", "enabled": "eq.true", "limit": "500"})
    samples = await sb_request("GET", "metric_samples", params={"select": "metric_id,device_id,value,sampled_at", "order": "sampled_at.desc", "limit": "1000"})
    devices = await sb_request("GET", "devices", params={"select": "id", "limit": "10000"})
    incidents = await sb_request("GET", "incidents", params={"select": "id", "status": "in.(open,acknowledged)", "limit": "10000"})
    body = render_prometheus_metrics(definitions or [], samples or [], len(devices or []), len(incidents or []))
    return PlainTextResponse(body, media_type="text/plain; version=0.0.4; charset=utf-8")


# PDF-compatible API routes. All management/report routes require X-Worker-Token.
@app.get("/api/endpoints")
async def list_endpoints(_=Depends(authorize)):
    devices=await sb_request("GET","devices",params={"select":"id,name,host,check_type,interval_seconds,enabled,current_status,current_latency_ms,last_checked_at","order":"name.asc"})
    since=(datetime.now(timezone.utc)-timedelta(hours=24)).isoformat()
    results=await sb_request("GET","ping_results",params={"select":"device_id,success","checked_at":f"gte.{since}","limit":"10000"})
    incidents=await sb_request("GET","incidents",params={"select":"device_id,status","status":"in.(open,acknowledged)","limit":"1000"})
    grouped:dict[str,list[bool]]={}
    for row in results or []: grouped.setdefault(row["device_id"],[]).append(bool(row["success"]))
    active={r["device_id"] for r in incidents or []}
    return [{"id":d["id"],"name":d["name"],"kind":d.get("check_type") or "ping","target":d["host"],"interval":d.get("interval_seconds") or INTERVAL,"enabled":d["enabled"],"status":"down" if d["id"] in active else d.get("current_status","unknown"),"last_ms":d.get("current_latency_ms"),"last_seen":d.get("last_checked_at"),"uptime_24h":round(100*sum(grouped.get(d["id"],[]))/len(grouped[d["id"]]),2) if grouped.get(d["id"]) else None} for d in devices or []]

@app.post("/api/endpoints",status_code=201)
async def add_endpoint(endpoint:EndpointIn,_=Depends(authorize)):
    kind=endpoint.kind.lower().strip(); target=endpoint.target.strip()
    if not 2 <= endpoint.interval <= 3600: raise HTTPException(400,detail="interval must be between 2 and 3600 seconds")
    if kind not in {"http","tcp","dns","ping"}: raise HTTPException(400,detail="kind must be http, tcp, dns or ping")
    try:
        if kind=="http":
            parsed=urlparse(target)
            if parsed.scheme not in {"http","https"} or not parsed.hostname: raise ValueError("HTTP target must be a valid http:// or https:// URL.")
            validate_public_target(parsed.hostname)
        elif kind=="tcp":
            if target.count(":")!=1: raise ValueError("TCP target must be hostname:port.")
            host,port=target.rsplit(":",1)
            if not 1<=int(port)<=65535: raise ValueError("TCP port must be between 1 and 65535.")
            validate_public_target(host)
        else: validate_public_target(target)
    except (ValueError,TypeError) as exc: raise HTTPException(400,detail=str(exc)) from exc
    rows=await sb_request("POST","devices",body={"name":endpoint.name.strip(),"host":target,"target_type":"public","check_type":kind,"interval_seconds":endpoint.interval,"enabled":True})
    return {"id":rows[0]["id"] if rows else None}

@app.delete("/api/endpoints/{endpoint_id}")
async def delete_endpoint(endpoint_id:str,_=Depends(authorize)):
    await sb_request("DELETE","devices",params={"id":f"eq.{endpoint_id}"})
    return {"deleted":endpoint_id}

@app.get("/api/endpoints/{endpoint_id}/history")
async def endpoint_history(endpoint_id:str,limit:int=60,_=Depends(authorize)):
    limit=max(1,min(500,limit))
    rows=await sb_request("GET","ping_results",params={"select":"checked_at,success,latency_ms,error","device_id":f"eq.{endpoint_id}","order":"checked_at.desc","limit":str(limit)})
    return [{"ts":datetime.fromisoformat(r["checked_at"].replace("Z","+00:00")).timestamp(),"ok":r["success"],"ms":r.get("latency_ms"),"error":r.get("error")} for r in reversed(rows or [])]

@app.get("/api/incidents")
async def list_incidents(_=Depends(authorize)):
    rows=await sb_request("GET","incidents",params={"select":"id,device_id,title,started_at,resolved_at,status,acknowledged_at","order":"started_at.desc","limit":"50"})
    output=[]
    for row in rows or []:
        d=await sb_request("GET","devices",params={"select":"name","id":f"eq.{row['device_id']}","limit":"1"})
        output.append({**row,"name":d[0]["name"] if d else "Unknown device","started":datetime.fromisoformat(row["started_at"].replace("Z","+00:00")).timestamp(),"ended":datetime.fromisoformat(row["resolved_at"].replace("Z","+00:00")).timestamp() if row.get("resolved_at") else None,"acked":bool(row.get("acknowledged_at"))})
    return output

@app.post("/api/incidents/{incident_id}/ack")
async def acknowledge_incident(incident_id:str,_=Depends(authorize)):
    now=datetime.now(timezone.utc).isoformat()
    rows=await sb_request("PATCH","incidents",params={"id":f"eq.{incident_id}","status":"eq.open"},body={"status":"acknowledged","acknowledged_at":now})
    if not rows: raise HTTPException(404,detail="Open incident not found.")
    return {"acked":incident_id}

@app.get("/api/report.csv")
async def availability_report(_=Depends(authorize)):
    since=(datetime.now(timezone.utc)-timedelta(hours=24)).isoformat()
    rows=await sb_request("GET","ping_results",params={"select":"device_id,checked_at,success,latency_ms,packet_loss,error","checked_at":f"gte.{since}","order":"checked_at.asc","limit":"10000"})
    ids=list({r["device_id"] for r in rows or []}); names={}
    for did in ids:
        d=await sb_request("GET","devices",params={"select":"name,host,check_type","id":f"eq.{did}","limit":"1"})
        if d: names[did]=d[0]
    stream=StringIO(); writer=csv.writer(stream)
    writer.writerow(["checked_at","device","target","protocol","success","latency_ms","packet_loss_percent","error"])
    for r in rows or []:
        d=names.get(r["device_id"],{})
        writer.writerow([r["checked_at"],d.get("name",r["device_id"]),d.get("host",""),d.get("check_type","ping"),r["success"],r.get("latency_ms"),r.get("packet_loss"),r.get("error") or ""])
    from fastapi.responses import Response
    return Response(stream.getvalue(),media_type="text/csv",headers={"Content-Disposition":'attachment; filename="netpulse-availability-24h.csv"'})

@app.post("/api/agent-health")
async def agent_health(metrics:AgentHealth,authorization:str|None=Header(default=None)):
    await authorize_agent(metrics.agent_id,authorization)
    captured=(metrics.captured_at or datetime.now(timezone.utc)).isoformat()
    await sb_request("PATCH","monitoring_agents",params={"id":f"eq.{metrics.agent_id}"},body={"status":"online","last_seen_at":captured,"hostname":metrics.hostname,"platform":metrics.platform,"cpu_percent":metrics.cpu_percent,"memory_percent":metrics.memory_percent,"disk_percent":metrics.disk_percent,"network_sent_bytes":metrics.network_sent_bytes,"network_recv_bytes":metrics.network_recv_bytes,"health_updated_at":captured})
    # Persist host telemetry only for metric definitions that an administrator has registered.
    metric_values = {
        "host.cpu.percent": metrics.cpu_percent,
        "host.memory.percent": metrics.memory_percent,
        "host.disk.percent": metrics.disk_percent,
        "host.network.sent_bytes": metrics.network_sent_bytes,
        "host.network.received_bytes": metrics.network_recv_bytes,
    }
    definitions = await sb_request("GET", "metric_catalog", params={"select": "id,metric_key", "enabled": "eq.true", "limit": "500"})
    by_key = {row["metric_key"]: row["id"] for row in definitions or []}
    samples = [{"metric_id": by_key[key], "agent_id": metrics.agent_id, "sampled_at": captured, "value": value, "source": "agent"}
               for key, value in metric_values.items() if key in by_key]
    if samples:
        await sb_request("POST", "metric_samples", body=samples)
    return {"accepted":True,"captured_at":captured,"metrics_persisted":len(samples)}

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("worker:app", host="0.0.0.0", port=PORT)
