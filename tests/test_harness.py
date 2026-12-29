"""Unit tests for v2.5.0 Agent Harness engineering controls."""

from __future__ import annotations

import hashlib
import io
import json
import sys
import unittest
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "scripts"), str(ROOT / "skills/atelier/scripts")]

import build_studio  # noqa: E402
import harness_gate  # noqa: E402
import lint_output  # noqa: E402


class HarnessTests(unittest.TestCase):
    def test_harness_static_checks_and_budgets(self):
        issues, stats = harness_gate.run_static_checks(ROOT)
        self.assertEqual(issues, [], [i.format_text() for i in issues])
        self.assertLessEqual(stats["skill_md_body_words"], 800)
        self.assertLessEqual(stats["skill_md_lines"], 120)
        self.assertLessEqual(stats["agents_md_lines"], 150)
        self.assertLessEqual(stats["claude_md_lines"], 40)
        self.assertEqual(stats["frozen_ok"], stats["frozen_checked"])

    def test_acceptance_contract_matches_frozen_hashes(self):
        acc = json.loads((ROOT / "harness/acceptance.json").read_text(encoding="utf-8"))
        self.assertEqual(acc["review_policy"]["mode"], "full-stop")
        self.assertEqual(acc["review_policy"]["max_stop_hook_blocks"], 2)
        self.assertGreaterEqual(len(acc["invariants"]), 12)
        for rel, expected_sha in acc["frozen_artifacts"].items():
            actual = hashlib.sha256((ROOT / rel).read_bytes()).hexdigest()
            self.assertEqual(actual, expected_sha, f"Frozen mismatch for {rel}")

    def test_claude_settings_guardrails(self):
        settings = json.loads((ROOT / ".claude/settings.json").read_text(encoding="utf-8"))
        denies = set(settings["permissions"]["deny"])
        acc = json.loads((ROOT / "harness/acceptance.json").read_text(encoding="utf-8"))
        for rel in acc["frozen_artifacts"]:
            self.assertIn(f"Edit({rel})", denies)
            self.assertIn(f"Write({rel})", denies)
        stop_cmd = settings["hooks"]["Stop"][0]["hooks"][0]["command"]
        self.assertIn("--max-blocks 2", stop_cmd)

    def test_lint_output_rules_and_skill_bundle(self):
        lint_output.run_self_test()
        with zipfile.ZipFile(io.BytesIO(build_studio.build_skill())) as archive:
            names = set(archive.namelist())
            self.assertIn("atelier/scripts/lint_output.py", names)
            self.assertIn("atelier/references/workflows/structured-playbook.md", names)


if __name__ == "__main__":
    unittest.main()
