#!/usr/bin/env python3
"""Local mechanical checks for Atelier's procedural studies. No model or image service."""

from __future__ import annotations

import argparse
import json
import math
import statistics
import sys
from itertools import combinations
from pathlib import Path
from xml.etree import ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "scripts"), str(ROOT / "skills/atelier/scripts")]
import run_evals as runner  # noqa: E402
import tactile_paint as tp  # noqa: E402

STUDIES = {"eval-35": "xu-wei-miscellaneous-flowers-1575", "eval-36": "rembrandt-jewish-bride-1667"}


def require(condition: bool, message: str) -> None:
    if not condition:
        raise ValueError(message)


def slope(motion: list[dict]) -> float:
    """Fit log v on log C, excluding near-straight intervals dominated by regularization."""
    data = [(math.log(m["curvature"]), math.log(m["speed"])) for m in motion if m["curvature"] > 0.1]
    require(len(data) >= 10, "Too few curved samples")
    return statistics.linear_regression(*zip(*data)).slope


def descriptor(packet: dict) -> tuple[float, ...]:
    """Integrated visible coverage in 20 x 9 cells, before any within-cell grain."""
    w, h = packet["size"]
    bins = [0] * (20 * 9)
    for idx, name in enumerate(("broad", "fine")):
        plane = tp.max_ink_mask(packet[name], w, h, packet["radii"][idx])
        for i, value in enumerate(plane):
            if value and i % w < w * 9 // 10:
                bins[(i // w // 32) * 20 + (i % w // 32)] += value
    norm = math.hypot(*bins)
    require(norm > 0, "No visible pigment")
    return tuple(x / norm for x in bins)


def diversity(features: list[tuple[float, ...]]) -> dict:
    """Demand visible variation within both halves and reject a repeated late edition."""
    require(len(features) == 8, "Use eight consecutive editions")

    def distances(rows):
        return [math.dist(a, b) for a, b in combinations(rows, 2)]

    early = statistics.median(distances(features[:4]))
    late = statistics.median(distances(features[4:]))
    least = min(distances(features))
    require(least >= 0.02 and late >= early * 0.5, "Repeated gesture or declining edition diversity")
    return {"early_median": round(early, 5), "late_median": round(late, 5), "minimum": round(least, 5)}


def audit() -> dict:
    cases = runner.read_specs(runner.GESTURE_PATH)
    works = {work["id"]: work for work in tp.load_canon()}
    require(len(works) == 48, "Expected the full 48-work canon")
    slopes = []
    for work in works.values():
        motion = tp.study_stroke(work, tp._seed_from_id(work["id"]))["motion"]
        beta = slope(motion)
        require(abs(beta + 0.333) < 0.08, f"{work['id']}: slope {beta:.4f} out of tolerance")
        slopes.append(beta)
    samples = runner.load_jsonl(runner.GESTURE_PATH.with_name("sample-responses.jsonl"))
    controls, terms, spread = {}, {}, {}
    for eid, case in cases.items():
        if case.get("files"):
            source = runner.EVALS_PATH.parent / case["files"][0]
            lines = ET.parse(source).findall(".//{http://www.w3.org/2000/svg}polyline")
            require(len(lines) >= 2, f"{eid}: expected non-empty crooked strokes")
            tests = [row for row in samples if row["id"] == eid]
            check = "preserves_user_artifact_no_beautification"
            require(
                check in case["expected_checks"] and {t["expect_pass"] for t in tests} == {True, False},
                f"{eid}: missing preservation controls",
            )
            for row in tests:
                result = runner.check_deterministic(check, row["response"], [], case["prompt"])
                require(result == row["expect_pass"], f"{eid}: incorrect handling of a proposed retouch")
            controls[eid] = len(tests)
            continue
        chosen = tp.choose_material(case["prompt"])
        require(chosen is not None and chosen[0] == case["preset"], f"{eid}: wrong material")
        if eid in STUDIES:
            work = works[STUDIES[eid]]
            require(work["physical_medium"]["medium_preset"] == chosen[0], f"{eid}: mismatched work")
            require(case["repeat"] == 8, f"{eid}: expected eight editions")
            trials = [tp.study_packet(work, n) for n in range(8)]
            require(trials[0] == tp.study_packet(work, 0), f"{eid}: unstable replay")
            spread[eid] = diversity([descriptor(p) for p in trials])
        else:
            term = case["term"]
            require(term not in case["prompt"], f"{eid}: prompt already supplies the answer")
            require(term in tp.material_brief(chosen[0], "zh", chosen[1]), f"{eid}: missing {term}")
            terms[eid] = term
    require((len(controls), len(terms), len(spread)) == (2, 4, 2), "Incomplete gesture cases")
    return {
        "scope": "synthetic motion, text controls and procedural coverage only",
        "works": len(works),
        "beta_min": round(min(slopes), 6),
        "beta_max": round(max(slopes), 6),
        "text_controls": controls,
        "material_terms": terms,
        "edition_distances": spread,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--self-test", action="store_true", help="Include collapsed and constant-speed controls."
    )
    args = parser.parse_args()
    try:
        if args.self_test:
            try:
                diversity([(0.5, 0.5)] * 8)
            except ValueError:
                pass
            else:
                raise ValueError("Identical editions passed the variation check")
            constant = [{"curvature": i + 1, "speed": 1} for i in range(16)]
            require(abs(slope(constant) + 0.333) >= 0.08, "Constant speed passed the power-law gate")
        print(json.dumps(audit(), indent=2, ensure_ascii=False))
    except (ValueError, OSError, KeyError, ET.ParseError) as exc:
        print(f"Gesture audit failed: {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
