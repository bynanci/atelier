"""Physics proxies for invented strokes and hard separation from original artwork."""

from __future__ import annotations

import base64
import json
import math
import statistics
import subprocess
import sys
import unittest
import zlib
from pathlib import Path
from xml.etree import ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "scripts"), str(ROOT / "skills/atelier/scripts")]
import eval_gestures as audit  # noqa: E402
import tactile_paint as tp  # noqa: E402

OIL = tp.MEDIUM_PRESETS["oil_impasto_glaze"]
RAW = tp.MEDIUM_PRESETS["raw_xuan_ink"]
SVG = "{http://www.w3.org/2000/svg}"


class GestureTests(unittest.TestCase):
    def test_power_law_dwell_inertia_and_lift(self):
        for preset in tp.MEDIUM_PRESETS.values():
            with self.subTest(surface=preset["tooth_pattern"]):
                motion = tp.simulate_bristle_stroke(preset, samples=72)["motion"]
                self.assertLess(abs(audit.slope(motion) + 0.333), 0.08)
                self.assertTrue(all(a["time"] < b["time"] for a, b in zip(motion, motion[1:])))
                self.assertEqual(motion[-1]["pressure"], 0)
                self.assertGreater(max(m["dwell"] for m in motion), 0)
                self.assertTrue(all(0 <= m["pressure"] <= 1 for m in motion))
                self.assertLess(
                    statistics.correlation(
                        [m["speed"] for m in motion[:-8]], [m["pressure"] for m in motion[:-8]]
                    ),
                    -0.4,
                )

    def test_pace_pause_and_displacement_are_independent_controls(self):
        def stroke(**options):
            return tp.simulate_bristle_stroke(OIL, 9, 72, seed=48, **options)

        base, still, quick, held = stroke(), stroke(tremor=0), stroke(pace=2), stroke(pause=2)
        self.assertEqual(base, stroke())
        self.assertNotEqual(base["polylines"], still["polylines"])
        self.assertTrue(all(m["offset"] == 0 for m in still["motion"]))
        self.assertLess(max(abs(m["offset"]) for m in base["motion"]), 0.035)
        peak = max(range(72), key=lambda i: base["motion"][i]["dwell"])
        self.assertGreater(held["motion"][-1]["time"], base["motion"][-1]["time"])
        self.assertLess(quick["motion"][-1]["time"], base["motion"][-1]["time"])
        self.assertLess(quick["motion"][peak]["pressure"], base["motion"][peak]["pressure"])
        self.assertEqual(held["motion"][peak]["speed"], base["motion"][peak]["speed"])
        # A held, early turn must darken real pigment, not only a telemetry field.
        corner = [(0, 0), (0.2, 0), (0.2, 0.2), (1, 0.2)]
        fast, slow = [stroke(path=corner, pause=n) for n in (0, 2)]
        peak = max(range(20), key=lambda i: slow["motion"][i]["dwell"])
        self.assertGreater(
            sum(line[peak][2] for line in slow["polylines"]), sum(line[peak][2] for line in fast["polylines"])
        )

    def test_straight_hairpin_and_degenerate_inputs(self):
        line = tp.stroke_kinematics([(0, 0), (0, 0), (1, 0)], seed=42)
        self.assertTrue(all(m["curvature"] == m["dwell"] == 0 for m in line))
        turn = tp.stroke_kinematics([(0, 0), (1, 0), (0, 0)], samples=21)
        self.assertGreater(turn[10]["curvature"], 0)
        self.assertTrue(all(math.isfinite(v) for m in turn for v in m.values()))
        for path in ([], [(0, 0)] * 3, [(0, 0), (math.inf, 1)]):
            with self.assertRaises(ValueError):
                tp.stroke_kinematics(path)
        for bad in ({"pace": 0}, {"tremor": 3}, {"pause": -1}, {"samples": 2}, {"bristle_count": 0}, {"charge": 0}):
            with self.assertRaises(ValueError):
                tp.simulate_bristle_stroke(RAW, **bad)

    def test_self_intersection_and_dry_gap(self):
        # Two strands and a self-crossing in one stroke are one deposit.
        cross = [[1, 1, 111, 7, 7, 111, 7, 1, 111, 1, 7, 111]]
        mask = tp.max_ink_mask(cross, 9, 9, 1)
        self.assertEqual(mask[4 * 9 + 4], 111)
        self.assertEqual(mask, tp.max_ink_mask(cross * 3, 9, 9, 1))
        dry = tp.max_ink_mask([[1, 4, 200, 4, 4, 0, 7, 4, 200]], 9, 9, 1)
        self.assertFalse(any(dry))
        self.assertLess(
            tp.simulate_bristle_stroke(OIL)["feibai_skip_ratio"],
            tp.simulate_bristle_stroke(tp.MEDIUM_PRESETS["lithograph_laid_paper"])["feibai_skip_ratio"],
        )

    def test_ridged_relief_and_focal_wash(self):
        relief = tp.simulate_impasto_relief(OIL, seed=7, fields=True)
        self.assertEqual(relief, tp.simulate_impasto_relief(OIL, seed=7, fields=True))
        self.assertNotEqual(relief["height"], tp.simulate_impasto_relief(OIL, seed=8, fields=True)["height"])
        self.assertNotEqual(relief["height"], relief["height"][::-1])
        self.assertGreater(relief["raking_contrast"], 5 * tp.simulate_impasto_relief(RAW)["raking_contrast"])
        straight = tp.stroke_kinematics([(0, 0), (1, 0)], samples=24)
        level = tp.simulate_impasto_relief(OIL, seed=7, fields=True, motion=straight)
        self.assertLess(max(map(max, level["height"])), max(map(max, relief["height"])))
        grid = [[float(x > 8) for x in range(18)] for _ in range(21)]
        out = tp.kuwahara_filter_grid(grid, 3, focus=(0.5, 0))
        self.assertGreater(out[0][9] - out[0][8], out[-1][9] - out[-1][8])
        self.assertEqual(grid[-1][9] - grid[-1][8], 1)
        self.assertEqual(tp.kuwahara_filter_grid(grid, 0), grid)
        with self.assertRaises(ValueError):
            tp.kuwahara_filter_grid([[1.0], []])

    def test_four_cumulative_self_contained_svg_frames(self):
        item = tp.load_canon()[0]
        packet = tp.study_packet(item, 2)
        data = tp.format_tactile_stages(item, 2)
        self.assertEqual([row["stage"] for row in data["frames"]], ["paper", "wash", "edge", "lift"])
        self.assertEqual(data["reserved_right"], 0.1)
        layers = []
        for row in data["frames"]:
            root = ET.fromstring(row["svg"])
            self.assertEqual(root.find(SVG + "desc").text, row["note"]["zh"])
            self.assertEqual(set(row["note"]), {"en", "zh"})
            self.assertEqual(root.find(".//" + SVG + "clipPath/" + SVG + "rect").get("width"), "576")
            self.assertEqual(root[-1].get("id"), "your-marks")
            self.assertEqual(len(root[-1]), 0)
            images = [im.get("href") for im in root.iter(SVG + "image")]
            self.assertEqual(len(images), row["step"] - 1)
            self.assertEqual(images[: len(layers)], layers)
            self.assertTrue(all(url.startswith("data:image/png;base64,") for url in images))
            layers = images
        for layer, name in zip(layers[1:], ("broad", "fine"), strict=True):
            png = base64.b64decode(layer.split(",")[1])
            offset = png.index(b"IDAT") + 4
            decoded = zlib.decompress(png[offset:])
            mask = b"".join(decoded[i + 1 : i + 641] for i in range(0, len(decoded), 641))
            self.assertTrue(any(mask))
            self.assertEqual(mask, tp.study_mask(packet, name))

    def test_cli_edition_and_stage_contract(self):
        item = tp.load_canon()[0]
        cli = [sys.executable, "-IS", tp.__file__, "--id", item["id"]]
        result = subprocess.run(
            [*cli, "--format", "stages", "--edition", "4", "--lang", "en"],
            check=True,
            text=True,
            capture_output=True,
        )
        frames = json.loads(result.stdout)["frames"]
        self.assertEqual(set(frames[1]["note"]), {"en"})
        self.assertEqual(frames[2]["svg"], tp.format_tactile_svg(item, 3, 4, "en"))
        self.assertNotEqual(tp.study_packet(item)["broad"], tp.study_packet(item, 4)["broad"])
        for args in (
            ["--stage", "1"],
            ["--format", "svg", "--stage", "0"],
            ["--format", "stages", "--edition", "-1"],
        ):
            self.assertEqual(subprocess.run([*cli, *args], capture_output=True).returncode, 2)

    def test_repeated_and_converging_controls_fail(self):
        for features in (
            [(1, 0)] * 8,
            [(0, 0), (1, 0), (2, 0), (3, 0), (4, 0), (4.1, 0), (4.2, 0), (4.3, 0)],
        ):
            with self.assertRaisesRegex(ValueError, "declining"):
                audit.diversity(features)


if __name__ == "__main__":
    unittest.main()
