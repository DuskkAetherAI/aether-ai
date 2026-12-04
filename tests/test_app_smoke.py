import unittest

import main


class ApplicationSmokeTests(unittest.TestCase):
    def test_required_routes_are_registered(self):
        routes = {route.path for route in main.app.routes}
        self.assertIn("/api/chat", routes)
        self.assertIn("/api/images/generate", routes)
        self.assertIn("/api/roleplay/personality", routes)
        self.assertIn("/api/roleplay/memories", routes)

    def test_image_provider_adapters_are_available(self):
        self.assertTrue(callable(main.generate_cloudflare_image))
        self.assertTrue(callable(main.generate_ai_horde_image))

    def test_provider_model_defaults_are_present(self):
        self.assertTrue(main.LLM_MODEL)
        self.assertTrue(main.LLM_FALLBACK1_MODEL)
        self.assertTrue(main.LLM_FALLBACK2_MODEL)


if __name__ == "__main__":
    unittest.main()
