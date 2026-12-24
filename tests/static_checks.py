"""Offline artifact and source checks only. Transform execution is tested separately."""
import json
from pathlib import Path
import re
import unittest
from zipfile import ZipFile

import yaml


ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "src"
LIMITS = {"full": 12, "half_horizontal": 6, "half_vertical": 6, "quadrant": 3}
LAYOUTS = [f"{name}.liquid" for name in ["shared", *LIMITS]]


def fixture(name):
    return json.loads((ROOT / "tests/fixtures" / f"{name}.json").read_text(encoding="utf-8"))


class StaticChecks(unittest.TestCase):
    def test_archives_match_sources_and_import_shape(self):
        paths = {"PROVENANCE.md", "src/settings.yml", *(f"src/{name}" for name in LAYOUTS)}
        for variant in ("mock", "js"):
            path = ROOT / "dist" / f"stock-price-{variant}.zip"
            self.assertLess(path.stat().st_size, 10 * 1024 * 1024)
            with ZipFile(path) as archive:
                self.assertIsNone(archive.testzip())
                expected = paths | ({"src/transform.js"} if variant == "js" else set())
                self.assertCountEqual(archive.namelist(), expected)
                settings = yaml.safe_load(archive.read("src/settings.yml"))
                self.assertEqual(settings["strategy"], "static")
                self.assertNotIn("id", settings)
                self.assertNotIn("polling_url", settings)
                for entry in expected:
                    if variant == "mock" and entry == "src/settings.yml":
                        continue
                    self.assertEqual(archive.read(entry), (ROOT / entry).read_bytes(), entry)
                data = json.loads(settings["static_data"])
                if variant == "mock":
                    self.assertEqual(set(settings), {"name", "strategy", "refresh_interval", "static_data"})
                    self.assertIn("MOCK", settings["name"])
                    self.assertEqual(data, fixture("mock"))
                    self.assertIs(data["demo"], True)
                else:
                    self.assertEqual(data["tickers"], [])
                    self.assertEqual(settings["serverless_language"], "node")
                    self.assertLessEqual(len(archive.read("src/transform.js")), 200000)

    def test_configuration_and_input_contract(self):
        config = yaml.safe_load((SRC / "settings.yml").read_text(encoding="utf-8"))
        fields = {f["keyname"]: f for f in config["custom_fields"]}
        defaults = {k: f["default"] for k, f in fields.items() if "default" in f}
        self.assertEqual(defaults, fixture("input")["trmnl"]["plugin_settings"]["custom_fields_values"])
        self.assertEqual(defaults["source"], "demo")
        self.assertEqual(defaults["stock_requests"], "batch")
        self.assertEqual(defaults["extended_hours"], "no")
        self.assertEqual([next(iter(o.values())) for o in fields["extended_hours"]["options"]], ["no", "yes"])
        self.assertCountEqual(fields["currency"]["options"], "USD EUR CAD CHF GBP KRW CNY JPY INR ZAR CLP".split())
        for key in ("marketdata_token", "currencyapi_key"):
            self.assertEqual(fields[key]["field_type"], "password")
            self.assertIs(fields[key]["optional"], True)
            self.assertNotIn("default", fields[key])

    def test_fixture_consistency(self):
        small, dense = fixture("mock"), fixture("mock-12")
        self.assertEqual(len(small["tickers"]), 4)
        self.assertEqual(small["tickers"], dense["tickers"][:4])
        self.assertEqual(len(dense["tickers"]), 12)
        for row in dense["tickers"]:
            if row["status"] == "ok":
                self.assertEqual(row["formatted_price"], f"${row['price']:,.2f}")
                self.assertRegex(row["change"], r"^(N/A|-?\d+\.\d{1,2}%)$")
            else:
                self.assertEqual(row["formatted_price"], "—")
                self.assertEqual(row["status"], "unsupported")
        for key, record in fixture("responses").items():
            self.assertIsInstance(record["status"], int)
            if key == "BROKEN":
                with self.assertRaises(json.JSONDecodeError):
                    json.loads(record["body"])
            else:
                self.assertIsInstance(json.loads(record["body"]), dict, key)

    def test_liquid_structure_and_escaping(self):
        for name in LAYOUTS:
            source = (SRC / name).read_text(encoding="utf-8")
            self.assertNotRegex(source, r'view--|<script|<img|https?://|url\(|<\?php')
            stack = []
            for tag in re.findall(r"{%\s*(\w+).*?%}", source, re.S):
                if tag in ("template", "for", "if", "unless"):
                    stack.append("end" + tag)
                elif tag.startswith("end"):
                    self.assertEqual(stack.pop(), tag, name)
            self.assertFalse(stack, name)
            for value in re.findall(r"{{(.*?)}}", source, re.S):
                self.assertTrue(value.strip().endswith("| escape"), value)
        shared = (SRC / "shared.liquid").read_text(encoding="utf-8")
        for text in ("template stock_panel", "grid-auto-flow: column", "MOCK DATA",
                     "for ticker in tickers limit: count", "Unsupported", "Unavailable",
                     "ticker.formatted_price", "ticker.name", "ticker.symbol", "ticker.change"):
            self.assertIn(text, shared)
        for name, limit in LIMITS.items():
            source = (SRC / f"{name}.liquid").read_text(encoding="utf-8")
            self.assertIn(f"tickers | size | at_most: {limit} %", source)
            self.assertIn("render 'stock_panel'", source)
            for arg in ("tickers", "count", "columns", "density", "currency", "demo", "generated_at", "message"):
                self.assertIn(arg + ": ", source)

if __name__ == "__main__":
    unittest.main(verbosity=2)
