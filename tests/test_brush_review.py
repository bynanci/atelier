"""Synthetic mathematical controls only. No human or model responses here."""
import json
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import eval_brush_review as review  # noqa: E402


def fixture(observer, left_bias=False):
    rows = []
    for entry in review.packet("educator", observer):
        i = entry["item"]
        answer = "A" if left_bias or entry["left"] == (i % 2 == 0) else "B"
        row = {"answer": answer, "unclear": i == 0}
        if entry["arm"] == "cue":
            target = review.DESIGN["cues"][i if entry["left"] else i ^ 1]
            row["seen"] = {k: target[k] for k in ("count", "heavy", "stop")}
        rows.append(row)
    return dict(schema=review.DESIGN["schema"], group="educator", observer=observer, release=review.version(), rows=rows)


class BrushReview(unittest.TestCase):
    def test_predeclared_and_balanced(self):
        works = json.loads((ROOT / "skills/atelier/references/canon.json").read_text(encoding="utf-8"))
        sample = [w for w in works if w["id"] in review.DESIGN["works"]]
        self.assertEqual(len(sample), 12)
        self.assertEqual(sum(w["region"] == "east_asian" for w in sample), 6)
        self.assertEqual(len({w["physical_medium"]["medium_preset"] for w in sample}), 9)
        deck = review.packet("general", 1)
        self.assertEqual(len(deck), 64)
        for arm in review.ARMS:
            for block in (deck[:32], deck[32:]):
                trials = [r for r in block if r["arm"] == arm]
                self.assertEqual(len(trials), sum(r["left"] for r in trials) * 2)
        for i, row in enumerate(deck[:32]):
            self.assertIn({**row, "left": not row["left"]}, deck[32:])
            self.assertNotEqual(row["left"], review.packet("general", 2)[i]["left"])
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "forms"
            review.prepare(out)
            self.assertEqual(len(list(out.glob("*.html"))), 4)
            html = (out / "educator-1.html").read_text(encoding="utf-8")
            self.assertNotIn("/*PACKET*/", html)
            self.assertNotIn("<script src=", html)
            self.assertIn("connect-src 'none'", html)

    def test_kappa_and_left_bias(self):
        self.assertIsNone(review.agreement([(True, True)]*3))
        self.assertAlmostEqual(review.agreement([(True, False), (False, True)]), -1)
        sample = review.analyze([fixture(1), fixture(2)], repeats=100)["arms"]
        for arm in review.ARMS:
            metrics = sample[arm]["metrics"]
            self.assertEqual(metrics["target_choice"]["estimate"], 0.5)
            self.assertEqual(metrics["kappa_first"]["estimate"], 1)
            self.assertEqual(metrics["swap_agreement"]["estimate"], 1)
            self.assertEqual(sample[arm]["position"]["p_exact"], 1)
        self.assertEqual(sample["cue"]["metrics"]["stop"]["estimate"], 1)
        self.assertEqual(sample["cue"]["units"], 4)
        self.assertEqual(sample["press"]["metrics"]["detectable"]["n"], 48)
        bias = review.analyze([fixture(1, True), fixture(2, True)], repeats=100)["arms"]["phrase"]
        self.assertEqual(bias["metrics"]["swap_agreement"]["estimate"], 0)
        self.assertLess(bias["position"]["p_exact"], 0.001)

    def test_reject_mismatched_private_or_incomplete_data(self):
        for bad in ({"observer": 1}, {"group": "general"}, {"rows": []}, {"name": "extra"},
                    {"release": "unknown"}, {"group": "gpt"}):
            with self.assertRaises(ValueError):
                review.analyze([fixture(1), {**fixture(2), **bad}], repeats=10)
