#!/usr/bin/env python3
"""Zero-dependency backstage filter CLI for bynanci/atelier.

Filters references/canon.json deterministically so agents and creators can
retrieve 1-3 resonant public-domain artworks in Traditional Chinese, English,
or bilingual mode, and export Mode B mineral palette CSS custom properties.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any

SKILL_ROOT = Path(__file__).resolve().parent.parent
CANON_PATH = SKILL_ROOT / "references" / "canon.json"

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


def hex_to_luminance(hex_color: str) -> float:
    hx = hex_color.lstrip("#")
    r, g, b = (int(hx[i : i + 2], 16) / 255.0 for i in (0, 2, 4))

    def linear(c: float) -> float:
        return c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4

    return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b)


def mix_hex(hex_a: str, hex_b: str, weight_a: float) -> str:
    ha, hb = hex_a.lstrip("#"), hex_b.lstrip("#")
    wa = max(0.0, min(1.0, weight_a))
    wb = 1.0 - wa
    rgb = [
        round(int(ha[i : i + 2], 16) * wa + int(hb[i : i + 2], 16) * wb)
        for i in (0, 2, 4)
    ]
    return f"#{rgb[0]:02X}{rgb[1]:02X}{rgb[2]:02X}"


def format_citation(item: dict[str, Any]) -> str:
    obj_id = item["rights"].get("object_id")
    obj_suffix = f" ({obj_id})" if obj_id else ""
    return (
        f"**{item['artist']} ({item['artist_years']})**, *{item['title']}* ({item['year']}). "
        f"{item['collection']}{obj_suffix}. {item['rights']['status']}. "
        f"Source: {item['rights']['source_url']}"
    )


def format_css(items: list[dict[str, Any]]) -> str:
    blocks: list[str] = []
    for item in items:
        ordered = sorted(item["palette"], key=lambda s: hex_to_luminance(s["hex"]), reverse=True)
        surface = ordered[0]["hex"]
        muted = ordered[1]["hex"] if len(ordered) > 1 else surface
        ink = ordered[-1]["hex"]
        accent = ordered[-2]["hex"] if len(ordered) > 2 else muted
        hairline = mix_hex(surface, ink, 0.80)
        # Guarantee readable light surface / dark ink contrast if palette runs dark
        if hex_to_luminance(surface) < 0.25:
            surface_note = "/* Dark ground anchor: verify light ink contrast (>= 4.5:1) */"
            text_ink = "#EAE5DA"
            hairline = mix_hex(surface, text_ink, 0.80)
            ink = text_ink
        else:
            surface_note = "/* Matte mineral light ground (no glaring #FFFFFF / SaaS gradients) */"

        swatch_comments = "\n".join(
            f"  /* {p['name']}: {p['hex']} */" for p in item["palette"]
        )
        blocks.append(
            "\n".join(
                [
                    f"/* atelier Mode B tokens — {item['artist']} ({item['artist_years']}), {item['title']} ({item['year']}) */",
                    f"/* Collection: {item['collection']} | {item['rights']['source_url']} */",
                    surface_note,
                    ":root {",
                    swatch_comments,
                    f"  --atelier-surface: {surface};",
                    f"  --atelier-muted: {muted};",
                    f"  --atelier-accent: {accent};",
                    f"  --atelier-ink: {ink};",
                    f"  --atelier-hairline: {hairline};",
                    "  --atelier-ma-section: clamp(4rem, 9vw, 7rem);",
                    "  --atelier-ma-gutter: clamp(1.5rem, 4vw, 3.5rem);",
                    "}",
                ]
            )
        )
    return "\n\n".join(blocks)


def render_lang_block(data: dict[str, Any], heading_suffix: str = "") -> list[str]:
    vg = data["visual_grammar"]
    tensions = " / ".join(data["emotional_tensions"])
    lines = []
    if heading_suffix:
        lines.append(f"#### {heading_suffix}")
    lines.extend(
        [
            f"- **Historical Moment**: {data['historical_moment']}",
            f"- **Emotional Tensions**: {tensions}",
            "- **Visual Grammar**:",
            f"  - Light & Atmosphere: {vg['light_and_atmosphere']}",
            f"  - Brushwork & Edge: {vg['brushwork_and_edge']}",
            f"  - Space & Composition: {vg['space_and_composition']}",
            f"  - Color Restraint: {vg['color_restraint']}",
            f"- **Anti-Slop Note**: {data['anti_slop_note']}",
            f"- **VTS Entry Question**: {data['vts_entry_question']}",
        ]
    )
    return lines


def format_markdown(items: list[dict[str, Any]], lang: str) -> str:
    blocks: list[str] = []
    for item in items:
        swatches = ", ".join(f"{p['name']} `{p['hex']}`" for p in item["palette"])
        lines = [
            f"### {item['title']} — {item['artist']} ({item['artist_years']})",
            f"- **ID / Year / Region**: `{item['id']}` · {item['year']} · `{item['region']}` · `{item['emotion_group']}`",
        ]
        if lang == "zh":
            lines.extend(render_lang_block(item))
        elif lang == "en":
            lines.extend(render_lang_block(item["en"]))
        else:
            lines.extend(render_lang_block(item, "繁體中文 (zh-TW)"))
            lines.extend(render_lang_block(item["en"], "English (en)"))

        lines.extend(
            [
                f"- **Mineral Palette**: {swatches}",
                f"- **Credit Line**: {format_citation(item)}",
            ]
        )
        blocks.append("\n".join(lines))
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
    en = item.get("en", {})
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
            en.get("historical_moment", ""),
            en.get("anti_slop_note", ""),
            en.get("vts_entry_question", ""),
            *en.get("emotional_tensions", []),
            *en.get("visual_grammar", {}).values(),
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
    parser.add_argument("--search", help="Case-insensitive bilingual search across canon fields.")
    parser.add_argument(
        "--lang",
        choices=("zh", "en", "both"),
        default="zh",
        help="Language for markdown output (default: zh).",
    )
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
        choices=("markdown", "json", "citation", "css"),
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
    elif args.output_format == "css":
        print(format_css(selected))
    else:
        print(format_markdown(selected, args.lang))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
