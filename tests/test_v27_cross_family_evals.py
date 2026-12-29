"""Unit tests for v2.7 medium-conditioned Tier-I gates, cross-family 2AFC stats, process provenance, and tiered A/B."""

from __future__ import annotations

import json
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "scripts"), str(ROOT / "skills/atelier/scripts"), str(ROOT / "mcp")]
import atelier_mcp as mcp  # noqa: E402
import eval_2afc as blind  # noqa: E402
import eval_tiered_ab as tiered  # noqa: E402
import tactile_paint as tp  # noqa: E402
import visual_metrics as vm  # noqa: E402


class CrossFamilyAndMediumEvalTests(unittest.TestCase):
    def test_medium_conditioned_tier1_bands(self):
        self.assertEqual(set(vm.TIER1_MEDIUM_BANDS), set(tp.VALID_MEDIUM_PRESETS))
        soft_wash = {"texture": 0.12, "colorfulness": 7.5, "saturation_pct": 3.5, "ma_pct": 68.0, "hard_pct": 2.0}
        raw_ink = {"texture": 2.1, "colorfulness": 5.0, "saturation_pct": 2.0, "ma_pct": 42.0, "hard_pct": 5.5}
        neon_hard = {"texture": 0.25, "colorfulness": 65.0, "saturation_pct": 58.0, "ma_pct": 10.0, "hard_pct": 26.0}

        # Soft veiled / fresco media must NOT be penalized for low texture.
        self.assertTrue(vm.evaluate_tier1_medium(soft_wash, "sized_silk_ink")["passed"])
        self.assertTrue(vm.evaluate_tier1_medium(soft_wash, "buon_fresco_plaster")["passed"])
        self.assertFalse(vm.evaluate_tier1_medium(neon_hard, "sized_silk_ink")["passed"])
        self.assertFalse(vm.evaluate_tier1_medium(neon_hard, "buon_fresco_plaster")["passed"])

        # High micro-surface media require active texture residual and reject smooth flats.
        self.assertFalse(vm.evaluate_tier1_medium(soft_wash, "raw_xuan_ink")["passed"])
        self.assertTrue(vm.evaluate_tier1_medium(raw_ink, "raw_xuan_ink")["passed"])
        self.assertTrue(vm.evaluate_tier1_medium(raw_ink, "woodblock_bokashi")["passed"])

        # Missing external images remain strictly pending.
        res = vm.evaluate_tier1_cases([{"id": "v01", "preset": "sized_silk_ink", "control": {}, "material": {}}])
        self.assertEqual(res["status"], "pending")
        self.assertIsNone(res["mcnemar"])

    def test_cross_family_2afc_stats_deid_and_dual_axes(self):
        runs = [{"family": "gpt", "label": "run_a"}, {"family": "claude", "label": "run_b"}]
        pairs, pref_ballots, pres_ballots = [], [], []
        for i in range(6):
            pair = {"prompt": f"p{i+1:02d}", "direct": f"d{i}", "swapped": f"s{i}"}
            pairs.append(pair)
            pref_ballots.extend([{"id": f"d{i}", "choice": "A"}, {"id": f"s{i}", "choice": "B"}])
            pres_ballots.extend(
                [
                    {"id": f"d{i}", "choice": "A" if i < 5 else "B"},
                    {"id": f"s{i}", "choice": "B" if i < 5 else "A"},
                ]
            )
        mapping = {"runs": runs, "judge": "gemini", "mode": "A", "pairs": pairs}
        dual = blind.score_axes(mapping, preference_ballots=pref_ballots, preservation_ballots=pres_ballots)
        self.assertTrue(dual["axes_separated"])
        self.assertEqual(dual["bootstrap_iterations"], 5000)
        self.assertIn("preference", dual["holm_adjusted_p"])
        self.assertIn("preservation", dual["holm_adjusted_p"])
        self.assertEqual(dual["preference"]["paired_stats"]["wilcoxon"]["nonzero"], 6)
        self.assertIsNotNone(dual["preservation"]["paired_stats"]["cohens_dz"])
        self.assertIsNotNone(dual["preservation"]["paired_stats"]["hedges_gz"])

        # Same-family judge must be rejected.
        with self.assertRaises(ValueError):
            blind.score_axes({**mapping, "judge": "gpt"}, pref_ballots, pres_ballots)

        # De-identification check catches leaked model/version metadata.
        with self.assertRaises(ValueError):
            blind.verify_deidentified_cards([{"id": "x", "model": "gpt-4o"}])
        self.assertNotIn("gpt-4o", blind.strip_model_identifiers("Output from gpt-4o and claude-3.7-sonnet"))

    def test_lightweight_process_provenance_cli_and_mcp(self):
        work = tp.load_canon()[0]
        stages = tp.format_tactile_stages(work, edition=0, lang="both")
        prov = stages["process_provenance"]
        self.assertEqual(prov["schema"], "atelier.process-provenance/v1")
        self.assertEqual(prov["stages"], list(tp.STUDY_STAGES))
        self.assertGreater(prov["stroke_count"], 0)
        self.assertEqual(prov["human_reserved_fraction"], 0.1)
        self.assertEqual(prov["human_layer_id"], "your-marks")

        resp = mcp.handle_request(
            {
                "jsonrpc": "2.0",
                "id": 99,
                "method": "tools/call",
                "params": {
                    "name": "atelier_export_css_tokens",
                    "arguments": {"id": work["id"], "format": "process-provenance"},
                },
            }
        )
        payload = json.loads(resp["result"]["content"][0]["text"])
        self.assertEqual(payload["artwork_id"], work["id"])
        self.assertEqual(payload["human_reserved_fraction"], 0.1)

    def test_tiered_ab_template_stays_pending(self):
        tpl_path = ROOT / "evals/benchmarks/tiered-ab-template.jsonl"
        rows = [json.loads(line) for line in tpl_path.read_text(encoding="utf-8").splitlines() if line.strip()]
        self.assertEqual(len(rows), 28)
        self.assertTrue(all(r["status"] == "pending" and r["response"] is None for r in rows))
        ab = tiered.score_ab(rows, rows)
        self.assertEqual(ab["status"], "pending")
        self.assertEqual(ab["comparison"], "pending")


if __name__ == "__main__":
    unittest.main()
