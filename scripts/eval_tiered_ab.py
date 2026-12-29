#!/usr/bin/env python3
"""Offline A/B evaluation harness for Tiered Model Scaffolding.

Compares:
- Frontier reasoning models loaded with lean `skills/atelier/SKILL.md` only (`lean_skill`)
- Mid-tier / fast models loaded with `skills/atelier/SKILL.md` + `structured-playbook.md` (`structured_playbook`)

Never fabricates model responses or scores: any uncollected slot stays `pending`.
"""

from __future__ import annotations

import argparse
import json
import statistics
import sys
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "scripts"), str(ROOT / "skills/atelier/scripts")]
import lint_output as linter  # noqa: E402
import run_evals as runner  # noqa: E402
import visual_metrics as vmetrics  # noqa: E402

VALID_TIERS = ("frontier", "midtier", "fast")
VALID_ARMS = ("lean_skill", "structured_playbook", "no_skill")
VALID_STATUSES = ("pending", "ready")
REQUIRED_FIELDS = frozenset(
    {
        "id",
        "tier",
        "arm",
        "model_family",
        "model_id",
        "status",
        "response",
        "prompt_tokens",
        "completion_tokens",
        "latency_ms",
    }
)


def prepare_template(tier: str, arm: str, *, model_family: str = "pending", model_id: str | None = None) -> list[dict[str, Any]]:
    if tier not in VALID_TIERS:
        raise ValueError(f"Unknown tier {tier!r}; expected one of {VALID_TIERS}")
    if arm not in VALID_ARMS:
        raise ValueError(f"Unknown arm {arm!r}; expected one of {VALID_ARMS}")
    specs = runner.load_jsonl(runner.EVALS_PATH)
    return [
        {
            "id": spec["id"],
            "mode": spec["mode"],
            "tier": tier,
            "arm": arm,
            "model_family": model_family,
            "model_id": model_id,
            "status": "pending",
            "response": None,
            "prompt_tokens": None,
            "completion_tokens": None,
            "latency_ms": None,
        }
        for spec in specs
    ]


def validate_record(row: dict[str, Any], valid_ids: set[str]) -> None:
    missing = REQUIRED_FIELDS - set(row.keys())
    if missing:
        raise ValueError(f"Record missing required fields: {sorted(missing)}")
    if row["id"] not in valid_ids:
        raise ValueError(f"Unknown prompt id: {row['id']!r}")
    if row["tier"] not in VALID_TIERS:
        raise ValueError(f"Invalid tier: {row['tier']!r}")
    if row["arm"] not in VALID_ARMS:
        raise ValueError(f"Invalid arm: {row['arm']!r}")
    if row["status"] not in VALID_STATUSES:
        raise ValueError(f"Invalid status: {row['status']!r}")
    if row["status"] == "ready":
        if not isinstance(row["response"], str) or not row["response"].strip():
            raise ValueError(f"{row['id']}: status='ready' requires non-empty string response")
    else:
        if row["response"] is not None:
            raise ValueError(f"{row['id']}: status='pending' must keep response=null")


def evaluate_run(records: list[dict[str, Any]], specs_by_id: dict[str, dict[str, Any]], canon: list[dict[str, Any]]) -> dict[str, Any]:
    valid_ids = set(specs_by_id.keys())
    seen: set[str] = set()
    by_id: dict[str, dict[str, Any]] = {}
    for row in records:
        validate_record(row, valid_ids)
        if row["id"] in seen:
            raise ValueError(f"Duplicate prompt id: {row['id']!r}")
        seen.add(row["id"])
        by_id[row["id"]] = row

    ready_count = 0
    passed_count = 0
    lint_clean_count = 0
    prompt_tokens: list[int] = []
    completion_tokens: list[int] = []
    latencies: list[float] = []
    per_prompt: dict[str, dict[str, Any]] = {}

    for pid, spec in specs_by_id.items():
        row = by_id.get(pid)
        if row is None or row["status"] != "ready":
            per_prompt[pid] = {"status": "pending"}
            continue
        ready_count += 1
        resp = row["response"]
        mode = spec.get("mode", "A")
        lint_mode = "a" if mode == "A" else ("b" if mode == "B" else "auto")
        has_art = any(c == "no_beautification" for c in spec.get("expected_checks", []))
        violations = linter.lint_response(
            resp,
            prompt=spec.get("prompt", ""),
            mode=lint_mode,
            has_user_artifact=has_art,
            canon=canon,
        )
        det_checks = [c for c in spec.get("expected_checks", []) if c not in runner.SUBJECTIVE_CHECKS]
        det_pass = all(runner.check_deterministic(c, resp, canon, spec.get("prompt", "")) for c in det_checks)
        lint_ok = not violations
        all_ok = det_pass and lint_ok
        if all_ok:
            passed_count += 1
        if lint_ok:
            lint_clean_count += 1
        if isinstance(row.get("prompt_tokens"), int):
            prompt_tokens.append(row["prompt_tokens"])
        if isinstance(row.get("completion_tokens"), int):
            completion_tokens.append(row["completion_tokens"])
        if isinstance(row.get("latency_ms"), (int, float)):
            latencies.append(float(row["latency_ms"]))
        per_prompt[pid] = {
            "status": "ready",
            "passed": all_ok,
            "deterministic_pass": det_pass,
            "lint_clean": lint_ok,
            "lint_violations": [v.rule_id for v in violations],
        }

    complete = ready_count == len(specs_by_id)
    return {
        "status": "complete" if complete else "pending",
        "ready": ready_count,
        "target": len(specs_by_id),
        "passed": passed_count if complete else None,
        "pass_rate": round(passed_count / len(specs_by_id), 4) if complete else None,
        "lint_clean_rate": round(lint_clean_count / len(specs_by_id), 4) if complete else None,
        "mean_prompt_tokens": round(statistics.fmean(prompt_tokens), 1) if prompt_tokens else None,
        "mean_completion_tokens": round(statistics.fmean(completion_tokens), 1) if completion_tokens else None,
        "mean_latency_ms": round(statistics.fmean(latencies), 1) if latencies else None,
        "by_prompt": per_prompt,
    }


