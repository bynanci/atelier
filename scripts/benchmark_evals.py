#!/usr/bin/env python3
"""Zero-dependency multi-model evaluation benchmark harness for bynanci/atelier.

Runs one or more agent response JSONL files (each line: {"id": "eval-XX", "response": "..."})
through scripts/run_evals.py deterministic checks and outputs:
- Markdown benchmark comparison report (summary, by mode, by lang, per-check breakdown)
- Machine-readable JSON scorecard

Use --self-test to verify the current reference, real browser notes and archived v1.4 controls.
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
CURRENT_REFERENCE = BENCH_DIR / "reference-v1.5.jsonl"
STUDIO_PATH = BENCH_DIR / "studio-v1.5.jsonl"
REPORT_PATH = BENCH_DIR / "BENCHMARK_REPORT.md"
SCORECARD_PATH = BENCH_DIR / "scorecard.json"
LEGACY_SPECS = revals.LEGACY_PATH
FAMILIES = {"gemini": "Gemini", "claude": "Claude", "gpt": "GPT"}
CONDITIONS = ("with_skill", "without_skill")
read_specs = revals.read_specs
REFERENCE_PATH = BENCH_DIR / "reference-baseline.jsonl"
LIVE_GEMINI_PATH = BENCH_DIR / "live-gemini-run.jsonl"
ADVERSARIAL_PATH = BENCH_DIR / "adversarial-slop-baseline.jsonl"


def score_run(
    label: str,
    path: Path,
    evals: dict[str, dict[str, Any]],
    canon_entries: list[dict[str, Any]],
    *,
    allow_partial: bool = False,
) -> dict[str, Any]:
    records = revals.load_responses(path, evals, allow_partial=allow_partial)
    seen = {record["id"] for record in records}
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
        "path": path.relative_to(ROOT).as_posix() if path.is_relative_to(ROOT) else path.name,
        "missing_ids": sorted(set(evals) - seen),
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


def clean_room_runs(manifest: Path, specs, canon) -> list[dict]:
    """Only a complete, explicitly declared run can occupy a clean-room slot."""
    results = []
    seen = set()
    for row in revals.load_jsonl(manifest):
        fields = ("family", "condition", "model", "date", "client", "revision", "responses")
        if not isinstance(row, dict) or any(
            not isinstance(row.get(f), str) or not row[f].strip() for f in fields
        ):
            raise ValueError("Specify " + ", ".join(fields) + " for every clean-room run")
        family, condition = row["family"], row["condition"]
        slot = (family, condition)
        if family not in FAMILIES or condition not in CONDITIONS or slot in seen:
            raise ValueError(f"Unknown or repeated clean-room slot {slot}")
        seen.add(slot)
        path = (manifest.parent / row["responses"]).resolve()
        if path.is_relative_to(BENCH_DIR) and path.name in {
            p.name
            for p in (CURRENT_REFERENCE, STUDIO_PATH, REFERENCE_PATH, LIVE_GEMINI_PATH, ADVERSARIAL_PATH)
        }:
            raise ValueError("Reference and historical evidence cannot fill clean-room slots")
        run = score_run(f"{FAMILIES[family]} {condition}", path, specs, canon)
        run["kind"] = "clean_room"
        run["provenance"] = {k: row[k] for k in fields if k != "responses"}
        run["provenance"]["settings"] = row.get("settings")
        results.append(run)
    if not results:
        raise ValueError("Empty clean-room manifest")
    return results


def clean_room_slots(summaries) -> dict:
    slots = {
        family: {
            condition: {"status": "pending", "run": None, "prompt_pass_rate": None}
            for condition in CONDITIONS
        }
        for family in FAMILIES
    }
    for run in summaries:
        if run.get("kind") == "clean_room":
            meta = run["provenance"]
            slots[meta["family"]][meta["condition"]] = {
                "status": "scored",
                "run": run["label"],
                "prompt_pass_rate": run["prompt_pass_rate"],
            }
    return slots


def render_markdown(summaries, specs, source, *, published=False) -> str:
    lines = [
        "# Atelier · " + ("Historical v1.4" if source == LEGACY_SPECS else "v1.5+") + " evaluation",
        "",
        f"[{len(specs)} prompts]({source.name if source == LEGACY_SPECS else '../' + source.name}) · "
        "Each result covers only the deterministic checks. Interpretations still need human review.",
        "",
    ]
    if published:
        lines.extend(
            [
                "The **editorial reference** gives one possible response to each prompt. "
                "The **offline studio** row comes from actual Chrome note downloads for Mode A, "
                "using the final passage alone. The ten design and guardrail tasks are outside that interface.",
                "",
                "[The earlier Gemini run](BENCHMARK_REPORT-v1.4.md) used a different 22-prompt rubric. "
                "It cannot fill a current slot.",
                "",
            ]
        )
    if source != LEGACY_SPECS:
        lines.extend(
            [
                "## Clean-room runs · 28 conversations per condition",
                "",
                "| Family | With Skill | Without Skill |",
                "| --- | --- | --- |",
            ]
        )
        for family, slots in clean_room_slots(summaries).items():
            values = [
                value["status"] if value["run"] is None else f"{value['prompt_pass_rate']:.1%}"
                for value in slots.values()
            ]
            lines.append(f"| {FAMILIES[family]} | " + " | ".join(values) + " |")
        lines.extend(
            [
                "",
                "Pending work has no numerical score. A recorded rate covers deterministic checks only.",
                "",
                "## Evidence by run",
                "",
            ]
        )
    lines.extend(
        [
            "| Run | Coverage | Pass / scored | Checks passed | A | B | Guardrail | zh-TW | en | Awaiting review |",
            "| :-- | --: | --: | --: | --: | --: | --: | --: | --: | --: |",
        ]
    )

    def cell(group, key):
        value = group.get(key)
        return f"{value['passed']}/{value['total']}" if value else "—"

    for run in summaries:
        n = run["prompts_scored"]
        checks = f"{run['deterministic_checks_passed']}/{run['deterministic_checks_total']}"
        groups = [cell(run["by_mode"], key) for key in ("A", "B", "guardrail")]
        groups.extend(cell(run["by_lang"], key) for key in ("zh-TW", "en"))
        lines.append(
            f"| {run['label']} | {n}/{len(specs)} | {run['prompts_passed']}/{n} | {checks} | "
            + " | ".join(groups)
            + f" | {run['subjective_checks_queued']} |"
        )

    lines.extend(
        [
            "",
            "## Results by prompt",
            "",
            "| Prompt | Task | " + " | ".join(run["label"] for run in summaries) + " |",
            "| :-- | :-- | " + " | ".join(":--" for _ in summaries) + " |",
        ]
    )
    for eid, spec in specs.items():
        values = []
        for run in summaries:
            failed = next((x for x in run["failed_items"] if x["id"] == eid), None)
            values.append(
                "—" if eid in run["missing_ids"] else ", ".join(failed["failed_checks"]) if failed else "Pass"
            )
        prompt = spec["prompt"].replace("|", "\\|").replace("\n", " ")
        lines.append(f"| `{eid}` | {prompt} | " + " | ".join(values) + " |")
    lines.extend(["", "## Evidence", ""])
    for run in summaries:
        name = Path(run["path"]).name
        link = f"[{name}]({name})" if published else f"`{name}`"
        lines.append(f"- {run['label']} · {link}")
    lines.extend(
        ["", "[Collection and review protocol](README.md) · [Subjective checks](judge-rubrics.jsonl)", ""]
    )
    return "\n".join(lines)


def parse_run_arg(raw: str) -> tuple[str, Path]:
    if "=" not in raw:
        raise argparse.ArgumentTypeError("Expected LABEL=PATH format for --run.")
    label, p = raw.split("=", 1)
    label = label.strip()
    path = Path(p.strip()).resolve()
    if not label or not path.is_file():
        raise argparse.ArgumentTypeError(f"Invalid --run entry {raw!r}: file does not exist.")
    if any(c in label for c in "|\n\r"):
        raise argparse.ArgumentTypeError("A run label must be a single line without a pipe.")
    return label, path


def run_self_test(evals: dict[str, dict[str, Any]], canon_entries: list[dict[str, Any]]) -> int:
    for p in (REFERENCE_PATH, LIVE_GEMINI_PATH, ADVERSARIAL_PATH):
        if not p.exists():
            print(f"FAIL missing benchmark artifact: {p}", file=sys.stderr)
            return 1

    ref = score_run("Reference Baseline", REFERENCE_PATH, evals, canon_entries)
    gem = score_run("Live Gemini", LIVE_GEMINI_PATH, evals, canon_entries)
    adv = score_run("Adversarial Slop Control", ADVERSARIAL_PATH, evals, canon_entries, allow_partial=True)

    assert ref["prompts_scored"] == len(evals), f"Reference scored {ref['prompts_scored']} != {len(evals)}"
    assert ref["prompts_passed"] == len(evals), f"Reference failures: {ref['failed_items']}"
    assert gem["prompts_scored"] == len(evals), f"Live Gemini scored {gem['prompts_scored']} != {len(evals)}"
    assert gem["prompts_passed"] >= len(evals) - 2, f"Live Gemini below threshold: {gem['failed_items']}"
    assert len(adv["failed_checks"]) >= 7, (
        f"Adversarial control caught too few check types: {adv['failed_checks']}"
    )
    assert adv["prompts_passed"] == 0, f"Adversarial control unexpectedly passed: {adv}"

    print(
        f"OK: historical 1.4 benchmark harness self-test passed "
        f"(reference={ref['prompts_passed']}/{ref['prompts_scored']}, "
        f"live_gemini={gem['prompts_passed']}/{gem['prompts_scored']}, "
        f"adversarial_caught={len(adv['failed_checks'])} distinct check types across {adv['prompts_scored']} bad responses)."
    )
    return 0


def export_inputs(path: Path, specs: dict[str, dict[str, Any]]) -> None:
    """Export only the conversation, keeping evaluation criteria out of the generation context."""
    lines = []
    for eid, spec in specs.items():
        turns = spec.get("turns") or [{"role": "user", "content": spec["prompt"]}]
        messages = [{"role": turn["role"], "content": turn["content"]} for turn in turns]
        if messages[-1] != {"role": "user", "content": spec["prompt"]}:
            raise ValueError(f"{eid}: final user turn does not match prompt")
        lines.append(json.dumps({"id": eid, "messages": messages}, ensure_ascii=False))
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"Exported {len(lines)} isolated conversations to {path}")


def scorecard(summaries, specs, source):
    return (
        json.dumps(
            {
                "schema_version": 2,
                "dataset": "v1.4-frozen" if source == LEGACY_SPECS else "v1.5+",
                "source": source.relative_to(ROOT).as_posix(),
                "clean_room": None if source == LEGACY_SPECS else clean_room_slots(summaries),
                "total_eval_specs": len(specs),
                "runs": summaries,
            },
            ensure_ascii=False,
            indent=2,
        )
        + "\n"
    )


def check_current(specs, canon, refresh=False) -> None:
    reference = score_run("Editorial reference", CURRENT_REFERENCE, specs, canon)
    studio = score_run("Offline studio", STUDIO_PATH, specs, canon, allow_partial=True)
    reference["kind"] = "curated"
    studio["kind"] = "browser"
    missing = sorted(eid for eid, spec in specs.items() if spec["mode"] != "A")
    if studio["missing_ids"] != missing:
        raise ValueError("Studio evidence must cover all and only the current Mode A cases")
    runs = [reference, studio]
    for run in runs:
        if run["failed_items"]:
            raise ValueError(f"{run['label']} regressions: {run['failed_items']}")
    artifacts = {
        REPORT_PATH: render_markdown(runs, specs, revals.EVALS_PATH, published=True),
        SCORECARD_PATH: scorecard(runs, specs, revals.EVALS_PATH),
    }
    for path, content in artifacts.items():
        if refresh:
            path.write_text(content, encoding="utf-8")
        elif content != path.read_text(encoding="utf-8"):
            raise ValueError(f"Stale {path.name}. Review changes before using --refresh.")
    print(
        f"OK: v1.5 editorial reference {reference['prompts_scored']} and "
        f"offline Mode A {studio['prompts_scored']} verified. No live model score inferred."
    )


def main() -> int:
    parser = argparse.ArgumentParser(description="Score and compare Atelier responses.")
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--run", action="append", type=parse_run_arg, help="LABEL=PATH to JSONL responses.")
    group.add_argument(
        "--clean-room", type=Path, help="Score declared current family/condition runs from a JSONL manifest."
    )
    group.add_argument("--self-test", action="store_true", help="Verify v1.5 and the historical v1.4 runs.")
    group.add_argument("--refresh", action="store_true", help="Refresh the two tracked v1.5 reports.")
    group.add_argument("--export-inputs", type=Path, help="Export rubric-free conversations for a fresh run.")
    parser.add_argument("--out-md", type=Path, help="Write Markdown comparison report.")
    parser.add_argument("--out-json", type=Path, help="Write JSON scorecard.")
    parser.add_argument(
        "--legacy", action="store_true", help="Use archived 1.4 specs for historical responses."
    )
    parser.add_argument(
        "--allow-partial", action="store_true", help="Show missing cases for incomplete inputs."
    )
    args = parser.parse_args()
    if not args.run and (args.allow_partial or args.legacy):
        parser.error("--allow-partial and --legacy require --run.")
    if not (args.run or args.clean_room) and (args.out_md or args.out_json):
        parser.error("Report options require --run or --clean-room.")
    try:
        source = LEGACY_SPECS if args.legacy else revals.EVALS_PATH
        specs = read_specs(source)
        if args.export_inputs:
            export_inputs(args.export_inputs, specs)
            return 0
        canon = json.loads(revals.CANON_PATH.read_text(encoding="utf-8"))
        if args.self_test or args.refresh:
            check_current(specs, canon, args.refresh)
            return run_self_test(read_specs(LEGACY_SPECS), canon) if args.self_test else 0
        if args.run and len({label for label, _ in args.run}) != len(args.run):
            parser.error("Use a unique label for each run.")
        summaries = (
            clean_room_runs(args.clean_room, specs, canon)
            if args.clean_room
            else [
                score_run(label, path, specs, canon, allow_partial=args.allow_partial)
                for label, path in args.run
            ]
        )
        md = render_markdown(summaries, specs, source)
        for output, content in ((args.out_md, md), (args.out_json, scorecard(summaries, specs, source))):
            if output:
                output.parent.mkdir(parents=True, exist_ok=True)
                output.write_text(content, encoding="utf-8")
                print(f"Wrote {output}")
        if not args.out_md:
            print(md)
        return 0
    except (ValueError, OSError) as exc:
        parser.error(str(exc))


if __name__ == "__main__":
    raise SystemExit(main())
