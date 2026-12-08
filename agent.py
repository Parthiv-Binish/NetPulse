"""NetPulse local agent for authorized private LAN targets.

Install on a host inside the monitored network. It checks only devices explicitly
assigned to its agent ID and reports results outbound over HTTPS.
"""
from __future__ import annotations
import ipaddress, os, platform, re, socket, subprocess, time
from datetime import datetime, timezone
from urllib.parse import urlparse
import httpx
import dns.resolver
import psutil

API_URL = os.getenv("NETPULSE_API_URL", "").rstrip("/")
AGENT_ID = os.getenv("NETPULSE_AGENT_ID", "")
AGENT_TOKEN = os.getenv("NETPULSE_AGENT_TOKEN", "")
POLL_SECONDS = max(1, int(os.getenv("NETPULSE_POLL_SECONDS", "30")))

def validate_private_target(host: str) -> str:
    host = host.strip().rstrip(".")
    if not host or any(c in host for c in "/\\@?#"):
        raise ValueError("Invalid target.")
    try:
        ip = ipaddress.ip_address(host)
        if not (ip.is_private and not ip.is_loopback and not ip.is_link_local and not ip.is_multicast):
            raise ValueError("Agent accepts private unicast IP addresses only.")
        return str(ip)
    except ValueError as exc:
        if "private unicast" in str(exc):
            raise
    if not re.fullmatch(r"(?=.{1,253}$)(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)(?:\.(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?))*", host):
        raise ValueError("Invalid hostname.")
    addresses = {r[4][0] for r in socket.getaddrinfo(host, None, type=socket.SOCK_STREAM)}
    if not addresses or any((lambda ip: not ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_multicast or ip.is_unspecified)(ipaddress.ip_address(a)) for a in addresses):
        raise ValueError("Private hostnames must resolve only to private addresses.")
    return host

def do_ping(host: str, timeout: int = 2) -> dict:
    host = validate_private_target(host)
    timeout = max(1, min(5, int(timeout)))
    windows = platform.system().lower() == "windows"
    cmd = ["ping", "-n", "3", "-w", str(timeout * 1000), host] if windows else ["ping", "-n", "-c", "3", "-W", str(timeout), host]
    try:
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=max(5, timeout * 3 + 3), check=False)
    except (FileNotFoundError, subprocess.TimeoutExpired) as exc:
        return {"success": False, "latency_ms": None, "packet_loss": 100, "error": type(exc).__name__}
    out = proc.stdout + "\n" + proc.stderr
    avg = re.search(r"(?:rtt|round-trip).*?=\s*[\d.]+/([\d.]+)/[\d.]+", out, re.I)
    if not avg:
        avg = re.search(r"Average =\s*(\d+)ms", out, re.I)
    loss = re.search(r"(\d+(?:\.\d+)?)%\s*packet loss", out, re.I)
    success = proc.returncode == 0 and avg is not None
    return {"success": success, "latency_ms": float(avg.group(1)) if success else None, "packet_loss": int(round(float(loss.group(1)))) if loss else (0 if success else 100), "error": None if success else "No ICMP echo reply"}