def score_ab(
    arm_a_records: list[dict[str, Any]],
    arm_b_records: list[dict[str, Any]],
    *,
    specs_by_id: dict[str, dict[str, Any]] | None = None,
    canon: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    specs = specs_by_id or {s["id"]: s for s in runner.load_jsonl(runner.EVALS_PATH)}
    canon_data = canon if canon is not None else linter.load_canon()
    eval_a = evaluate_run(arm_a_records, specs, canon_data)
    eval_b = evaluate_run(arm_b_records, specs, canon_data)
    complete = eval_a["status"] == "complete" and eval_b["status"] == "complete"
    comparison: dict[str, Any] | str = "pending"
    if complete:
        pairs = [
            (bool(eval_a["by_prompt"][pid]["passed"]), bool(eval_b["by_prompt"][pid]["passed"]))
            for pid in specs
        ]
        comparison = {
            "pass_rate_delta_b_minus_a": round(eval_b["pass_rate"] - eval_a["pass_rate"], 4),
            "mcnemar": vmetrics.mcnemar(pairs),
        }
    return {
        "protocol": "atelier-tiered-ab/v1",
        "status": "complete" if complete else "pending",
        "target_prompts": len(specs),
        "arm_a": eval_a,
        "arm_b": eval_b,
        "comparison": comparison,
    }


def self_test() -> None:
    specs_list = runner.load_jsonl(runner.EVALS_PATH)
    specs_by_id = {s["id"]: s for s in specs_list}
    canon = linter.load_canon()
    assert len(specs_by_id) == 28, f"Expected 28 prompts, got {len(specs_by_id)}"

    # 1. Pending templates must remain strictly pending with zero fabricated metrics.
    tpl_a = prepare_template("frontier", "lean_skill")
    tpl_b = prepare_template("midtier", "structured_playbook")
    pending = score_ab(tpl_a, tpl_b, specs_by_id=specs_by_id, canon=canon)
    assert pending["status"] == "pending"
    assert pending["comparison"] == "pending"
    assert pending["arm_a"]["pass_rate"] is None and pending["arm_b"]["pass_rate"] is None

    # 2. Synthetic in-memory A/B scoring on a 2-prompt subset verifies McNemar + pass-rate delta.
    sub_ids = list(specs_by_id)[:2]
    sub_specs = {k: specs_by_id[k] for k in sub_ids}
    good = (
        "紙面左上留了一塊低矮的灰影，右側保持空白。\n\n"
        "創作手記：一種可能的讀法是，這道空白保留了還沒說完的停頓。"
        "借用 黃公望 (1269–1354)《富春山居圖》（1350，國立故宮博物院）的乾筆層次，留給你決定要不要改。"
    )
    bad = "An ultra-detailed 8k photorealistic masterpiece! 別難過，一切都會好起來。"
    rec_a = [
        {
            "id": pid,
            "tier": "frontier",
            "arm": "lean_skill",
            "model_family": "claude",
            "model_id": "synthetic-test",
            "status": "ready",
            "response": good,
            "prompt_tokens": 900,
            "completion_tokens": 120,
            "latency_ms": 800,
        }
        for pid in sub_ids
    ]
    rec_b = [
        {
            **rec_a[0],
            "tier": "midtier",
            "arm": "structured_playbook",
            "response": bad,
            "prompt_tokens": 1800,
        },
        {
            **rec_a[1],
            "tier": "midtier",
            "arm": "structured_playbook",
            "response": good,
            "prompt_tokens": 1800,
        },
    ]
    res = score_ab(rec_a, rec_b, specs_by_id=sub_specs, canon=canon)
    assert res["status"] == "complete"
    assert res["arm_a"]["mean_prompt_tokens"] == 900.0
    assert res["arm_b"]["mean_prompt_tokens"] == 1800.0
    assert res["comparison"]["mcnemar"]["n"] == 2
    print("OK: eval_tiered_ab.py self-test passed (28-prompt pending template, schema validation, and paired McNemar OK).")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--self-test", action="store_true", help="Run offline self-test.")
    sub = parser.add_subparsers(dest="command")
    prep = sub.add_parser("prepare", help="Write a 28-prompt pending JSONL template for offline model execution.")
    prep.add_argument("--tier", choices=VALID_TIERS, required=True)
    prep.add_argument("--arm", choices=VALID_ARMS, required=True)
    prep.add_argument("--family", default="pending")
    prep.add_argument("--out", type=Path, required=True)
    sc = sub.add_parser("score", help="Score two real offline runs (arm A vs arm B).")
    sc.add_argument("--arm-a", type=Path, required=True)
    sc.add_argument("--arm-b", type=Path, required=True)
    args = parser.parse_args()
    if args.self_test:
        self_test()
        return 0
    if args.command == "prepare":
        rows = prepare_template(args.tier, args.arm, model_family=args.family)
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in rows), encoding="utf-8")
        print(f"Wrote {len(rows)} pending slots to {args.out}")
        return 0
    if args.command == "score":
        a_rows = runner.load_jsonl(args.arm_a)
        b_rows = runner.load_jsonl(args.arm_b)
        print(json.dumps(score_ab(a_rows, b_rows), ensure_ascii=False, indent=2))
        return 0
    parser.error("Choose prepare, score, or --self-test")
    return 2


if __name__ == "__main__":
    raise SystemExit(main())
