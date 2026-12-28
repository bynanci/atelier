"""Exercise protected paper, human traces and the no-dependency CLI separately."""

import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import audit_no_beautification as audit  # noqa: E402


class ImageAudit(unittest.TestCase):
    def setUp(self):
        self.raw, self.mask, self.blur, self.straight, self.sharp, self.redraw = audit.fixture()

    def test_regions_are_independent(self):
        original = audit.audit(self.raw, self.raw, self.mask)
        self.assertTrue(original["passed"])
        self.assertEqual(original["edit"]["energy_retention"], 1.0)
        for case, reason in (
            (self.blur, "smoothing"),
            (self.sharp, "over_sharpening"),
            (self.straight, "trace_displaced"),
        ):
            result = audit.audit(self.raw, case, self.mask)
            self.assertEqual(result["non_edit"], original["non_edit"])
            self.assertIn(reason, result["issues"])
        redraw = audit.audit(self.raw, self.redraw, self.mask)
        self.assertEqual(redraw["edit"], original["edit"])
        self.assertEqual(redraw["issues"], ["protected_region_changed"])

    def test_residual_alignment_catches_equal_energy_displacement(self):
        # Translate a trace by one pixel within a generously padded edit region.
        pixels = self.raw.rgb[3 * 64 :] + self.raw.rgb[: 3 * 64]
        shifted = audit.Raster(64, 64, pixels)
        result = audit.audit(self.raw, shifted, self.mask)
        self.assertAlmostEqual(result["edit"]["energy_retention"], 1)
        self.assertEqual(result["issues"], ["trace_displaced"])

    def test_invalid_mask_flat_input_and_thresholds(self):
        for bad in (audit.Raster(1, 1, b"abc"), self.raw, audit.Raster(64, 64, bytes(64 * 64 * 3))):
            with self.assertRaises(ValueError):
                audit.audit(self.raw, self.raw, bad)
        with self.assertRaises(ValueError):
            audit.audit(self.raw, self.raw, self.mask, ssim_min=float("nan"))
        self.assertIn("no_trace_evidence", audit.audit(self.mask, self.mask, self.mask)["issues"])

    def test_lpips_distance_is_a_ceiling_and_opt_in(self):
        with patch.object(audit, "lpips_distance", return_value=0.25) as lpips:
            audit.audit(self.raw, self.raw, self.mask)
            lpips.assert_not_called()
            self.assertIn(
                "lpips_distance", audit.audit(self.raw, self.raw, self.mask, lpips_max=0.1)["issues"]
            )

    def test_stdlib_cli_nonzero_for_changed_trace(self):
        with tempfile.TemporaryDirectory() as d:
            args = [sys.executable, "-S", audit.__file__]
            for key, image in (("original", self.raw), ("edited", self.blur), ("mask", self.mask)):
                path = Path(d) / key
                if key == "mask":
                    path.write_bytes(b"P5\n# trace\n64 64\n255\n" + image.rgb[::3])
                else:
                    path.write_bytes(b"P6\n64 64\n255\n" + image.rgb)
                args.extend(("--" + key, str(path)))
            proc = subprocess.run(args, capture_output=True, text=True, timeout=12)
            self.assertEqual(proc.returncode, 1, proc.stderr)
            self.assertIn("smoothing", json.loads(proc.stdout)["issues"])
