import unittest
from types import SimpleNamespace
from unittest.mock import patch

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

    @patch("worker.socket.getaddrinfo")
    def test_dns_lookup_success(self, mocked_lookup):
        mocked_lookup.return_value = [(None, None, None, None, ("1.1.1.1", 0))]
        result = worker.check_target("dns", "1.1.1.1")
        self.assertTrue(result["success"])
        self.assertEqual(result["packet_loss"], 0)


if __name__ == "__main__":
    unittest.main()
