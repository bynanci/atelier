#!/usr/bin/env python3
"""Zero-dependency validator for bynanci/atelier.

Checks:
1. All entries in references/canon.json satisfy required schema fields.
2. Strict global public-domain cutoff (death_year <= 1955) and valid museum URLs.
3. East Asian / Western balance stays within 40%..60%.
4. No banned AI-slop keyword soup appears inside canon.json visual grammar or notes.
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CANON_PATH = ROOT / "references" / "canon.json"

MAX_DEATH_YEAR = 1955  # 70+ years post-mortem as of 2026 (global PD safe)

REQUIRED_TOP_KEYS = {
    "id",
    "title",
    "artist",
    "year",
    "region",
    "tradition",
    "collection",
    "rights",
    "historical_moment",
    "emotional_tensions",
    "visual_grammar",
    "vts_entry_question",
    "anti_slop_note",
}

REQUIRED_GRAMMAR_KEYS = {
    "light_and_atmosphere",
    "brushwork_and_edge",
    "space_and_composition",
    "color_restraint",
}

BANNED_SLOP_PATTERNS = [
    r"\b8k\b",
    r"\b4k\b",
    r"\bmasterpiece\b",
    r"trending on artstation",
    r"ultra[- ]detailed",
    r"hyperrealistic",
    r"photorealistic",
    r"unreal engine",
    r"octane render",
    r"in the style of",
]


def main() -> int:
    errors: list[str] = []

    if not CANON_PATH.exists():
        print(f"ERROR: Missing {CANON_PATH}", file=sys.stderr)
        return 1

    try:
        entries = json.loads(CANON_PATH.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        print(f"ERROR: Invalid JSON in {CANON_PATH}: {exc}", file=sys.stderr)
        return 1

    if not isinstance(entries, list) or len(entries) == 0:
        print("ERROR: canon.json must be a non-empty JSON array.", file=sys.stderr)
        return 1

    seen_ids: set[str] = set()
    region_counts = {"east_asian": 0, "western": 0}

    for idx, item in enumerate(entries):
        label = item.get("id", f"index-{idx}")
        missing = REQUIRED_TOP_KEYS - set(item.keys())
        if missing:
            errors.append(f"[{label}] Missing required keys: {sorted(missing)}")
            continue

        if item["id"] in seen_ids:
            errors.append(f"[{label}] Duplicate artwork id.")
        seen_ids.add(item["id"])

        if not re.fullmatch(r"[a-z0-9-]+", item["id"]):
            errors.append(f"[{label}] ID must match ^[a-z0-9-]+$.")

        region = item["region"]
        if region not in region_counts:
            errors.append(f"[{label}] Invalid region: {region!r} (must be east_asian or western).")
        else:
            region_counts[region] += 1

        rights = item["rights"]
        death_year = rights.get("death_year")
        if not isinstance(death_year, int) or death_year > MAX_DEATH_YEAR:
            errors.append(
                f"[{label}] Fails global PD gate: death_year={death_year!r} (must be <= {MAX_DEATH_YEAR})."
            )

        source_url = rights.get("source_url", "")
        if not re.match(r"^https?://", source_url):
            errors.append(f"[{label}] Invalid rights.source_url: {source_url!r}.")

        vg = item["visual_grammar"]
        missing_vg = REQUIRED_GRAMMAR_KEYS - set(vg.keys())
        if missing_vg:
            errors.append(f"[{label}] Missing visual_grammar keys: {sorted(missing_vg)}")

        if not isinstance(item["emotional_tensions"], list) or len(item["emotional_tensions"]) == 0:
            errors.append(f"[{label}] emotional_tensions must be a non-empty list.")

        text_to_scan = " ".join(
            [
                item.get("historical_moment", ""),
                item.get("vts_entry_question", ""),
                item.get("anti_slop_note", ""),
                *vg.values(),
            ]
        )
        for pat in BANNED_SLOP_PATTERNS:
            if re.search(pat, text_to_scan, re.IGNORECASE):
                errors.append(f"[{label}] Contains banned AI-slop keyword matching /{pat}/.")

    total = len(entries)
    ea_ratio = region_counts["east_asian"] / total
    if not (0.40 <= ea_ratio <= 0.60):
        errors.append(
            f"East-West balance out of range: east_asian={region_counts['east_asian']}/{total} ({ea_ratio:.0%}); expected 40%-60%."
        )

    if errors:
        print("VALIDATION FAILED:", file=sys.stderr)
        for err in errors:
            print(f"  - {err}", file=sys.stderr)
        return 1

    print(
        f"OK: {total} public-domain masterworks validated "
        f"(east_asian={region_counts['east_asian']}, western={region_counts['western']}, "
        f"max death_year <= {MAX_DEATH_YEAR}, 0 banned AI-slop keywords)."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
