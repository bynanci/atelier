#!/usr/bin/env python3
"""Zero-dependency backstage filter CLI for bynanci/atelier.

Filters references/canon.json deterministically so agents and creators can
retrieve 1-3 resonant public-domain artworks without loading the entire dataset.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
CANON_PATH = ROOT / "references" / "canon.json"

VALID_EMOTIONS = (
    "stillness_ma",
    "spaciousness_sanctuary",
    "solitude_distance",
    "vulnerability_dignity",
    "transience_tenderness",
    "awe_tension",
)

HARD_LIMIT = 3


def load_canon() -> list[dict[str, Any]]:
    return json.loads(CANON_PATH.read_text(encoding="utf-8"))


def format_citation(item: dict[str, Any]) -> str:
    obj_id = item["rights"].get("object_id")
    obj_suffix = f" ({obj_id})" if obj_id else ""
    return (
        f"**{item['artist']} ({item['artist_years']})**, *{item['title']}* ({item['year']}). "
        f"{item['collection']}{obj_suffix}. {item['rights']['status']}. "
        f"Source: {item['rights']['source_url']}"
    )


def format_markdown(items: list[dict[str, Any]]) -> str:
    blocks: list[str] = []
    for item in items:
        vg = item["visual_grammar"]
        swatches = ", ".join(f"{p['name']} `{p['hex']}`" for p in item["palette"])
        tensions = " / ".join(item["emotional_tensions"])
        blocks.append(
            "\n".join(
                [
                    f"### {item['title']} — {item['artist']} ({item['artist_years']})",
                    f"- **ID / Year / Region**: `{item['id']}` · {item['year']} · `{item['region']}` · `{item['emotion_group']}`",
                    f"- **Historical Moment**: {item['historical_moment']}",
                    f"- **Emotional Tensions**: {tensions}",
                    "- **Visual Grammar**:",
                    f"  - Light & Atmosphere: {vg['light_and_atmosphere']}",
                    f"  - Brushwork & Edge: {vg['brushwork_and_edge']}",
                    f"  - Space & Composition: {vg['space_and_composition']}",
                    f"  - Color Restraint: {vg['color_restraint']}",
                    f"- **Mineral Palette**: {swatches}",
                    f"- **Anti-Slop Note**: {item['anti_slop_note']}",
                    f"- **VTS Entry Question**: {item['vts_entry_question']}",
                    f"- **Credit Line**: {format_citation(item)}",
                ]
            )
        )
    return "\n\n---\n\n".join(blocks)


def pick_balanced(matches: list[dict[str, Any]], limit: int) -> list[dict[str, Any]]:
    ea = [m for m in matches if m["region"] == "east_asian"]
    west = [m for m in matches if m["region"] == "western"]
    selected: list[dict[str, Any]] = []
    ea_i = 0
    w_i = 0
    while len(selected) < limit and (ea_i < len(ea) or w_i < len(west)):
        if ea_i < len(ea):
            selected.append(ea[ea_i])
            ea_i += 1
        if len(selected) < limit and w_i < len(west):
            selected.append(west[w_i])
            w_i += 1
    return selected


def matches_search(item: dict[str, Any], keyword: str) -> bool:
    kw = keyword.lower()
    haystack = " ".join(
        [
            item["id"],
            item["title"],
            item["artist"],
            item["tradition"],
            item["collection"],
            item["historical_moment"],
            item["anti_slop_note"],
            item["vts_entry_question"],
            *item["emotional_tensions"],
            *item["visual_grammar"].values(),
            *(p["name"] for p in item["palette"]),
        ]
    ).lower()
    return kw in haystack


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Deterministically filter Atelier's public-domain canon (hard-capped at 1-3 works)."
    )
    parser.add_argument("--emotion", choices=VALID_EMOTIONS, help="Filter by emotion_group slug.")
    parser.add_argument("--region", choices=("east_asian", "western"), help="Filter by region.")
    parser.add_argument("--id", dest="artwork_id", help="Lookup a single artwork by exact ID.")
    parser.add_argument("--search", help="Case-insensitive keyword search across canon fields.")
    parser.add_argument(
        "--limit",
        type=int,
        default=2,
        help=f"Maximum artworks to return (1-{HARD_LIMIT}; values above {HARD_LIMIT} are capped).",
    )
    parser.add_argument(
        "--no-balance",
        action="store_true",
        help="Disable default East Asian / Western interleaving.",
    )
    parser.add_argument(
        "--format",
        dest="output_format",
        choices=("markdown", "json", "citation"),
        default="markdown",
        help="Output format (default: markdown).",
    )
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    entries = load_canon()

    if args.limit < 1:
        print("ERROR: --limit must be >= 1.", file=sys.stderr)
        return 2

    limit = args.limit
    if limit > HARD_LIMIT:
        print(
            f"Note: capping --limit from {limit} to {HARD_LIMIT} to honor Atelier's 1-3 artwork rule.",
            file=sys.stderr,
        )
        limit = HARD_LIMIT

    filtered = entries
    if args.artwork_id:
        filtered = [e for e in filtered if e["id"] == args.artwork_id]
    if args.emotion:
        filtered = [e for e in filtered if e["emotion_group"] == args.emotion]
    if args.region:
        filtered = [e for e in filtered if e["region"] == args.region]
    if args.search:
        filtered = [e for e in filtered if matches_search(e, args.search)]

    if not filtered:
        print("No matching artworks found in references/canon.json.", file=sys.stderr)
        return 1

    if args.no_balance or args.region or args.artwork_id:
        selected = filtered[:limit]
    else:
        selected = pick_balanced(filtered, limit)

    if args.output_format == "json":
        print(json.dumps(selected, indent=2, ensure_ascii=False))
    elif args.output_format == "citation":
        print("\n".join(format_citation(item) for item in selected))
    else:
        print(format_markdown(selected))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
