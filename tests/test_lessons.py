"""Two independent teaching records per lesson. No museum requests in CI."""

import copy
import sys
from pathlib import Path
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import check_lessons as checks  # noqa: E402


class TestLessons(unittest.TestCase):
    def test_generated_gallery_matches_the_public_sources(self):
        works, pairs = checks.load()
        self.assertEqual(checks.BUNDLE.read_bytes(), checks.render(works, pairs).encode())
        self.assertTrue({"Iran", "India", "Taiwan", "Mexico"} <= {w["place"]["en"] for w in works})
        self.assertEqual(len({w["artist_qid"] for w in works}), len(works))

    def test_no_silent_substitution_or_licence_upgrade(self):
        works, pairs = checks.load()
        for key, value in [
            ("artist_qid", "Q"),
            ("death_year", 1956),
            ("rights", "CC0"),
            ("accessed", "2026-02-30"),
            ("source_url", "https://example.com/tracking"),
            ("rights_url", "https://www.tfam.museum/"),
            ("work_qid", works[0]["work_qid"]),
            ("medium", {"zh": "水彩"}),
            ("title", {"zh": "水彩", "en": "<img>"}),
        ]:
            invalid = copy.deepcopy(works)
            next(w for w in invalid if w["id"] == "alley")[key] = value
            with self.subTest(key=key), self.assertRaises(ValueError):
                checks.validate(invalid, pairs)
        invalid = copy.deepcopy(pairs)
        invalid[0]["sides"][0] = invalid[0]["sides"][1]
        with self.assertRaises(ValueError):
            checks.validate(works, invalid)
        with patch.object(checks, "get", return_value=""):
            with patch.object(checks, "claims", return_value={}):
                with self.assertRaisesRegex(ValueError, "collection"):
                    checks.verify(works[0])
