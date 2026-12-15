import io
import json
import unittest
from urllib.error import HTTPError
from unittest.mock import MagicMock, patch

from scripts.pi_bench_bridge import post_bench_payload


class BenchTelemetryPostTests(unittest.TestCase):
    @patch("scripts.pi_bench_bridge.urllib.request.urlopen")
    def test_posts_json_with_bearer_token(self, urlopen):
        response = MagicMock()
        response.__enter__.return_value.read.return_value = b'{"success": true}'
        urlopen.return_value = response
        payload = {"nodeKey": "N1", "farmLevelCm": 32}

        result = post_bench_payload(
            "https://site.example/api/telemetry/bench",
            payload,
            "test-secret",
        )

        self.assertEqual(result, {"success": True})
        request = urlopen.call_args.args[0]
        self.assertEqual(request.full_url, "https://site.example/api/telemetry/bench")
        self.assertEqual(request.get_header("Authorization"), "Bearer test-secret")
        self.assertEqual(json.loads(request.data), payload)

    @patch("scripts.pi_bench_bridge.urllib.request.urlopen")
    def test_reports_http_rejection_without_raising(self, urlopen):
        error = HTTPError(
            "https://site.example/api/telemetry/bench",
            401,
            "Unauthorized",
            {},
            io.BytesIO(b'{"message":"Invalid telemetry credentials."}'),
        )
        urlopen.side_effect = error

        with patch("sys.stderr", new_callable=io.StringIO) as stderr:
            result = post_bench_payload(
                "https://site.example/api/telemetry/bench",
                {"nodeKey": "N1"},
                "test-secret",
            )

        self.assertIsNone(result)
        self.assertIn("HTTP 401", stderr.getvalue())


if __name__ == "__main__":
    unittest.main()
