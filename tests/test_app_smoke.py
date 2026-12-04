import base64
import unittest
from unittest.mock import AsyncMock, patch

import main


class FakeImageResponse:
    status_code = 200
    headers = {"content-type": "image/jpeg"}
    content = b"test-image-bytes"

    def json(self):
        return {"result": {"image": base64.b64encode(self.content).decode("ascii")}}


class FakeAsyncClient:
    last_request = None

    def __init__(self, *args, **kwargs):
        self.timeout = kwargs.get("timeout")

    async def __aenter__(self):
        return self

    async def __aexit__(self, exc_type, exc, traceback):
        return False

    async def post(self, url, *, headers, json):
        type(self).last_request = {"url": url, "headers": headers, "json": json}
        return FakeImageResponse()


class ApplicationSmokeTests(unittest.TestCase):
    def test_required_routes_are_registered(self):
        routes = {route.path for route in main.app.routes}
        self.assertIn("/api/chat", routes)
        self.assertIn("/api/images/generate", routes)
        self.assertIn("/api/roleplay/personality", routes)
        self.assertIn("/api/roleplay/memories", routes)

    def test_single_account_allowlist_requires_configuration(self):
        with patch.object(main, "AETHER_ALLOWED_EMAIL", ""):
            with self.assertRaises(main.HTTPException) as raised:
                main.ensure_allowed_email("user@example.com")
        self.assertEqual(raised.exception.status_code, 503)

    def test_single_account_allowlist_is_case_insensitive(self):
        with patch.object(main, "AETHER_ALLOWED_EMAIL", "owner@example.com"):
            main.ensure_allowed_email("Owner@Example.com")
            with self.assertRaises(main.HTTPException) as raised:
                main.ensure_allowed_email("other@example.com")
        self.assertEqual(raised.exception.status_code, 403)

    def test_provider_model_defaults_are_present(self):
        self.assertTrue(main.LLM_MODEL)
        self.assertTrue(main.LLM_FALLBACK1_MODEL)
        self.assertTrue(main.LLM_FALLBACK2_MODEL)


class ImageAdapterTests(unittest.IsolatedAsyncioTestCase):
    async def test_cloudflare_adapter_returns_image_data_url_and_maps_quality(self):
        with (
            patch.object(main, "CLOUDFLARE_ACCOUNT_ID", "test-account"),
            patch.object(main, "CLOUDFLARE_API_TOKEN", "test-token"),
            patch.object(main.httpx, "AsyncClient", FakeAsyncClient),
        ):
            result = await main.generate_cloudflare_image("A test image", "high")

        self.assertTrue(result["data_url"].startswith("data:image/jpeg;base64,"))
        self.assertEqual(FakeAsyncClient.last_request["json"]["steps"], 8)
        self.assertIn("/ai/run/", FakeAsyncClient.last_request["url"])


    async def test_image_route_reports_unconfigured_providers_as_503(self):
        with (
            patch.object(main, "authenticated_user", new=AsyncMock(return_value=("user-id", "token"))),
            patch.object(main, "CLOUDFLARE_ACCOUNT_ID", ""),
            patch.object(main, "CLOUDFLARE_API_TOKEN", ""),
            patch.object(main, "AI_HORDE_API_KEY", ""),
        ):
            with self.assertRaises(main.HTTPException) as raised:
                await main.generate_image(main.ImageGenerateRequest(prompt="A test image"), "Bearer token")
        self.assertEqual(raised.exception.status_code, 503)

    async def test_horde_adapter_requires_a_configured_key(self):
        with patch.object(main, "AI_HORDE_API_KEY", ""):
            with self.assertRaisesRegex(RuntimeError, "API key is not configured"):
                await main.generate_ai_horde_image("A test image", "1024x1024", "low")


if __name__ == "__main__":
    unittest.main()
