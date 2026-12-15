import unittest
from unittest.mock import patch

from raspberry_pi.website_telemetry import WebsiteTelemetryPublisher


class WebsiteTelemetryConfigTests(unittest.TestCase):
    def test_requires_website_url_and_api_key(self):
        with self.assertRaisesRegex(ValueError, "website_url"):
            WebsiteTelemetryPublisher({})
        with self.assertRaisesRegex(ValueError, "website_api_key"):
            WebsiteTelemetryPublisher({"website_url": "https://site.example"})

    def test_rejects_plain_http_for_network_urls(self):
        with self.assertRaisesRegex(ValueError, "HTTPS"):
            WebsiteTelemetryPublisher(
                {
                    "website_url": "http://site.example",
                    "website_api_key": "test-secret",
                }
            )

    @patch("raspberry_pi.website_telemetry.threading.Thread")
    def test_starts_publisher_for_valid_node_and_https_url(self, thread):
        publisher = WebsiteTelemetryPublisher(
            {
                "website_url": "https://site.example",
                "website_api_key": "test-secret",
                "node_code": "JN-012",
            }
        )

        self.assertIsNotNone(publisher._thread)
        thread.return_value.start.assert_called_once_with()


if __name__ == "__main__":
    unittest.main()
