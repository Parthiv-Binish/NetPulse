import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import worker
from pydantic import ValidationError


class PublicTargetValidationTests(unittest.TestCase):
    def test_global_ip_is_accepted(self):
        self.assertEqual(worker.validate_public_target("1.1.1.1"), "1.1.1.1")

    def test_private_ip_is_rejected(self):
        with self.assertRaises(ValueError):
            worker.validate_public_target("192.168.1.1")

    def test_loopback_is_rejected(self):
        with self.assertRaises(ValueError):
            worker.validate_public_target("127.0.0.1")

    def test_url_syntax_is_rejected(self):
        with self.assertRaises(ValueError):
            worker.validate_public_target("http://1.1.1.1/path")


class IcmpResultTests(unittest.TestCase):
    @patch("worker.icmp_ping")
    def test_success_maps_latency_and_packet_loss(self, mocked_ping):
        mocked_ping.return_value = SimpleNamespace(
            is_alive=True, packets_received=3, packet_loss=0, avg_rtt=12.345
        )
        result = worker.ping("1.1.1.1", attempts=3, timeout=2)
        self.assertEqual(result, {
            "success": True, "latency_ms": 12.35, "packet_loss": 0, "error": None
        })
        self.assertFalse(mocked_ping.call_args.kwargs["privileged"])

    @patch("worker.icmp_ping")
    def test_no_reply_is_down_with_full_loss(self, mocked_ping):
        mocked_ping.return_value = SimpleNamespace(
            is_alive=False, packets_received=0, packet_loss=100, avg_rtt=0
        )
        result = worker.ping("1.1.1.1", attempts=3, timeout=2)
        self.assertFalse(result["success"])
        self.assertIsNone(result["latency_ms"])
        self.assertEqual(result["packet_loss"], 100)


class EndpointInputValidationTests(unittest.TestCase):
    def test_interval_two_seconds_is_accepted(self):
        value=worker.EndpointIn(name="local",kind="http",target="https://example.com",interval=2)
        self.assertEqual(value.interval,2)

    def test_agent_health_rejects_cpu_over_100(self):
        with self.assertRaises(ValidationError):
            worker.AgentHealth(agent_id="agent",hostname="host",platform="Linux",cpu_percent=101,memory_percent=20,disk_percent=20,network_sent_bytes=1,network_recv_bytes=1)

class EndpointRouteValidationTests(unittest.IsolatedAsyncioTestCase):
    async def test_interval_one_second_returns_http_400(self):
        endpoint = worker.EndpointIn(name="local", kind="http", target="https://example.com", interval=1)
        with self.assertRaises(worker.HTTPException) as raised:
            await worker.add_endpoint(endpoint, _=None)
        self.assertEqual(raised.exception.status_code, 400)

    async def test_unknown_kind_returns_http_400(self):
        endpoint = worker.EndpointIn(name="local", kind="smtp", target="mail.example.com", interval=60)
        with self.assertRaises(worker.HTTPException) as raised:
            await worker.add_endpoint(endpoint, _=None)
        self.assertEqual(raised.exception.status_code, 400)


class PrometheusExportTests(unittest.TestCase):
    def test_registered_samples_render_in_prometheus_text_format(self):
        output = worker.render_prometheus_metrics(
            [{"id": "metric-1", "metric_key": "host.cpu.percent", "display_name": "CPU", "metric_type": "gauge"}],
            [{"metric_id": "metric-1", "device_id": "device-1", "value": 42.5}],
            device_count=2,
            active_incidents=1,
        )
        self.assertIn("netpulse_monitored_devices 2", output)
        self.assertIn("netpulse_active_incidents 1", output)
        self.assertIn("# TYPE host_cpu_percent gauge", output)
        self.assertIn('host_cpu_percent{device_id="device-1"} 42.5', output)

class AgentResultValidationTests(unittest.TestCase):
    def test_negative_latency_is_rejected(self):
        with self.assertRaises(ValidationError):
            worker.AgentResult(
                agent_id="agent-1",
                device_id="device-1",
                success=True,
                latency_ms=-1,
                packet_loss=0,
            )

    def test_nonnegative_latency_is_accepted(self):
        result = worker.AgentResult(
            agent_id="agent-1",
            device_id="device-1",
            success=True,
            latency_ms=12.5,
            packet_loss=0,
        )
        self.assertEqual(result.latency_ms, 12.5)


class MultiProtocolCheckTests(unittest.TestCase):
    def test_unknown_protocol_is_rejected(self):
        result = worker.check_target("smtp", "mail.example.com")
        self.assertFalse(result["success"])
        self.assertIn("Check type", result["error"])

    def test_http_rejects_non_http_scheme(self):
        result = worker.check_target("http", "file:///etc/passwd")
        self.assertFalse(result["success"])
        self.assertIn("HTTP target", result["error"])

    def test_tcp_rejects_invalid_port(self):
        result = worker.check_target("tcp", "1.1.1.1:70000")
        self.assertFalse(result["success"])
        self.assertIn("port", result["error"])

    @patch("worker.dns.resolver.Resolver")
    @patch("worker.validate_public_target", return_value="example.com")
    def test_dns_lookup_success(self, validate_host, resolver_cls):
        result = worker.check_target("dns", "example.com", {"protocol": "dns", "dns_record_type": "AAAA", "timeout_seconds": 5})
        self.assertTrue(result["success"])
        self.assertEqual(result["packet_loss"], 0)
        resolver_cls.return_value.resolve.assert_called_once_with("example.com", "AAAA", lifetime=5)


