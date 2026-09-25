"""Standalone checks for the addon HTTP route compatibility boundary."""

import importlib.util
import unittest
from pathlib import Path


COMPAT_PATH = (
    Path(__file__).resolve().parents[1] / "route_compat.py"
)
SPEC = importlib.util.spec_from_file_location("openbeatz_route_compat", COMPAT_PATH)
COMPAT = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(COMPAT)


class JsonControllerRouteTypeTests(unittest.TestCase):
    def test_odoo_18_uses_legacy_json_route_name(self):
        self.assertEqual(COMPAT.json_controller_route_type(18), "json")

    def test_odoo_19_uses_jsonrpc_route_name(self):
        self.assertEqual(COMPAT.json_controller_route_type(19), "jsonrpc")

    def test_rejects_versions_outside_the_verified_controller_boundary(self):
        for major in (15, 16, 17, 20):
            with self.subTest(major=major), self.assertRaisesRegex(
                RuntimeError, "only mapped for Odoo 18 and 19"
            ):
                COMPAT.json_controller_route_type(major)


if __name__ == "__main__":
    unittest.main()
