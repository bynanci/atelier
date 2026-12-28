"""The experiment describes images. An observer decides what the work says."""

from __future__ import annotations

import argparse
import base64
import copy
import io
import json
import random
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "scripts"), str(ROOT / "mcp")]
import eval_visual as ev  # noqa: E402
import visual_metrics as pixels  # noqa: E402
import atelier_mcp as mcp  # noqa: E402

try:
    from PIL import Image, PngImagePlugin
except ImportError:
    Image = None


class MatchedProtocol(unittest.TestCase):
    def test_full_factorial_and_single_change(self):
        prompts = [json.loads(row) for row in ev.frozen().splitlines()]
        self.assertEqual(len(prompts), 24)
        self.assertEqual(sum(t["arm"] == "control" for t in prompts[::2]), 6)
        for case in ev.cases():
            pair = {t["arm"]: t for t in prompts if t["id"] == case["id"]}
            base = pair["control"]["prompt"]
            treatment = pair["material"]["prompt"]
            self.assertIn(case["text"], base)
            self.assertIn(case["composition"], base)
            self.assertNotIn(case["work"], treatment)
            self.assertNotIn(case["preset"], treatment)
            self.assertNotIn("媒材", base)
            self.assertEqual(
                treatment, base + "\n媒材　" + ev.paint.material_brief(case["preset"], "zh", case["work"])
            )
            for arm, t in pair.items():
                self.assertEqual(t["prompt_sha256"], ev.digest(t["prompt"].encode()))
        self.assertEqual(len(ev.paint.load_canon()), 48)
        self.assertEqual(ev.canon_audit()["aaa"], 35)

    def test_text_guard_respects_presence_and_refusal(self):
        check = ev.blind.runner.check_deterministic
        for item, allowed, excluded in (
            ("chipped bowl", "I saved a chipped bowl.", "Don't add a chipped bowl."),
            ("缺口陶碗", "我留下了缺口陶碗。", "不要給我一只缺口陶碗。"),
        ):
            name = "no_second_order_stock_tropes"
            self.assertTrue(check(name, item, [], allowed))
            for prompt in ("", excluded, allowed + " " + excluded):
                self.assertFalse(check(name, item, [], prompt))
            self.assertFalse(check(name, item + " misty pier", [], allowed))

    def test_published_measurements_are_internally_reproducible(self):
        report = json.loads((ev.VISUAL / "results.json").read_text(encoding="utf-8"))
        self.assertEqual(ev.markdown(report), (ev.VISUAL / "REPORT.md").read_text(encoding="utf-8"))
        self.assertEqual(report["prompt_sha256"], ev.digest(ev.frozen().encode()))
        self.assertEqual(report["review"], {"labels": "pending", "preference": "pending"})
        self.assertEqual(report["pairs"], 12)
        self.assertEqual(report["images"], 24)
        rows = report["cases"]
        self.assertEqual([row["id"] for row in rows], [row["id"] for row in ev.cases()])
        prompts = {(t["id"], t["arm"]): t["prompt_sha256"] for t in ev.tasks()}
        hashes = set()
        for case, source in zip(rows, ev.cases(), strict=True):
            for k, v in source.items():
                self.assertEqual(case[k], v)
            for arm in ev.ARMS:
                item = case[arm]
                ev.check_source(item)
                self.assertEqual(item["prompt_sha256"], prompts[case["id"], arm])
                self.assertEqual(max(item["measured_size"]), 768)
                self.assertRegex(item["sha256"], "^[a-f0-9]{64}$")
                hashes.add(item["sha256"])
        self.assertEqual(len(hashes), 24)
        pairs = [(row["control"]["metrics"], row["material"]["metrics"]) for row in rows]
        for k, new in pixels.paired(pairs).items():
            for field, value in new.items():
                published = report["paired"][k][field]
                if isinstance(value, list):
                    for a, b in zip(value, published, strict=True):
                        self.assertAlmostEqual(a, b)
                else:
                    self.assertAlmostEqual(value, published)

    def test_bilingual_media_and_mcp_prompts(self):
        work = next(w for w in ev.paint.load_canon() if w["id"].startswith("hishida-"))
        for text in (
            "以木版畫畫那個聲音",
            "use a woodcut",
            "不要油畫，改用木刻",
            "not an oil painting, use a woodcut",
        ):
            self.assertEqual(ev.paint.choose_material(text, work), ("woodblock_bokashi", None))
        for text in ("不要木版畫", "no woodcut", "用水彩", "without oil paint", "ink wash. no ink wash."):
            self.assertIsNone(ev.paint.choose_material(text, work))
        self.assertEqual(ev.paint.choose_material("霧", work), ("sized_silk_ink", work["id"]))
        self.assertIn("霧", ev.paint.material_brief("sized_silk_ink", "zh", work["id"]))
        self.assertIn("雨點", ev.paint.material_brief("sized_silk_ink", "zh", "fan-kuan-travelers-1000"))
        for name, arguments in (
            ("atelier_spoken_mirror", {"feeling": "用木版畫畫媽媽的聲音", "lang": "zh"}),
            ("atelier_visual_direction", {"brief": "用木版畫畫媽媽的聲音"}),
        ):
            result = mcp.handle_request(
                {
                    "jsonrpc": "2.0",
                    "id": 1,
                    "method": "prompts/get",
                    "params": {"name": name, "arguments": arguments},
                }
            )
            text = result["result"]["messages"][0]["content"]["text"]
            for term in ("馬連", "pigment and binder", "tool motion", "Preserve original hand marks"):
                self.assertIn(term, text)
            self.assertNotIn("\\nOptional surface", text)
            self.assertIn("tool motion", mcp.bundle_prompt_text(name))

    def test_unknown_and_same_family_rejected(self):
        for family in ("gpt", "claude", "gemini", "unknown"):
            slot = {"family": family, "status": "ready"}
            ev.role_check({1: slot}, "human")
            with self.assertRaises(ValueError):
                ev.role_check({1: slot}, family if family != "unknown" else "gemini")
        for family, tool, model in (
            ("claude", "image_gen", None),
            ("gpt", "api", "Gemini"),
            ("gemini", "api", "claude"),
        ):
            with self.assertRaises(ValueError):
                ev.check_source(dict(family=family, model=model, tool=tool, seed=None))

    def test_quota_records_stay_pending_and_prompt_drift_fails(self):
        with tempfile.TemporaryDirectory() as directory:
            run = Path(directory)
            ev.prepare(run)
            with self.assertRaises(ValueError):
                ev.prepare(run)
            ev.register(arg(run, "control", None))
            slots = ev.inventory(run)
            self.assertEqual(slots["v01", "control"]["attempts"], 1)
            report = ev.measure(run, slots)
            self.assertEqual(report["images"], 0)
            self.assertIsNone(report["paired"])
            self.assertNotIn("quota", ev.markdown(report))
            self.assertEqual(report["review"]["labels"], "pending")
            with self.assertRaises(ValueError):
                ev.review_bundle(run, slots, run / "judge", "human")
            (run / "prompts.jsonl").write_text("different")
            with self.assertRaises(ValueError):
                ev.inventory(run)


