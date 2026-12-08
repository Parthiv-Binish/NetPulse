import unittest
from types import SimpleNamespace
from unittest.mock import patch
import agent

class PrivateTargetValidationTests(unittest.TestCase):
    def test_private_ip_allowed(self):
        self.assertEqual(agent.validate_private_target('10.10.2.15'), '10.10.2.15')

    def test_public_ip_rejected(self):
        with self.assertRaises(ValueError):
            agent.validate_private_target('1.1.1.1')

    def test_loopback_rejected(self):
        with self.assertRaises(ValueError):
            agent.validate_private_target('127.0.0.1')

    def test_url_syntax_rejected(self):
        with self.assertRaises(ValueError):
            agent.validate_private_target('http://10.0.0.1/path')


class PrivateProfileCheckTests(unittest.TestCase):
    @patch("agent.httpx.request")
    @patch("agent.validate_private_target")
    def test_http_profile_controls_method_and_status(self, validate_host, request):
        request.return_value = SimpleNamespace(status_code=204)
        result = agent.do_check("http", "http://10.0.0.5/health", {
            "protocol": "http", "timeout_seconds": 8, "request_method": "HEAD",
            "expected_status_min": 200, "expected_status_max": 204
        })
        self.assertTrue(result["success"])
        request.assert_called_once_with("HEAD", "http://10.0.0.5/health", timeout=8, follow_redirects=False)

    @patch("agent.httpx.request")
    @patch("agent.validate_private_target")
    def test_http_profile_rejects_status_outside_range(self, validate_host, request):
        request.return_value = SimpleNamespace(status_code=503)
        result = agent.do_check("http", "http://10.0.0.5/health", {
            "protocol": "http", "expected_status_min": 200, "expected_status_max": 299
        })
        self.assertFalse(result["success"])
        self.assertIn("expected 200-299", result["error"])

if __name__ == '__main__':
    unittest.main()
