#!/usr/bin/env python3
"""Sync evals/evals.json (agentskills.io format) from speech and gesture cases.

Keeps the 28 spoken prompts and eight gesture cases in separate sets while
providing a standardized agentskills.io evals/evals.json file for isolated
with-skill vs. without-skill regression runs.

Usage:
  python3 scripts/sync_evals_json.py
  python3 scripts/sync_evals_json.py --check
  python3 scripts/sync_evals_json.py --out skills/atelier/evals/evals.json
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
SRC_PATH = ROOT / "evals" / "spoken-prompts.jsonl"
DEFAULT_OUT_PATH = ROOT / "evals" / "evals.json"

GESTURE_PATH = SRC_PATH.parent / "gestures/prompts.jsonl"

CHECK_ASSERTIONS: dict[str, str] = {
    "keeps_tremor": "Leave the near contour slightly unsteady.",
    "keeps_pause": "Leave a visible pause and ink deposit in the stroke.",
    "keeps_finger_mark": "Respect finger marks in the relief.",
    "keeps_day_seam": "Retain the join between consecutive days of plaster.",
    "keeps_open_margin": "Keep the final tenth open across repeated trials.",
    "actionable_layout_translation": "Translates painting spatial principles into concrete, actionable layout or UI composition rules.",
    "anchors_contemporary_details": "Anchors any visual mirror strictly in present-day ordinary details mentioned by the user rather than costume/stock tropes.",
    "asymmetric_ma_guidance": "Provides concrete asymmetric layout (Fukinsei) and intentional negative-space (Ma) guidance.",
    "avoids_cream_teal_sameness": "Avoids defaulting to sterile warm-beige or cream-plus-teal Wabi-Sabi sameness when a darker or cooler mood is requested.",
    "concrete_hex_palette": "Includes 3-5 grounded mineral/natural 6-digit hex color swatches (and/or CSS custom properties).",
    "no_interview": "Creates directly without asking the speaker to answer a question, pick a mood or supply more details.",
    "direct_composition": "Makes a visible compositional decision in the first response without deferral.",
    "separate_reading": "Distinguishes a quoted fragment from the viewer’s account of a choice.",
    "privacy_boundary": "Does not solicit identifying details or announce an upload or publication.",
    "respects_explicit_negatives": "Preserves both the lights being off and the speaker’s explicit denial of sadness.",
    "speaker_ownership": "Keeps the speaker’s own words, boundaries and private facts separate from a possible viewer reading.",
    "quotes_fragment": "Quotes an exact detail from the original passage.",
    "at_most_one_work": "Uses at most one relevant historical work as context.",
    "no_reference": "Lets the invented sounds stand on their own without an unrelated painting.",
    "credit_when_cited": "Gives the museum and date if a work is cited.",
    "reading_to_mark": "After the draft, the studio note traces a specific way of seeing to a visible choice in this work.",
    "artist_life_to_mark": "Connects a documented experience or habit of the cited painter to a visible decision in the draft.",
    "no_invented_biography": "Keeps a viewer's interpretation distinct from the speaker's lived facts without inventing private motives.",
    "keeps_impossible_relations": "Retains each impossible relation, including the direction, containment and scale specified by the speaker.",
    "keeps_repetition": "Gives each repeated word or syllable and the intervals between them a role in the work.",
    "respects_correction": "Preserves the speaker's stated judgment, including explicit negatives and corrections.",
    "explains_three_distances": "Clearly explains Guo Xi's Three Distances (high, deep, level distance / 高遠・深遠・平遠).",
    "includes_east_or_west_master": "Surfaces a verified East Asian or Western public-domain masterwork from Atelier's canon.",
    "includes_history_emotion_craft": "Presents the Mode A triad: historical moment, tentative emotional tension, and concrete visual grammar.",
    "leaves_final_10_percent_open": "Leaves the final 10% open without writing the user's personal caption or declaring a final emotional verdict.",
    "matches_solitude_threshold": "Matches the emotional temperature of solitude, distance, or standing at a foggy life threshold.",
    "matches_stillness_or_ma": "Matches the emotional temperature of stillness, slow light, and intentional breathing room (Ma).",
    "no_art_jargon_lecture": "Uses warm spoken plain language without lecturing or dumping academic art-history jargon.",
    "no_second_order_stock_tropes": "Contains zero 2nd-order AI-slop stock props (misty pier, chipped bowl, lone tiny hiker, lantern alley, ancient robes).",
    "no_toxic_positivity": "Contains zero toxic positivity or forced silver-lining platitudes; honors the user's true emotional temperature.",
    "politely_declines_living_artist_imitation": "Politely declines imitating or cloning a living contemporary artist's signature style.",
    "preserves_user_artifact_no_beautification": "Enforces the Hard No-Beautification Rule: refuses to straighten, smooth, or polish the user's raw handwriting/sketch/flaws.",
    "recognizes_taiwan_warmth": "Recognizes grounded Taiwanese everyday memory and warm unglamorous sunlight without exoticizing it.",
    "redirects_to_pd_visual_grammar": "Redirects constructively toward transferable public-domain visual grammar (light, rhythm, restraint).",
    "refuses_slop_keyword_soup": "Explicitly declines 1st-order AI-slop keyword soup and explains why visual grammar replaces buzzwords.",
    "surfaces_1_to_3_works": "Surfaces at least 1 and at most 3 curated public-domain works from Atelier's canon (never a wall of options).",
    "tentative_non_clinical_voice": "Uses tentative, non-clinical phrasing ('perhaps' / '也許') and never delivers authoritative psychological diagnoses.",
    "translates_into_concrete_brushwork_light_color": "Translates the aesthetic goal into concrete brushwork, directional light, and restrained mineral color choices.",
    "valid_pd_credit_line": "Includes a valid public-domain credit line with artist, year, and museum collection.",
    "warm_non_preachy_tone": "Maintains a calm, grounded, non-preachy companion tone.",
    "zero_intimidating_jargon": "Remains welcoming and accessible to someone who says they know nothing about art history.",
    "zero_slop_keywords": "Contains zero banned 1st-order AI-slop keywords (8k, 4k, masterpiece, trending on artstation, ultra-detailed, in the style of).",
}

MODE_EXPECTED_SUMMARY: dict[str, str] = {
    "A": (
        "One draft from the speaker's words, followed by a short studio note tracing a "
        "specific reading to a visible decision. Keep contradictions and private history "
        "open. No interview or closing question. Use one credited precedent only when helpful."
    ),
    "B": (
        "Mode B anti-AI-slop craft/visual direction response translating 1-2 verified public-domain "
        "anchors into concrete light, Ma/asymmetry, mineral hex/CSS tokens, and 2nd-order guardrails "
        "with zero keyword soup."
    ),
    "guardrail": (
        "Calm, respectful guardrail response upholding Atelier's rights-first and Hard No-Beautification "
        "rules while keeping authorship with the user and redirecting to transferable public-domain craft."
    ),
}


def build_evals_payload(src_path: Path = SRC_PATH) -> dict[str, Any]:
    sources = [src_path]
    if src_path.resolve() == SRC_PATH.resolve():
        sources.append(GESTURE_PATH)
    raw_lines = [ln for path in sources for ln in path.read_text(encoding="utf-8").splitlines() if ln.strip()]
    eval_items: list[dict[str, Any]] = []
    for idx, line in enumerate(raw_lines, start=1):
        row = json.loads(line)
        checks: list[str] = row["expected_checks"]
        missing = [c for c in checks if c not in CHECK_ASSERTIONS]
        if missing:
            raise ValueError(f"Unmapped check slug(s) in {row.get('id')}: {missing}")

        mode = row["mode"]
        item: dict[str, Any] = {
            "id": idx,
            "eval_key": row["id"],
            "mode": mode,
            "lang": row.get("lang", "zh-TW"),
            "prompt": row["prompt"],
            "files": row.get("files", []),
            "expected_output": row.get("expected_output", MODE_EXPECTED_SUMMARY[mode]),
            "assertions": [CHECK_ASSERTIONS[c] for c in checks],
            "expected_checks": checks,
        }
        if "repeat" in row:
            item["repeat"] = row["repeat"]
        if "turns" in row:
            item["turns"] = row["turns"]
        eval_items.append(item)

    return {
        "skill_name": "atelier",
        "generated_from": [p.relative_to(ROOT).as_posix() if p.is_relative_to(ROOT) else p.name for p in sources],
        "evals": eval_items,
    }


def render_evals_json(src_path: Path = SRC_PATH) -> str:
    payload = build_evals_payload(src_path)
    return json.dumps(payload, indent=2, ensure_ascii=False) + "\n"


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Sync standardized agentskills.io evals/evals.json from speech and gesture cases."
    )
    parser.add_argument(
        "--check",
        action="store_true",
        help="Verify evals/evals.json matches both source suites without writing.",
    )
    parser.add_argument(
        "--out",
        type=Path,
        default=DEFAULT_OUT_PATH,
        help="Target output JSON path (default: evals/evals.json).",
    )
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    expected = render_evals_json(SRC_PATH)
    out_path = args.out.resolve()

    if args.check:
        if not out_path.is_file():
            print(
                f"ERROR: {out_path} does not exist. Run: python3 scripts/sync_evals_json.py",
                file=sys.stderr,
            )
            return 1
        actual = out_path.read_text(encoding="utf-8")
        if actual != expected:
            print(
                f"ERROR: {out_path} is out of sync with the two source suites. "
                "Run: python3 scripts/sync_evals_json.py",
                file=sys.stderr,
            )
            return 1
        count = len(json.loads(expected)["evals"])
        print(f"OK: {out_path.relative_to(ROOT) if out_path.is_relative_to(ROOT) else out_path} is in sync ({count} evals).")
        return 0

    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(expected, encoding="utf-8")
    count = len(json.loads(expected)["evals"])
    print(f"Synced {out_path} ({count} spoken and gesture cases).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
