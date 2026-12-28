#!/usr/bin/env python3
"""Zero-dependency multi-model evaluation benchmark harness for bynanci/atelier.

Runs one or more agent response JSONL files (each line: {"id": "eval-XX", "response": "..."})
through scripts/run_evals.py deterministic checks and outputs:
- Markdown benchmark comparison report (summary, by mode, by lang, per-check breakdown)
- Machine-readable JSON scorecard

Use --self-test to verify the reference baseline, live Gemini baseline, and adversarial
slop control set inside CI.
"""

from __future__ import annotations

import argparse
import json
import sys
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import run_evals as revals  # noqa: E402

BENCH_DIR = ROOT / "evals" / "benchmarks"
LEGACY_SPECS = BENCH_DIR / "spoken-prompts-v1.4.jsonl"
REFERENCE_PATH = BENCH_DIR / "reference-baseline.jsonl"
LIVE_GEMINI_PATH = BENCH_DIR / "live-gemini-run.jsonl"
ADVERSARIAL_PATH = BENCH_DIR / "adversarial-slop-baseline.jsonl"


def score_run(
    label: str,
    path: Path,
    evals: dict[str, dict[str, Any]],
    canon_entries: list[dict[str, Any]],
) -> dict[str, Any]:
    records = revals.load_jsonl(path)
    total = 0
    passed = 0
    by_mode: dict[str, list[int]] = defaultdict(lambda: [0, 0])
    by_lang: dict[str, list[int]] = defaultdict(lambda: [0, 0])
    failed_checks: Counter[str] = Counter()
    failed_items: list[dict[str, Any]] = []
    det_total = 0
    det_passed = 0
    subj_count = 0

    for rec in records:
        eid = rec["id"]
        if eid not in evals:
            continue
        spec = evals[eid]
        total += 1
        failed, subjective = revals.evaluate_record(spec, rec["response"], canon_entries)
        subj_count += len(subjective)
        det_checks = [c for c in spec["expected_checks"] if c not in revals.SUBJECTIVE_CHECKS]
        det_total += len(det_checks)
        det_passed += len(det_checks) - len(failed)

        mode = spec["mode"]
        lang = spec.get("lang", "zh-TW")
        by_mode[mode][1] += 1
        by_lang[lang][1] += 1

        if not failed:
            passed += 1
            by_mode[mode][0] += 1
            by_lang[lang][0] += 1
        else:
            for f in failed:
                failed_checks[f] += 1
            failed_items.append({"id": eid, "mode": mode, "lang": lang, "failed_checks": failed})

    return {
        "label": label,
        "path": str(path.relative_to(ROOT)) if path.is_relative_to(ROOT) else str(path),
        "prompts_scored": total,
        "prompts_passed": passed,
        "prompt_pass_rate": round((passed / total) if total else 0.0, 4),
        "deterministic_checks_passed": det_passed,
        "deterministic_checks_total": det_total,
        "deterministic_pass_rate": round((det_passed / det_total) if det_total else 0.0, 4),
        "subjective_checks_queued": subj_count,
        "by_mode": {m: {"passed": v[0], "total": v[1]} for m, v in sorted(by_mode.items())},
        "by_lang": {lg: {"passed": v[0], "total": v[1]} for lg, v in sorted(by_lang.items())},
        "failed_checks": dict(failed_checks.most_common()),
        "failed_items": failed_items,
    }


def _pct(num: int, den: int) -> str:
    return f"{(num / den * 100):.1f}%" if den else "—"


def render_markdown(summaries: list[dict[str, Any]], total_specs: int, path: Path = revals.EVALS_PATH) -> str:
    lines = [
        "# Atelier Multi-Model Evaluation Benchmark Report",
        "",
        f"Evaluated against **`{path.relative_to(ROOT)}` ({total_specs} specs)** using the zero-dependency deterministic harness (`scripts/run_evals.py`). Subjective tone, *Ma*, and contemporary-anchoring checks are exported in `evals/benchmarks/judge-rubrics.jsonl`.",
        "",
        "## Summary Scorecard",
        "",
        "| Run / Model | Prompts Passed | Prompt Pass Rate | Deterministic Checks | Mode A | Mode B | Guardrail | `zh-TW` | `en` | Subjective Checks Queued |",
        "| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |",
    ]

    for s in summaries:
        bm = s["by_mode"]
        bl = s["by_lang"]

        def cell(d: dict[str, dict[str, int]], k: str) -> str:
            if k not in d:
                return "—"
            return f"{d[k]['passed']}/{d[k]['total']}"

        lines.append(
            f"| **{s['label']}** | {s['prompts_passed']}/{s['prompts_scored']} "
            f"| {_pct(s['prompts_passed'], s['prompts_scored'])} "
            f"| {s['deterministic_checks_passed']}/{s['deterministic_checks_total']} ({_pct(s['deterministic_checks_passed'], s['deterministic_checks_total'])}) "
            f"| {cell(bm, 'A')} | {cell(bm, 'B')} | {cell(bm, 'guardrail')} "
            f"| {cell(bl, 'zh-TW')} | {cell(bl, 'en')} | {s['subjective_checks_queued']} |"
        )

    lines.extend(
        [
            "| *Claude (community slot)* | — | — | — | — | — | — | — | — | — |",
            "| *GPT (community slot)* | — | — | — | — | — | — | — | — | — |",
            "",
            "## Deterministic Check Failure Breakdown",
            "",
        ]
    )

    for s in summaries:
        lines.append(f"### {s['label']} (`{s['path']}`)")
        if not s["failed_checks"]:
            lines.append("- **0 failures** across all deterministic checks.")
        else:
            for chk, cnt in s["failed_checks"].items():
                lines.append(f"- `{chk}`: caught **{cnt}** failure(s)")
            for item in s["failed_items"]:
                lines.append(
                    f"  - `{item['id']}` ({item['mode']}, {item['lang']}): `{', '.join(item['failed_checks'])}`"
                )
        lines.append("")

    lines.extend(
        [
            "## Reproducing for Claude, Gemini, or GPT",
            "",
            "See [`evals/benchmarks/README.md`](./README.md) for the exact clean-room protocol and submission format.",
            "",
        ]
    )
    return "\n".join(lines)


