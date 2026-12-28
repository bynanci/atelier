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
