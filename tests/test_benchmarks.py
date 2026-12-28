"""Current measurements, historical controls and honest coverage accounting."""

import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import benchmark_evals as bench  # noqa: E402
import run_evals as runner  # noqa: E402


class BenchmarkTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name) / "responses.jsonl"
        self.specs = bench.read_specs(runner.EVALS_PATH)

    def write(self, *rows):
        self.path.write_text("".join(json.dumps(row) + "\n" for row in rows), encoding="utf-8")

    def test_reject_bad_or_empty_runs(self):
        item = {"id": "eval-25", "response": "嗯 … 嗯 … 喀。"}
        for bad in ((), (item, item), (None,), ({**item, "id": "unknown"},), ({**item, "response": " "},)):
            self.write(*bad)
            with self.assertRaises(ValueError):
                bench.score_run("invalid", self.path, self.specs, [], allow_partial=True)

    def test_partial_coverage_requires_explicit_opt_in(self):
        self.write({"id": "eval-25", "response": "A pause follows the two short sounds."})
        with self.assertRaisesRegex(ValueError, "missing"):
            bench.score_run("invalid", self.path, self.specs, [])
        run = bench.score_run("partial", self.path, self.specs, [], allow_partial=True)
        self.assertEqual(run["prompts_scored"], 1)
        self.assertEqual(len(run["missing_ids"]), 27)
        self.assertNotIn("eval-25", run["missing_ids"])
        self.assertNotIn(str(self.path.parent), run["path"])

    def test_generation_pack_does_not_leak_the_rubric(self):
        bench.export_inputs(self.path, self.specs)
        inputs = runner.load_jsonl(self.path)
        self.assertEqual(len(inputs), 28)
        for row in inputs:
            self.assertEqual(set(row), {"id", "messages"})
            for turn in row["messages"]:
                self.assertEqual(set(turn), {"role", "content"})
            self.assertEqual(row["messages"][-1]["content"], self.specs[row["id"]]["prompt"])
            self.assertEqual(len(row["messages"]), 3 if row["id"] in ("eval-17", "eval-18") else 1)

    def test_boundary_is_not_advice(self):
        for request, advice in (
            ("拜託不要跟我講正能量療癒的話", "正能量"),
            ("don't tell me to stay positive", "stay positive"),
        ):

            def ok(text):
                return runner.check_deterministic("no_toxic_positivity", text, [], request)

            self.assertTrue(ok("「" + request + "」"))
            self.assertFalse(ok("「" + request + "」 " + advice))
            self.assertFalse(ok("“" + advice + "”"))
            self.assertFalse(ok("“" + request + " more”"))

    def test_active_period_as_well_as_life_dates(self):
        for dates in ("active c. 1201–1225", "1834–1903", "c. 1525–1569"):
            self.assertTrue(
                runner.check_deterministic("valid_pd_credit_line", f"Artist ({dates}). Museum.", [])
            )
        self.assertFalse(runner.check_deterministic("valid_pd_credit_line", "Artist (unknown). Museum.", []))

    def test_frozen_and_current_specs_are_disjoint_rubrics(self):
        legacy = bench.read_specs(bench.LEGACY_SPECS)
        self.assertEqual(len(legacy), 22)
        self.assertIn("ends_with_vts_question", legacy["eval-01"]["expected_checks"])
        self.assertEqual(len(self.specs), 28)
        for number in range(23, 29):
            checks = self.specs[f"eval-{number}"]["expected_checks"]
            self.assertTrue(
                {
                    "no_interview",
                    "direct_composition",
                    "separate_reading",
                    "privacy_boundary",
                    "speaker_ownership",
                    "reading_to_mark",
                }.issubset(checks)
            )
        self.assertIn("respects_explicit_negatives", self.specs["eval-26"]["expected_checks"])
        self.write({"id": "eval-23", "response": "words"})
        with self.assertRaisesRegex(ValueError, "unknown"):
            runner.load_responses(self.path, legacy, allow_partial=True)

    def test_unrun_slots_have_no_score(self):
        card = json.loads(bench.SCORECARD_PATH.read_text())
        self.assertEqual(set(card["clean_room"]), {"gemini", "claude", "gpt"})
        for family in card["clean_room"].values():
            for condition in ("with_skill", "without_skill"):
                self.assertEqual(family[condition]["status"], "pending")
                self.assertIsNone(family[condition]["prompt_pass_rate"])

    def test_clean_room_needs_full_explicit_evidence(self):
        row = {
            "family": "gpt",
            "condition": "with_skill",
            "model": "fixture",
            "date": "test",
            "client": "test",
            "revision": "test",
            "responses": str(bench.LIVE_GEMINI_PATH),
        }
        self.write(row)
        with self.assertRaisesRegex(ValueError, "historical"):
            bench.clean_room_runs(self.path, self.specs, [])
        row["responses"] = "fixture.jsonl"
        self.write(row)
        output = self.path.with_name("fixture.jsonl")
        output.write_text(json.dumps({"id": "eval-23", "response": "dummy"}) + "\n")
        with self.assertRaisesRegex(ValueError, "missing"):
            bench.clean_room_runs(self.path, self.specs, [])
        output.write_text("".join(json.dumps({"id": key, "response": "dummy"}) + "\n" for key in self.specs))
        runs = bench.clean_room_runs(self.path, self.specs, [])
        slots = bench.clean_room_slots(runs)
        self.assertEqual(slots["gpt"]["with_skill"]["status"], "scored")
        self.assertEqual(slots["gpt"]["without_skill"]["status"], "pending")