class HttpCheckTests(unittest.TestCase):
    @patch("worker.httpx.Client")
    @patch("worker.validate_public_target")
    def test_http_2xx_is_success(self, validate_host, client_cls):
        response = SimpleNamespace(status_code=204)
        client = client_cls.return_value.__enter__.return_value
        client.request.return_value = response
        result = worker.check_target("http", "https://example.com/health")
        self.assertTrue(result["success"])
        validate_host.assert_called_once_with("example.com")
        client.request.assert_called_once_with("GET", "https://example.com/health")

    @patch("worker.httpx.Client")
    @patch("worker.validate_public_target")
    def test_http_5xx_is_failure(self, validate_host, client_cls):
        response = SimpleNamespace(status_code=503)
        client_cls.return_value.__enter__.return_value.request.return_value = response
        result = worker.check_target("http", "https://example.com/health")
        self.assertFalse(result["success"])
        self.assertIn("HTTP 503", result["error"])

    @patch("worker.httpx.Client")
    @patch("worker.validate_public_target")
    def test_http_profile_controls_method_and_expected_status(self, validate_host, client_cls):
        client = client_cls.return_value.__enter__.return_value
        client.request.return_value = SimpleNamespace(status_code=204)
        result = worker.check_target("http", "https://example.com/health", {
            "protocol": "http", "timeout_seconds": 9, "request_method": "HEAD",
            "expected_status_min": 200, "expected_status_max": 204
        })
        self.assertTrue(result["success"])
        client.request.assert_called_once_with("HEAD", "https://example.com/health")

    @patch("worker.httpx.Client")
    @patch("worker.validate_public_target")
    def test_http_profile_rejects_status_outside_configured_range(self, validate_host, client_cls):
        client_cls.return_value.__enter__.return_value.request.return_value = SimpleNamespace(status_code=503)
        result = worker.check_target("http", "https://example.com/health", {
            "protocol": "http", "expected_status_min": 200, "expected_status_max": 299
        })
        self.assertFalse(result["success"])
        self.assertIn("expected 200-299", result["error"])

    def test_http_embedded_credentials_rejected(self):
        result = worker.check_target("http", "https://user:pass@example.com/")
        self.assertFalse(result["success"])
        self.assertIn("valid http", result["error"].lower())


class TcpCheckTests(unittest.TestCase):
    @patch("worker.socket.create_connection")
    @patch("worker.validate_public_target", return_value="example.com")
    def test_tcp_success(self, validate_host, connect):
        connect.return_value.__enter__.return_value = None
        result = worker.check_target("tcp", "example.com:443")
        self.assertTrue(result["success"])
        connect.assert_called_once()
        validate_host.assert_called_once_with("example.com")

    def test_tcp_rejects_malformed_target(self):
        result = worker.check_target("tcp", "example.com")
        self.assertFalse(result["success"])
        self.assertIn("hostname:port", result["error"])


class DnsCheckTests(unittest.TestCase):
    @patch("worker.dns.resolver.Resolver")
    @patch("worker.validate_public_target", return_value="example.com")
    def test_dns_lookup_failure_is_down(self, validate_host, resolver_cls):
        resolver_cls.return_value.resolve.side_effect = OSError("name resolution failed")
        result = worker.check_target("dns", "example.com")
        self.assertFalse(result["success"])
        self.assertIn("name resolution failed", result["error"])




class MaintenanceWindowTests(unittest.IsolatedAsyncioTestCase):
    @patch("worker.sb_request", new_callable=AsyncMock)
    async def test_device_or_location_window_is_active(self, request):
        request.side_effect = [
            [{"location_id": "location-1"}],
            [{"id": "window-1"}],
        ]
        active = await worker.is_in_maintenance(
            "device-1", "2026-12-08T10:00:00+00:00"
        )
        self.assertTrue(active)
        self.assertEqual(request.await_count, 2)
        self.assertIn("device_id.eq.device-1,location_id.eq.location-1",
                      request.await_args_list[1].kwargs["params"]["or"])

    @patch("worker.sb_request", new_callable=AsyncMock)
    async def test_no_active_window_returns_false(self, request):
        request.side_effect = [
            [{"location_id": None}],
            [],
        ]
        active = await worker.is_in_maintenance(
            "device-1", "2026-12-08T10:00:00+00:00"
        )
        self.assertFalse(active)


if __name__ == "__main__":
    unittest.main()
