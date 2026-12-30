"""Offline checks for the one-pass skill, its optional reference and both clients."""

from __future__ import annotations

import json
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "scripts"), str(ROOT / "mcp"), str(ROOT / "skills/atelier/scripts")]

import atelier_mcp as mcp  # noqa: E402
import build_studio  # noqa: E402
import query_canon as qc  # noqa: E402
import run_evals as evaluations  # noqa: E402

CANON = qc.load_canon()
EXAMPLE = "星期三是濕的。樓梯往海底長。媽媽的聲音是一顆紅色方塊。"


def cli(raw: str, *args: str) -> subprocess.CompletedProcess:
    return subprocess.run(
        [sys.executable, str(qc.__file__), "--describe", "-", *args],
        input=raw,
        capture_output=True,
        text=True,
        timeout=10,
    )


class DescriptionTests(unittest.TestCase):
    def test_stdin_and_credit(self):
        response = cli(EXAMPLE, "--lang", "zh")
        self.assertEqual(response.returncode, 0, response.stderr)
        self.assertIn("上村松園", response.stdout)
        self.assertIn("https://", response.stdout)
        self.assertNotIn("星期三", response.stdout + response.stderr)
        self.assertNotIn("？", response.stdout)
        for fmt in ("json", "citation", "css", "dtcg", "tailwind"):
            response = cli(EXAMPLE, "--format", fmt)
            self.assertEqual(response.returncode, 0, (fmt, response.stderr))
            if fmt == "json":
                rows = json.loads(response.stdout)
                self.assertEqual(len(rows), 1)
                self.assertNotIn("vts_entry_question", response.stdout)
                self.assertEqual(set(rows[0]["note"]), {"en", "zh"})

    def test_no_assumption_on_unmatched_or_negated_words(self):
        for text in ("mm … mm … k", "??", "不是孤單", "not lonely", "brain", "💭"):
            with self.subTest(text=text):
                self.assertIsNone(qc.find_resonance(CANON, text))
        self.assertEqual(json.loads(cli("mm … mm … k", "--format", "json").stdout), [])
        for raw in (" ", "", "a" * (qc.MAX_DESCRIPTION + 1)):
            self.assertEqual(cli(raw).returncode, 2)
        self.assertTrue(qc.find_resonance(CANON, "not lonely, just quiet"))
        self.assertEqual(qc.find_resonance(CANON, "雨滴")["id"], qc.find_resonance(CANON, "ＲＡＩＮ")["id"])

    def test_mcp_query_and_prompt(self):
        args = {"description": EXAMPLE, "limit": 3, "lang": "zh"}
        result = mcp.handle_tool_call("atelier_query_canon", args)
        self.assertFalse(result.get("isError"))
        self.assertEqual(result["content"][0]["text"], cli(EXAMPLE, "--lang", "zh").stdout.strip())
        self.assertNotIn(EXAMPLE, str(result))
        self.assertNotIn("cacheScope", result)
        prompt = EXAMPLE + '\n"畫" \\ → no external actions.'
        frame = mcp.handle_request(
            {
                "jsonrpc": "2.0",
                "id": 1,
                "method": "prompts/get",
                "params": {"name": "atelier_spoken_mirror", "arguments": {"feeling": prompt, "lang": "zh"}},
            }
        )
        self.assertNotIn("cacheScope", frame["result"])
        text = frame["result"]["messages"][0]["content"]["text"]
        for term in (
            "No interview",
            "studio note",
            "visible",
            "上村松園",
            json.dumps(prompt, ensure_ascii=False),
        ):
            self.assertIn(term, text)
        for bad in ([], {}, 1, None, True, " ", "a" * 4097):
            reply = mcp.handle_tool_call("atelier_query_canon", {"description": bad})
            self.assertTrue(reply["isError"])
            self.assertLess(len(reply["content"][0]["text"]), 150)

    def test_spoken_mirror_preserves_turns_in_one_description(self):
        name = "atelier_spoken_mirror"
        instructions, _, template = mcp.bundle_prompt_text(name).partition("Language preference: ")
        self.assertIn('${arguments.feeling}', template)
        for phrase in (
            "last clear replacement",
            "show affirmed earlier states in order",
            "excluded subjects out even during replay",
            "a repeated colour its own mark",
            "keep its current colour and leave the new edge unfinished",
            "both distinct on the same form",
            "turns back across a gap",
        ):
            self.assertIn(phrase, instructions)
        for lang, raw in (
            ("zh", "紅色的月亮。不對，藍色。"),
            ("en", "A red moon…  maybe blue."),
            ("en", "Red moon. Make it blue. Maybe purple."),
            ("zh", "月亮是紅色，同時也是藍色。"),
            ("en", "Don't draw the moon. Just blue."),
            ("zh", "我想回家，\n又不想回家。"),
        ):
            with self.subTest(raw=raw):
                reply = mcp.handle_request(
                    {
                        "jsonrpc": "2.0",
                        "id": 2,
                        "method": "prompts/get",
                        "params": {"name": name, "arguments": {"feeling": raw, "lang": lang}},
                    }
                )
                messages = reply["result"]["messages"]
                self.assertEqual(len(messages), 1)
                text = messages[0]["content"]["text"]
                self.assertTrue(text.startswith(instructions + "Language preference: " + lang + "\n"))
                self.assertEqual(json.loads(text.split("\nSpeaker: ", 1)[1].split("\n", 1)[0]), raw)

    def test_eval_does_not_turn_a_quote_or_link_into_an_interview(self):
        check = evaluations.check_deterministic
        self.assertTrue(
            check("no_interview", "聽見「誰在那裡？」以後，紙上多了一行回聲。", CANON, "誰在那裡？")
        )
        self.assertTrue(check("no_interview", "Museum https://example.test/?id=7", CANON))
        for text in (
            "你願意再說一點嗎？",
            "請先選擇心情",
            "Pick a mood.",
            "Tell me more.",
            "Tell me more about the person.",
        ):
            self.assertFalse(check("no_interview", text, CANON))
        self.assertFalse(check("quotes_fragment", "我讀到「自己的投射」。", CANON, EXAMPLE))
        self.assertTrue(check("quotes_fragment", "我讀到「媽媽的聲音」。", CANON, EXAMPLE))

    def test_judge_rubrics_are_current(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "rubrics.jsonl"
            subprocess.run(
                [sys.executable, str(ROOT / "scripts/run_evals.py"), "--export-judge-prompts", str(out)],
                check=True,
                capture_output=True,
                timeout=10,
            )
            self.assertEqual(out.read_bytes(), (ROOT / "evals/benchmarks/judge-rubrics.jsonl").read_bytes())

    @unittest.skipUnless(shutil.which("node"), "Cross-language check requires Node.js")
    def test_same_matching_in_javascript_and_python(self):
        data = json.loads((qc.CANON_PATH.parent / "emotions/resonances.json").read_text(encoding="utf-8"))
        phrases = [row["prompt"] for row in evaluations.load_jsonl(evaluations.EVALS_PATH)]
        phrases.extend(
            [
                "不是孤單，只是安靜。",
                "LIGHTS OFF",
                "not lonely",
                "a TRAIN",
                "ｍｍ … ｍｍ … ｋ",
                "don't feel alone",
                "一筆，手提包很重。",
                "一筆，手停一下。",
                "Two strokes. One heavy. The other light.",
                "One stroke. My suitcase is heavy.",
            ]
        )
        phrases.extend((ROOT / "docs/brush-audit/phrases.txt").read_text(encoding="utf-8").splitlines())
        for entry in [*data["groups"].values(), *data["works"].values()]:
            phrases.extend(entry["cues"])
        js = """
          global.window=global;
          require('./gallery/canon-data.js');
          require('./gallery/resonances.js');
          const r=require('./gallery/reading.js');
          const input = JSON.parse(require('node:fs').readFileSync(0,'utf8'));
          const ids=input.map(raw=>r.reference(raw,ATELIER_CANON,ATELIER_NOTES)?.work.id??null);
          console.log(JSON.stringify(ids));
        """
        proc = subprocess.run(
            ["node", "-e", js],
            cwd=ROOT,
            input=json.dumps(phrases),
            check=True,
            text=True,
            capture_output=True,
            timeout=30,
        )
        actual = json.loads(proc.stdout)
        self.assertEqual(len(actual), len(phrases))
        for raw, work_id in zip(phrases, actual):
            match = qc.find_resonance(CANON, raw)
            self.assertEqual(work_id, match and match["id"], raw)

    def test_skill_archive(self):
        import io
        import zipfile

        data = build_studio.build_skill()
        self.assertEqual(data, build_studio.build_skill())
        with zipfile.ZipFile(io.BytesIO(data)) as z, tempfile.TemporaryDirectory() as d:
            for name in (
                "SKILL.md",
                "LICENSE",
                "references/description-to-painting.md",
                "references/emotions/resonances.json",
            ):
                self.assertIn("atelier/" + name, z.namelist())
            self.assertFalse(any("__pycache__" in name for name in z.namelist()))
            z.extractall(d)
            result = subprocess.run(
                [sys.executable, "atelier/scripts/query_canon.py", "--describe", "-", "--lang", "zh"],
                cwd=d,
                input=EXAMPLE,
                check=True,
                capture_output=True,
                text=True,
                timeout=10,
            )
            self.assertIn("上村松園", result.stdout)


if __name__ == "__main__":
    unittest.main()
