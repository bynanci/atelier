"""The private assignment must never enter either reviewer-facing file."""

from __future__ import annotations

import copy
import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))

import eval_2afc as blind  # noqa: E402


class BlindReview(unittest.TestCase):
    def setUp(self):
        # Reuse fictional text for both sides with distinct markers. This checks
        # assignment, not the quality of any actual model.
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.runs = []
        for side, family in (("x", "claude"), ("y", "gpt")):
            path = Path(tmp.name) / f"{side}.jsonl"
            specs = blind.bench.read_specs(blind.runner.EVALS_PATH)
            path.write_text(blind.jsonl([{"id": eid, "response": f"choice {side}"} for eid in specs]))
            self.runs.append((family, f"secret-{side}", path))
        self.cards, self.key = blind.prepare(self.runs, "gemini")

    def test_exactly_one_of_each_order_and_clean_conversations(self):
        self.assertEqual(len(self.cards), 56)
        index = {card["id"]: card for card in self.cards}
        self.assertEqual(len(index), 56)
        self.assertNotEqual(self.cards[27]["messages"], self.cards[28]["messages"])
        for pair in self.key["pairs"]:
            first, reverse = index[pair["direct"]], index[pair["swapped"]]
            self.assertEqual((first["A"], first["B"]), ("choice x", "choice y"))
            self.assertEqual((reverse["A"], reverse["B"]), ("choice y", "choice x"))
            self.assertEqual(first["messages"], reverse["messages"])
            self.assertEqual(len(first["messages"]), 3 if pair["prompt"] in ("eval-17", "eval-18") else 1)
        for artifact in (blind.jsonl(self.cards), blind.render_html(self.cards)):
            for token in (
                "secret-x",
                "secret-y",
                "eval-01",
                "claude",
                "gemini",
                "gpt",
                str(self.runs[0][2].parent),
            ):
                self.assertNotIn(token, artifact)

    def test_use_final_passage_in_the_standalone_studio_and_require_coverage(self):
        inp = [("studio", "one", blind.bench.STUDIO_PATH), ("studio", "two", blind.bench.STUDIO_PATH)]
        cards, key = blind.prepare(inp, "human", "A")
        self.assertEqual(len(cards), 36)
        self.assertEqual(len(key["pairs"]), 18)
        self.assertTrue(all(len(row["messages"]) == 1 for row in cards))
        with self.assertRaisesRegex(ValueError, "missing"):
            blind.prepare(inp, "human")
        with self.assertRaisesRegex(ValueError, "missing"):
            blind.prepare(inp, "human", "B")

    def test_no_self_grading_or_aliasing(self):
        for judge in ("claude", "gpt", "unknown"):
            with self.assertRaises(ValueError):
                blind.prepare(self.runs, judge)
        key = copy.deepcopy(self.key)
        key["judge"] = "gpt"
        with self.assertRaisesRegex(ValueError, "own answer"):
            blind.score(key, [])
        with self.assertRaisesRegex(ValueError, "distinct"):
            blind.prepare([self.runs[0], self.runs[0]], "human")

    def test_declared_source_must_match_embedded_family(self):
        path = self.runs[0][-1]
        records = blind.runner.load_jsonl(path)
        records[0]["candidate_family"] = "gemini"
        path.write_text(blind.jsonl(records))
        with self.assertRaisesRegex(ValueError, "conflicts"):
            blind.prepare(self.runs, "gemini")

    def decisions(self, first, swapped):
        return [
            {"id": pair[side], "choice": vote}
            for pair in self.key["pairs"]
            for side, vote in (("direct", first), ("swapped", swapped))
        ]

    def test_position_preference_is_never_an_extra_win(self):
        same = blind.score(self.key, self.decisions("A", "A"))
        self.assertEqual(same["outcomes"]["disagreement"], 28)
        self.assertEqual(same["stable"], 0)
        self.assertIsNone(same["first_share_with_half_ties"])
        self.assertIsNone(same["bootstrap_95"])
        stable = blind.score(self.key, self.decisions("A", "B"))
        self.assertEqual(stable["outcomes"]["first"], 28)
        self.assertEqual(stable["decisions"], 56)
        self.assertEqual(stable["stable"], 28)
        self.assertEqual(stable["first_share_with_half_ties"], 1)

    def test_ties_and_abstentions_are_explicit(self):
        votes = self.decisions("tie", "tie")
        votes[0]["choice"] = "skip"
        votes[2]["choice"] = "B"
        summary = blind.score(self.key, votes)
        self.assertEqual(summary["outcomes"]["tie"], 26)
        self.assertEqual(summary["outcomes"]["skipped"], 1)
        self.assertEqual(summary["outcomes"]["disagreement"], 1)
        self.assertEqual(summary["first_share_with_half_ties"], 0.5)
        self.assertEqual(blind.bootstrap([1, 1, 0, 0.5]), blind.bootstrap([1, 1, 0, 0.5]))

    def test_invalid_or_unfinished_ballots_never_score(self):
        votes = self.decisions("A", "B")
        for rows in [
            votes[1:],
            votes + [votes[0]],
            [{"id": "unrelated", "choice": "A"}],
            [votes[0] | {"choice": "maybe"}],
            [votes[0] | {"explanation": "extra"}],
        ]:
            with self.assertRaises(ValueError):
                blind.score(self.key, rows)

    def test_embedded_answers_remain_inert_text(self):
        raw = '</script><img src="https://example.invalid/test"> & 詩'
        self.cards[0]["A"] = raw
        html = blind.render_html(self.cards)
        self.assertNotIn(raw, html)
        payload = html.split('<script id="cards" type="application/json">', 1)[1].split("</script>", 1)[0]
        self.assertEqual(json.loads(payload)[0]["A"], raw)

    def test_ratings_reverse_when_candidates_reverse(self):
        decisions = self.decisions("A", "B")
        decisions[0]["choice"], decisions[1]["choice"] = "B", "A"
        first = blind.score(self.key, decisions)
        swapped = [{"id": d["id"], "choice": "B" if d["choice"] == "A" else "A"} for d in decisions]
        second = blind.score(self.key, swapped)
        self.assertTrue(all("Decide-Only" in row["instruction"] for row in self.cards))
        self.assertEqual(first["bootstrap_iterations"], 5000)
        self.assertEqual(first["ratings"]["elo_gap"], -second["ratings"]["elo_gap"])
        self.assertEqual(first["ratings"]["elo_first"], second["ratings"]["elo_second"])
        self.assertGreater(first["ratings"]["bradley_terry_95"][0], 0)
        self.assertIsNone(blind.score(self.key, self.decisions("skip", "skip"))["ratings"])