def parse_run_arg(raw: str) -> tuple[str, Path]:
    if "=" not in raw:
        raise argparse.ArgumentTypeError("Expected LABEL=PATH format for --run.")
    label, p = raw.split("=", 1)
    label = label.strip()
    path = Path(p.strip())
    if not label or not path.exists():
        raise argparse.ArgumentTypeError(f"Invalid --run entry {raw!r}: file does not exist.")
    return label, path


def run_self_test(evals: dict[str, dict[str, Any]], canon_entries: list[dict[str, Any]]) -> int:
    for p in (REFERENCE_PATH, LIVE_GEMINI_PATH, ADVERSARIAL_PATH):
        if not p.exists():
            print(f"FAIL missing benchmark artifact: {p}", file=sys.stderr)
            return 1

    ref = score_run("Reference Baseline", REFERENCE_PATH, evals, canon_entries)
    gem = score_run("Live Gemini", LIVE_GEMINI_PATH, evals, canon_entries)
    adv = score_run("Adversarial Slop Control", ADVERSARIAL_PATH, evals, canon_entries)

    assert ref["prompts_scored"] == len(evals), f"Reference scored {ref['prompts_scored']} != {len(evals)}"
    assert ref["prompts_passed"] == len(evals), f"Reference failures: {ref['failed_items']}"
    assert gem["prompts_scored"] == len(evals), f"Live Gemini scored {gem['prompts_scored']} != {len(evals)}"
    assert gem["prompts_passed"] >= len(evals) - 2, f"Live Gemini below threshold: {gem['failed_items']}"
    assert len(adv["failed_checks"]) >= 7, f"Adversarial control caught too few check types: {adv['failed_checks']}"
    assert adv["prompts_passed"] == 0, f"Adversarial control unexpectedly passed: {adv}"

    print(
        f"OK: historical 1.4 benchmark harness self-test passed "
        f"(reference={ref['prompts_passed']}/{ref['prompts_scored']}, "
        f"live_gemini={gem['prompts_passed']}/{gem['prompts_scored']}, "
        f"adversarial_caught={len(adv['failed_checks'])} distinct check types across {adv['prompts_scored']} bad responses)."
    )
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Multi-model benchmark harness for bynanci/atelier.")
    parser.add_argument("--run", action="append", type=parse_run_arg, help="LABEL=PATH to JSONL responses.")
    parser.add_argument("--out-md", type=Path, help="Write Markdown comparison report.")
    parser.add_argument("--out-json", type=Path, help="Write JSON scorecard.")
    parser.add_argument("--self-test", action="store_true", help="Verify reference, live Gemini & adversarial sets.")
    parser.add_argument("--legacy", action="store_true", help="Use archived 1.4 specs for historical responses.")
    args = parser.parse_args()

    # Never re-label or rewrite recorded historical runs as current results.
    source = LEGACY_SPECS if args.self_test or args.legacy else revals.EVALS_PATH
    evals = {e["id"]: e for e in revals.load_jsonl(source)}
    canon_entries = json.loads(revals.CANON_PATH.read_text(encoding="utf-8"))

    if args.self_test:
        return run_self_test(evals, canon_entries)

    if not args.run:
        parser.error("Provide at least one --run LABEL=PATH or --self-test.")

    summaries = [score_run(label, path, evals, canon_entries) for label, path in args.run]
    md = render_markdown(summaries, len(evals), source)

    if args.out_md:
        args.out_md.parent.mkdir(parents=True, exist_ok=True)
        args.out_md.write_text(md, encoding="utf-8")
        print(f"Wrote benchmark report to {args.out_md}")
    else:
        print(md)

    if args.out_json:
        args.out_json.parent.mkdir(parents=True, exist_ok=True)
        args.out_json.write_text(
            json.dumps({"total_eval_specs": len(evals), "runs": summaries}, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )
        print(f"Wrote benchmark scorecard JSON to {args.out_json}")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