def do_check(check_type: str, target: str, profile: dict | None = None) -> dict:
    """Run a protocol check from the agent's authorized private network."""
    started = time.perf_counter()
    try:
        profile = profile or {}
        kind = (profile.get("protocol") or check_type or "ping").lower()
        timeout = max(1, min(60, int(profile.get("timeout_seconds") or 3)))
        if kind == "ping":
            return do_ping(target, timeout=min(5, timeout))
        if kind == "dns":
            host = validate_private_target(target)
            record_type = (profile.get("dns_record_type") or "A").upper()
            if record_type not in {"A", "AAAA", "CNAME", "MX", "TXT", "NS"}:
                raise ValueError("Unsupported DNS record type in check profile.")
            resolver = dns.resolver.Resolver(configure=True)
            resolver.resolve(host, record_type, lifetime=timeout)
        elif kind == "tcp":
            if target.count(":") != 1:
                raise ValueError("TCP target must be hostname:port.")
            host, raw_port = target.rsplit(":", 1)
            port = int(raw_port)
            if not 1 <= port <= 65535:
                raise ValueError("TCP port must be between 1 and 65535.")
            host = validate_private_target(host)
            with socket.create_connection((host, port), timeout=timeout):
                pass
        elif kind == "http":
            parsed = urlparse(target)
            if parsed.scheme not in {"http", "https"} or not parsed.hostname or parsed.username or parsed.password:
                raise ValueError("HTTP target must be a valid http:// or https:// URL.")
            validate_private_target(parsed.hostname)
            method = (profile.get("request_method") or "GET").upper()
            if method not in {"GET", "HEAD", "POST"}:
                raise ValueError("Unsupported HTTP method in check profile.")
            response = httpx.request(method, target, timeout=timeout, follow_redirects=False)
            low = int(profile.get("expected_status_min") or 200)
            high = int(profile.get("expected_status_max") or 399)
            if not low <= response.status_code <= high:
                raise RuntimeError(f"HTTP {response.status_code}; expected {low}-{high}")
        else:
            raise ValueError("Check type must be ping, http, tcp, or dns.")
        return {"success": True, "latency_ms": round((time.perf_counter()-started)*1000, 2), "packet_loss": 0, "error": None}
    except Exception as exc:
        return {"success": False, "latency_ms": None, "packet_loss": 100, "error": str(exc)[:180]}

def main():
    if not API_URL or not AGENT_ID or not AGENT_TOKEN:
        raise SystemExit("Set NETPULSE_API_URL, NETPULSE_AGENT_ID, and NETPULSE_AGENT_TOKEN.")
    print(f"NetPulse agent {AGENT_ID} starting; interval={POLL_SECONDS}s")
    headers = {"Authorization": f"Bearer {AGENT_TOKEN}", "X-Agent-ID": AGENT_ID}
    with httpx.Client(timeout=15) as client:
        while True:
            started = time.monotonic()
            try:
                # Endpoint is intentionally explicit; server-side agent task leasing must be enabled before production use.
                counters = psutil.net_io_counters()
                health = {"agent_id":AGENT_ID,"hostname":platform.node(),"platform":platform.platform(),
                    "cpu_percent":psutil.cpu_percent(interval=0.1),"memory_percent":psutil.virtual_memory().percent,
                    "disk_percent":psutil.disk_usage(os.path.abspath(os.sep)).percent,
                    "network_sent_bytes":int(counters.bytes_sent),"network_recv_bytes":int(counters.bytes_recv),
                    "captured_at":datetime.now(timezone.utc).isoformat()}
                client.post(f"{API_URL}/api/agent-health",headers=headers,json=health).raise_for_status()
                response = client.get(f"{API_URL}/api/agents/{AGENT_ID}/tasks", headers=headers)
                if response.status_code == 404:
                    print("Agent task endpoint is not configured yet; see deployment docs.")
                else:
                    response.raise_for_status()
                    for task in response.json().get("tasks", []):
                        try:
                            result = do_check(task.get("check_type") or "ping", task["host"], task.get("profile"))
                        except (ValueError, socket.gaierror) as exc:
                            result = {"success": False, "latency_ms": None, "packet_loss": 100, "error": str(exc)}
                        client.post(f"{API_URL}/api/agent-results", headers=headers, json={"agent_id": AGENT_ID, "device_id": task["device_id"], "job_id": task.get("job_id"), **result, "checked_at": datetime.now(timezone.utc).isoformat()}).raise_for_status()
            except Exception as exc:
                print(f"Agent cycle failed: {type(exc).__name__}: {exc}")
            time.sleep(max(1, POLL_SECONDS - (time.monotonic() - started)))

if __name__ == "__main__":
    main()
