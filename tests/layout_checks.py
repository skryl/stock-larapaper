"""Exercise layout decisions with fixtures via a small Jinja translation.

This checks the project's specific expressions and branches. It cannot validate
LaraPaper's Liquid parser, framework CSS, browser layout or the UI.
"""
import json
import math
from pathlib import Path
import re
import unittest

from jinja2 import Environment, StrictUndefined

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "src"
DENSE = json.loads((ROOT / "tests/fixtures/mock-12.json").read_text())
ENV = Environment(undefined=StrictUndefined)
ENV.filters.update(size=len, at_most=min, at_least=max, plus=lambda a, b: a+b,
                   divided_by=lambda a, b: a/b, floor=math.floor, modulo=lambda a, b: a % b)


def layout(name):
    shared = (SRC / "shared.liquid").read_text()
    body = re.fullmatch(r"\s*{% template stock_panel %}(.*){% endtemplate %}\s*", shared, re.S)[1]
    src = (SRC / f"{name}.liquid").read_text()
    args = re.search(r"{% render 'stock_panel', (.*?)%}", src, re.S)[1]
    bindings = [pair.strip().split(": ") for pair in args.strip().split(",")]
    rendered = "{% with " + ", ".join(k+"="+v for k, v in bindings) + " %}" + body + "{% endwith %}"
    src = src[:src.index("{% render")] + rendered
    src = src.replace("{% assign ", "{% set ").replace("{% elsif ", "{% elif ")
    src = src.replace("{% unless ", "{% if not ").replace("endunless", "endif")
    src = src.replace("forloop.", "loop.").replace("!= blank", "!= ''")
    src = src.replace("in tickers limit: count", "in tickers[:count]")
    src = re.sub(r"\| (\w+): (\w+)", r"| \1(\2)", src)
    return ENV.from_string(src)


class LayoutChecks(unittest.TestCase):
    def test_all_counts(self):
        sizes = {
            "full": ["xxl", "xl", "l", "m", "s", "s"] + ["xs"] * 6,
            "half_horizontal": ["xl", "m", "xs", "xs", "xxs", "xxs"],
            "half_vertical": ["m", "m", "s", "xs", "xxs", "xxs"],
            "quadrant": ["m", "xs", "xxs"],
        }
        for name, densities in sizes.items():
            template = layout(name)
            for total in range(1, 13):
                with self.subTest(name=name, total=total):
                    visible = min(total, len(densities))
                    density = densities[visible-1]
                    columns = 2 if (name == "full" and visible >= 4) or (
                        name == "half_horizontal" and visible >= 2) else 1
                    rows = (visible+columns-1)//columns
                    html = template.render({**DENSE, "tickers": DENSE["tickers"][:total]})
                    self.assertIn(f"sp-book sp-{density}", html)
                    self.assertIn(f"--sp-cols: {columns}; --sp-rows: {rows}", html)
                    self.assertEqual(html.count('<div class="sp-card'), visible)
                    self.assertEqual(html.count("sp-card sp-rule"), visible-columns)
                    self.assertIn("MOCK DATA", html)
                    self.assertEqual(">Daily Change<" in html, density not in ("xs", "xxs"))
                    self.assertEqual(">Unsupported<" in html, visible == 12)
                    keys = re.findall(r'class="sp-identity">\s*<span class="sp-key">(.*?)</span>', html)
                    self.assertEqual(keys, [row["symbol"] for row in DENSE["tickers"][:visible]])

    def test_messages_and_escaping(self):
        for name in ["full", "half_horizontal", "half_vertical", "quadrant"]:
            template = layout(name)
            html = template.render({**DENSE, "tickers": [], "message": "Check <settings>"})
            self.assertIn("Check &lt;settings&gt;", html)
            self.assertNotIn('class="sp-card', html)
            stock = {**DENSE["tickers"][0], "name": "<Example & Co>"}
            html = template.render({**DENSE, "tickers": [stock], "demo": False, "generated_at": "12:00"})
            self.assertIn("&lt;Example &amp; Co&gt;", html)
            self.assertIn("Run 12:00 UTC", html)
            self.assertNotIn("MOCK DATA", html)
            html = template.render({**DENSE, "tickers": [{**stock, "status": "unavailable"}]})
            self.assertIn(">Unavailable<", html)
            self.assertNotIn(stock["formatted_price"], html)


if __name__ == "__main__":
    unittest.main(verbosity=2)