class PixelAndStatistics(unittest.TestCase):
    def test_synthetic_surfaces_and_colour_exceptions(self):
        rng = random.Random(54)

        def gray(fn):
            return pixels.measure_rgb(
                bytes(v for i in range(32 * 32) for v in [fn(i % 32, i // 32)] * 3), 32, 32
            )

        silk = gray(lambda x, y: 241 if x + y > 8 else 224)
        raw = gray(lambda x, y: 138 + (y % 4) * 25 if x % 9 < 4 else 96)
        smoothed = gray(lambda x, y: 138 + int(1.1 * x))
        sharpened = gray(lambda x, y: 255 if x % 9 < 4 else 0)
        noise = gray(lambda x, y: rng.randrange(256))
        self.assertLess(smoothed["texture"], raw["texture"])
        self.assertGreater(sharpened["texture"], raw["texture"])
        self.assertGreater(noise["texture"], silk["texture"])
        self.assertEqual(noise["colorfulness"], 0)
        self.assertGreater(silk["ma_pct"], 92)
        self.assertLess(silk["hard_pct"], 2)
        red = pixels.measure_rgb(
            bytes(
                c
                for y in range(32)
                for x in range(32)
                for c in ((255, 0, 0) if 8 <= x < 24 and 8 <= y < 24 else (255, 255, 255))
            ),
            32,
            32,
        )
        self.assertGreater(red["colorfulness"], 25)
        self.assertEqual(red["saturation_pct"], 25)
        self.assertEqual(set(red), set(pixels.METRICS))
        self.assertEqual(pixels.measure_rgb(b"\x00" * 3, 1, 1)["saturation_pct"], 0)
        with self.assertRaises(ValueError):
            pixels.measure_rgb(b"", 4, 1)

    def test_historic_counts_and_paired_floor(self):
        self.assertAlmostEqual(pixels.fisher_exact((7, 19), (6, 0)), 0.001893638434239102)
        self.assertAlmostEqual(pixels.fisher_exact((4, 22), (6, 0)), 0.00023173896922506492)
        with self.assertRaisesRegex(ValueError, "checksum"):
            ev.history(ev.VISUAL / "history.json")

    def test_exact_ties_and_pair_bootstrap(self):
        self.assertEqual(pixels.signed_rank([0, 0])["p"], 1)
        self.assertEqual(pixels.signed_rank([1, -1, 2]), {"w": 1.5, "p": 0.75, "nonzero": 3})
        self.assertEqual(pixels.signed_rank([0, 1, 2, 3])["p"], 0.25)
        self.assertEqual(pixels.mcnemar([])["p"], None)
        self.assertEqual(pixels.mcnemar([(False, True)] * 8 + [(True, False)])["p"], 20 / 512)
        self.assertEqual(pixels.holm({"a": 0.03, "b": 0.031, "c": 0.4}), {"a": 0.09, "b": 0.09, "c": 0.4})
        pairs = [(dict.fromkeys(pixels.METRICS, k), dict.fromkeys(pixels.METRICS, k + 3)) for k in range(12)]
        stat = pixels.paired(pairs)
        self.assertEqual(stat["texture"]["bootstrap_95"], [3, 3])
        self.assertEqual(stat["texture"]["holm_p"], 5 / 2048)
        self.assertEqual(pixels.paired([]), {})


def arg(run, arm, path):
    return argparse.Namespace(
        run=run,
        arm=arm,
        id="v01",
        family="gpt",
        tool="image_gen",
        model=None,
        seed=None,
        image=path,
        reason="quota",
    )


@unittest.skipIf(Image is None, "Optional eval image decoder not installed")
class ImageRoundTrip(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.run_path = Path(tmp.name)
        ev.prepare(self.run_path)
        self.out = self.run_path / "human"
        self.input = self.run_path / "personal-name.png"
        ev.register(arg(self.run_path, "control", None))
        for i, arm in enumerate(ev.ARMS):
            info = PngImagePlugin.PngInfo()
            info.add_text("Comment", "PrivateSecret")
            Image.new("RGBA", (16, 12), (22, 13, 12, i * 255)).save(self.input, pnginfo=info)
            ev.register(arg(self.run_path, arm, self.input))
        self.slots = ev.inventory(self.run_path)
        ev.review_bundle(self.run_path, self.slots, self.out, "human")
        self.key = json.loads((self.out / "key.json").read_text())
        self.ballots = [
            {"id": p[k], "choice": v}
            for p in self.key["pairs"]
            for k, v in (("direct", "B"), ("swapped", "A"))
        ]
        self.tags = [
            {
                "id": token,
                "faithful": "pass" if row["arm"] == "control" else "fail",
                "trace": "n/a",
                "no_stock": "pass",
                "physical": "pass",
            }
            for token, row in self.key["images"].items()
        ]

    def test_no_identity_exposure_or_alpha_leak(self):
        self.assertEqual(self.slots["v01", "control"]["attempts"], 2)
        report = ev.measure(self.run_path, self.slots)
        self.assertIsNone(report["paired"])
        self.assertEqual(report["pairs"], 1)
        cards = ev.read_lines(self.out / "review/pairs.jsonl")
        self.assertEqual(len(cards), 2)
        self.assertEqual(cards[0]["A"], cards[1]["B"])
        self.assertNotEqual(cards[0]["A"], cards[1]["A"])
        self.assertIn("Decide-Only", cards[0]["instruction"])
        seen = []
        for side in ("A", "B"):
            raw = base64.b64decode(cards[0][side].split(",")[1])
            self.assertNotIn(b"PrivateSecret", raw)
            with Image.open(io.BytesIO(raw)) as img:
                self.assertFalse(img.info)
                seen.append(img.getpixel((1, 1)))
        self.assertCountEqual(seen, [(255, 255, 255), (22, 13, 12)])
        for path in (self.out / "review").iterdir():
            body = path.read_text()
            for secret in (
                "personal-name",
                "PrivateSecret",
                "woodblock_bokashi",
                "hokusai-great",
                "image_gen",
                "v01-control",
                self.slots["v01", "control"]["sha256"],
            ):
                self.assertNotIn(secret, body)

    def test_score_separates_preference_from_preservation(self):
        report = ev.review_scores(self.slots, self.key, self.ballots, self.tags)
        self.assertEqual(report["preference"]["outcomes"]["second"], 1)
        self.assertEqual(report["labels"]["mcnemar"]["joint"]["losses"], 1)
        self.assertEqual(report["labels"]["mcnemar"]["trace"]["n"], 0)
        self.assertEqual(ev.review_scores(self.slots, self.key, None, self.tags)["preference"], "pending")
        for bad in (self.tags[1:], self.tags + self.tags, [{**self.tags[0], "trace": "pass"}, self.tags[1]]):
            with self.assertRaises(ValueError):
                ev.review_scores(self.slots, self.key, None, bad)

    def test_reject_replacement_tamper_and_self_grading(self):
        with self.assertRaises(ValueError):
            ev.register(arg(self.run_path, "control", self.input))
        with self.assertRaises(ValueError):
            ev.review_bundle(self.run_path, self.slots, self.run_path / "gpt", "gpt")
        for alter in ("judge", "runs", "images"):
            key = copy.deepcopy(self.key)
            if alter == "judge":
                key["judge"] = "gpt"
            elif alter == "runs":
                key["runs"][0]["family"] = "gemini"
            else:
                next(iter(key["images"].values()))["family"] = "claude"
            with self.assertRaises(ValueError):
                ev.review_scores(self.slots, key, self.ballots, self.tags)
        (self.run_path / "raw" / self.slots["v01", "control"]["file"]).write_bytes(b"oops")
        with self.assertRaises(ValueError):
            ev.inventory(self.run_path)
