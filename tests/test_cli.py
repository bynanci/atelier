"""Portable smoke tests previously embedded in validate.yml."""

from __future__ import annotations

import json
import subprocess
import sys
import unittest
from pathlib import Path
from xml.etree import ElementTree

ROOT = Path(__file__).resolve().parents[1]
SCRIPTS = ROOT / "skills" / "atelier" / "scripts"


def command(script, *args, ok=True):
    result = subprocess.run(
        [sys.executable, str(SCRIPTS / script), *args],
        text=True,
        capture_output=True,
        timeout=15,
        encoding="utf-8",
    )
    if (result.returncode == 0) != ok:
        raise AssertionError(f"{script} {args} returned {result.returncode}\n{result.stderr}")
    return result.stdout


class CommandTests(unittest.TestCase):
    def test_bilingual_and_search(self):
        for args in (
            ["--emotion", "solitude_distance", "--limit", "3", "--lang", "both"],
            ["--search", "林泉高致", "--lang", "both"],
            ["--search", "buon fresco", "--lang", "en"],
        ):
            with self.subTest(args=args):
                self.assertIn("### ", command("query_canon.py", *args))

    def test_material_exports(self):
        self.assertTrue(
            json.loads(
                command("tactile_paint.py", "--id", "xu-wei-miscellaneous-flowers-1575", "--format", "json")
            )
        )
        self.assertIn(
            "--", command("tactile_paint.py", "--id", "rembrandt-jewish-bride-1667", "--format", "css")
        )
        svg = command("tactile_paint.py", "--id", "tohaku-pine-trees-1595", "--format", "svg")
        self.assertTrue(ElementTree.fromstring(svg).tag.endswith("svg"))

    def test_design_tokens_and_credit(self):
        whistler = ["--id", "whistler-nocturne-battersea-1872"]
        caravaggio = ["--id", "caravaggio-calling-st-matthew-1600"]
        for artist in (whistler, caravaggio):
            self.assertIn(":root {", command("query_canon.py", *artist, "--format", "css"))
        for args in (
            whistler,
            [*whistler, "--dtcg-compat", "hex"],
            ["--emotion", "solitude_distance", "--limit", "3"],
        ):
            self.assertTrue(json.loads(command("query_canon.py", *args, "--format", "dtcg")))
        self.assertIn("@theme", command("query_canon.py", *caravaggio, "--format", "tailwind"))
        self.assertIn(
            "歲寒圖", command("query_canon.py", "--id", "kim-jeong-hui-sehando-1844", "--format", "citation")
        )
        command("query_canon.py", *whistler, "--format", "css", "--dtcg-compat", "hex", ok=False)


if __name__ == "__main__":
    unittest.main()
