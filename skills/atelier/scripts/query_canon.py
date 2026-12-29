#!/usr/bin/env python3
"""Zero-dependency backstage filter CLI for bynanci/atelier.

Filters references/canon.json deterministically so agents and creators can
retrieve 1-3 resonant public-domain artworks in Traditional Chinese, English,
or bilingual mode, and export Mode B mineral palette tokens in:
- CSS custom properties (`--format css`, WCAG 2.1 AA normative + APCA Lc informational)
- W3C Design Tokens 2025.10 (`--format dtcg`, native OKLCH + hex fallback, or
  `--dtcg-compat hex` for legacy Style Dictionary v4)
- Tailwind CSS v4 (`--format tailwind`, top-level `@theme` with `oklch(...)`
  and sibling `@supports not (color: oklch(0 0 0))` hex fallback)
"""

from __future__ import annotations

import argparse
import json
import math
import re
import unicodedata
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


def _cbrt(x: float) -> float:
    """Python 3.10-compatible real cube root (avoids 3.11-only math.cbrt)."""
    return math.copysign(abs(x) ** (1.0 / 3.0), x)


def _hex_to_srgb_unit(hex_color: str) -> tuple[float, float, float]:
    hx = hex_color.lstrip("#")
    return (
        int(hx[0:2], 16) / 255.0,
        int(hx[2:4], 16) / 255.0,
        int(hx[4:6], 16) / 255.0,
    )


def hex_to_luminance(hex_color: str) -> float:
    r, g, b = _hex_to_srgb_unit(hex_color)

    def linear(c: float) -> float:
        return c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4

    return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b)


def hex_to_oklch(hex_color: str) -> tuple[float, float, float | None]:
    """Convert 6-digit sRGB hex to OKLCH (L in [0, 1], C >= 0, H in [0, 360) or None).

    Uses Björn Ottosson's exact sRGB -> linear sRGB (IEC 61966-2-1 0.04045) ->
    LMS -> OKLab -> OKLCH transformation in pure Python 3.10+ stdlib.
    Returns H=None for achromatic colors (C < 1e-6) per W3C DTCG 2025.10 §4.1.1.
    """
    r, g, b = _hex_to_srgb_unit(hex_color)

    def srgb_to_linear(c: float) -> float:
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4

    lr, lg, lb = srgb_to_linear(r), srgb_to_linear(g), srgb_to_linear(b)

    l_lms = 0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb
    m_lms = 0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb
    s_lms = 0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb

    l_, m_, s_ = _cbrt(l_lms), _cbrt(m_lms), _cbrt(s_lms)

    L = 0.2104542553 * l_ + 0.7936177850 * m_ - 0.0040720468 * s_
    a = 1.9779984951 * l_ - 2.4285922050 * m_ + 0.4505937099 * s_
    b_lab = 0.0259040371 * l_ + 0.7827717662 * m_ - 0.8086757660 * s_

    L = round(max(0.0, min(1.0, L)), 4)
    C = math.hypot(a, b_lab)
    if C < 1e-6:
        return (L, 0.0, None)
    H = round(math.degrees(math.atan2(b_lab, a)) % 360.0, 2)
    if H >= 360.0:
        H = 0.0
    return (L, round(C, 4), H)


def format_oklch_css(hex_color: str) -> str:
    L, C, H = hex_to_oklch(hex_color)
    hue = 0.0 if H is None else H
    return f"oklch({L:.4f} {C:.4f} {hue:.2f})"


def apca_contrast(text_hex: str, bg_hex: str) -> float:
    """Compute informational APCA-W3 0.0.98G-4g polarity-aware Lc value.

    Positive Lc indicates dark text on a light background (BoW); negative Lc
    indicates light text on a dark background (WoB). WCAG 2.1 AA remains the
    normative CI gate.
    """
    tr, tg, tb = _hex_to_srgb_unit(text_hex)
    br, bg, bb = _hex_to_srgb_unit(bg_hex)

    def y_apca(r: float, g: float, b: float) -> float:
        y = (
            0.2126729 * (r**2.4)
            + 0.7151522 * (g**2.4)
            + 0.0721750 * (b**2.4)
        )
        if y < 0.022:
            y += (0.022 - y) ** 1.414
        return y

    yt = y_apca(tr, tg, tb)
    yb = y_apca(br, bg, bb)

    if abs(yb - yt) < 0.0005:
        return 0.0

    if yb > yt:
        sapc = ((yb**0.56) - (yt**0.57)) * 1.14
        if sapc < 0.1:
            return 0.0
        return round((sapc - 0.027) * 100.0, 2)

    sapc = ((yb**0.65) - (yt**0.62)) * 1.14
    if sapc > -0.1:
        return 0.0
    return round((sapc + 0.027) * 100.0, 2)


def apca_band(abs_lc: float) -> str:
    if abs_lc >= 90.0:
        return "fluent body text"
    if abs_lc >= 75.0:
        return "body text"
    if abs_lc >= 60.0:
        return "large/content text"
    if abs_lc >= 45.0:
        return "headings/UI only"
    return "decorative/non-text"


def mix_hex(hex_a: str, hex_b: str, weight_a: float) -> str:
    ha, hb = hex_a.lstrip("#"), hex_b.lstrip("#")
    wa = max(0.0, min(1.0, weight_a))
    wb = 1.0 - wa
    rgb = [
        round(int(ha[i : i + 2], 16) * wa + int(hb[i : i + 2], 16) * wb)
        for i in (0, 2, 4)
    ]
    return f"#{rgb[0]:02X}{rgb[1]:02X}{rgb[2]:02X}"


def contrast_ratio(hex_a: str, hex_b: str) -> float:
    la = hex_to_luminance(hex_a)
    lb = hex_to_luminance(hex_b)
    hi, lo = (la, lb) if la >= lb else (lb, la)
    return (hi + 0.05) / (lo + 0.05)


def ensure_contrast(surface: str, ink: str, min_ratio: float = 4.5) -> str:
    if contrast_ratio(surface, ink) >= min_ratio:
        return ink
    target = "#1C1B19" if hex_to_luminance(surface) >= 0.25 else "#F2EFE8"
    for step in range(1, 21):
        candidate = mix_hex(target, ink, step / 20.0)
        if contrast_ratio(surface, candidate) >= min_ratio:
            return candidate
    return target


def resolve_palette_tokens(item: dict[str, Any]) -> dict[str, Any]:
    """Derive Mode B mineral palette semantic tokens and dual WCAG/APCA contrast metrics."""
    ordered = sorted(item["palette"], key=lambda s: hex_to_luminance(s["hex"]), reverse=True)
    second_lum = hex_to_luminance(ordered[1]["hex"]) if len(ordered) > 1 else 0.0
    is_dark = hex_to_luminance(ordered[0]["hex"]) < 0.25 or second_lum < 0.16

    if is_dark:
        surface = ordered[-1]["hex"]
        muted = ordered[-2]["hex"] if len(ordered) > 1 else surface
        accent = ordered[0]["hex"]
        ink = ensure_contrast(surface, "#EAE5DA", 4.5)
        hairline = mix_hex(surface, ink, 0.78)
        ground_note = "/* Dark chiaroscuro/nocturne mineral ground (no neon/SaaS gradients) */"
    else:
        surface = ordered[0]["hex"]
        muted = ordered[1]["hex"] if len(ordered) > 1 else surface
        accent = ordered[-2]["hex"] if len(ordered) > 2 else muted
        ink = ensure_contrast(surface, ordered[-1]["hex"], 4.5)
        hairline = mix_hex(surface, ink, 0.80)
        ground_note = "/* Matte mineral light ground (no glaring #FFFFFF / SaaS gradients) */"

    cr = contrast_ratio(surface, ink)
    wcag_tier = "WCAG AAA" if cr >= 7.0 else "WCAG AA"
    ink_lc = apca_contrast(ink, surface)
    accent_lc = apca_contrast(accent, surface)
    ink_abs_lc = round(abs(ink_lc), 1)
    accent_abs_lc = round(abs(accent_lc), 1)
    return {
        "surface": surface,
        "muted": muted,
        "accent": accent,
        "ink": ink,
        "hairline": hairline,
        "is_dark": is_dark,
        "ground_note": ground_note,
        "wcag_contrast": cr,
        "wcag_tier": wcag_tier,
        "apca_lc": ink_lc,
        "apca_ink_lc": ink_lc,
        "apca_ink_abs_lc": ink_abs_lc,
        "apca_ink_band": apca_band(ink_abs_lc),
        "apca_accent_lc": accent_lc,
        "apca_accent_abs_lc": accent_abs_lc,
        "apca_accent_band": apca_band(accent_abs_lc),
        "palette": item["palette"],
    }


resolve_tokens = resolve_palette_tokens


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
        t = resolve_palette_tokens(item)
        swatch_comments = "\n".join(
            f"  /* {p['name']}: {p['hex']} ({format_oklch_css(p['hex'])}) */"
            for p in item["palette"]
        )
        blocks.append(
            "\n".join(
                [
                    f"/* atelier Mode B tokens — {item['artist']} ({item['artist_years']}), {item['title']} ({item['year']}) */",
                    f"/* Collection: {item['collection']} | {item['rights']['source_url']} */",
                    t["ground_note"],
                    (
                        f"/* Verified surface/ink contrast: {t['wcag_contrast']:.2f}:1 ({t['wcag_tier']}) "
                        f"| APCA ink Lc {t['apca_ink_lc']:+.1f} (|Lc| {t['apca_ink_abs_lc']:.1f}, {t['apca_ink_band']}), "
                        f"accent Lc {t['apca_accent_lc']:+.1f} ({t['apca_accent_band']}) [informational] */"
                    ),
                    ":root {",
                    swatch_comments,
                    f"  --atelier-surface: {t['surface']}; /* {format_oklch_css(t['surface'])} */",
                    f"  --atelier-muted: {t['muted']}; /* {format_oklch_css(t['muted'])} */",
                    f"  --atelier-accent: {t['accent']}; /* {format_oklch_css(t['accent'])} */",
                    f"  --atelier-ink: {t['ink']}; /* {format_oklch_css(t['ink'])} */",
                    f"  --atelier-hairline: {t['hairline']}; /* {format_oklch_css(t['hairline'])} */",
                    "  --atelier-ma-section: clamp(4rem, 9vw, 7rem);",
                    "  --atelier-ma-gutter: clamp(1.5rem, 4vw, 3.5rem);",
                    "}",
                ]
            )
        )
    return "\n\n".join(blocks)


def _dtcg_color_token(hex_color: str, description: str, compat: str) -> dict[str, Any]:
    L, C, H = hex_to_oklch(hex_color)
    dtcg_components: list[float | str] = [L, C, "none" if H is None else H]
    if compat == "hex":
        return {
            "$type": "color",
            "$value": hex_color,
            "$description": description,
            "$extensions": {
                "dev.bynanci.atelier": {
                    "oklch": {"colorSpace": "oklch", "components": dtcg_components},
                    "css": format_oklch_css(hex_color),
                }
            },
        }
    return {
        "$type": "color",
        "$value": {
            "colorSpace": "oklch",
            "components": dtcg_components,
            "hex": hex_color.lower(),
        },
        "$description": description,
    }


def _dtcg_dimension_token(value: float | int, unit: str, fluid: str, description: str, compat: str) -> dict[str, Any]:
    dim_value: Any = f"{value}{unit}" if compat == "hex" else {"value": value, "unit": unit}
    return {
        "$type": "dimension",
        "$value": dim_value,
        "$description": description,
        "$extensions": {
            "dev.bynanci.atelier": {"fluid": fluid},
        },
    }


def _build_dtcg_artwork(item: dict[str, Any], compat: str) -> dict[str, Any]:
    t = resolve_palette_tokens(item)
    palette_group: dict[str, Any] = {}
    for idx, swatch in enumerate(item["palette"], start=1):
        palette_group[f"swatch-{idx}"] = _dtcg_color_token(
            swatch["hex"],
            f"Mineral swatch: {swatch['name']}",
            compat,
        )

    ext_meta: dict[str, Any] = {
        "spec": "dtcg-2025.10" if compat == "2025.10" else "dtcg-compat-hex",
        "mediaType": "application/design-tokens+json",
        "compat": compat,
        "id": item["id"],
        "artist": item["artist"],
        "title": item["title"],
        "year": item["year"],
        "region": item["region"],
        "emotion_group": item["emotion_group"],
        "collection": item["collection"],
        "rights_status": item["rights"]["status"],
        "source_url": item["rights"]["source_url"],
        "ground": "dark" if t["is_dark"] else "light",
        "contrast": {
            "wcag_ratio": round(t["wcag_contrast"], 2),
            "wcag_tier": t["wcag_tier"],
            "apca_ink_lc": round(t["apca_ink_lc"], 1),
            "apca_ink_abs_lc": t["apca_ink_abs_lc"],
            "apca_ink_band": t["apca_ink_band"],
            "apca_accent_lc": round(t["apca_accent_lc"], 1),
            "apca_accent_abs_lc": t["apca_accent_abs_lc"],
            "apca_accent_band": t["apca_accent_band"],
            "apca_polarity": "WoB" if t["apca_ink_lc"] < 0 else "BoW",
            "normative": "WCAG 2.1 AA (>= 4.5:1); APCA-W3 0.0.98G-4g Lc is informational",
        },
    }
    if item["rights"].get("iiif_manifest"):
        ext_meta["iiif_manifest"] = item["rights"]["iiif_manifest"]
    if item["rights"].get("detail_crop_url"):
        ext_meta["detail_crop_url"] = item["rights"]["detail_crop_url"]

    return {
        "$description": (
            f"Atelier Mode B tokens — {item['artist']} ({item['artist_years']}), "
            f"{item['title']} ({item['year']}). {item['collection']}. "
            f"{item['rights']['status']} ({item['rights']['source_url']})"
        ),
        "$extensions": {
            "dev.bynanci.atelier": ext_meta,
        },
        "color": {
            "$type": "color",
            "atelier": {
                "surface": _dtcg_color_token(t["surface"], "Primary matte mineral ground", compat),
                "muted": _dtcg_color_token(t["muted"], "Secondary quiet mineral surface", compat),
                "accent": _dtcg_color_token(t["accent"], "Restrained focal mineral accent", compat),
                "ink": _dtcg_color_token(
                    t["ink"],
                    (
                        f"Verified primary ink ({t['wcag_contrast']:.2f}:1 {t['wcag_tier']}, "
                        f"APCA Lc {t['apca_ink_lc']:+.1f} / {t['apca_ink_band']})"
                    ),
                    compat,
                ),
                "hairline": _dtcg_color_token(t["hairline"], "Quiet 1px structural divider", compat),
            },
            "palette": palette_group,
        },
        "spacing": {
            "atelier": {
                "ma-section": _dtcg_dimension_token(
                    4,
                    "rem",
                    "clamp(4rem, 9vw, 7rem)",
                    "Minimum breathing space between sections (fluid: clamp(4rem, 9vw, 7rem))",
                    compat,
                ),
                "ma-gutter": _dtcg_dimension_token(
                    1.5,
                    "rem",
                    "clamp(1.5rem, 4vw, 3.5rem)",
                    "Minimum horizontal gutter (fluid: clamp(1.5rem, 4vw, 3.5rem))",
                    compat,
                ),
            }
        },
    }


def format_dtcg(items: list[dict[str, Any]], compat: str = "2025.10") -> str:
    """Export W3C Design Tokens 2025.10 JSON (application/design-tokens+json)."""
    if len(items) == 1:
        payload = _build_dtcg_artwork(items[0], compat)
    else:
        payload = {
            "$description": "Atelier Mode B multi-artwork W3C DTCG 2025.10 token bundle",
            "$extensions": {
                "dev.bynanci.atelier": {
                    "spec": "dtcg-2025.10" if compat == "2025.10" else "dtcg-compat-hex",
                    "mediaType": "application/design-tokens+json",
                    "compat": compat,
                    "count": len(items),
                }
            },
            "artworks": {item["id"]: _build_dtcg_artwork(item, compat) for item in items},
        }
    return json.dumps(payload, indent=2, ensure_ascii=False)


def format_tailwind(items: list[dict[str, Any]]) -> str:
    """Export Tailwind CSS v4 top-level @theme blocks with OKLCH + sibling hex fallback."""
    multi = len(items) > 1
    blocks: list[str] = []
    for item in items:
        t = resolve_palette_tokens(item)
        prefix = f"atelier-{item['id']}" if multi else "atelier"
        swatch_comments = "\n".join(
            f"  /* {p['name']}: {p['hex']} ({format_oklch_css(p['hex'])}) */"
            for p in item["palette"]
        )
        blocks.append(
            "\n".join(
                [
                    f"/* atelier Tailwind v4 @theme — {item['artist']} ({item['artist_years']}), {item['title']} ({item['year']}) */",
                    f"/* Collection: {item['collection']} | {item['rights']['source_url']} */",
                    t["ground_note"],
                    (
                        f"/* Verified surface/ink contrast: {t['wcag_contrast']:.2f}:1 ({t['wcag_tier']}) "
                        f"| APCA ink Lc {t['apca_ink_lc']:+.1f} (|Lc| {t['apca_ink_abs_lc']:.1f}, {t['apca_ink_band']}), "
                        f"accent Lc {t['apca_accent_lc']:+.1f} ({t['apca_accent_band']}) [informational] */"
                    ),
                    "@theme {",
                    swatch_comments,
                    f"  --color-{prefix}-surface: {format_oklch_css(t['surface'])}; /* {t['surface']} */",
                    f"  --color-{prefix}-muted: {format_oklch_css(t['muted'])}; /* {t['muted']} */",
                    f"  --color-{prefix}-accent: {format_oklch_css(t['accent'])}; /* {t['accent']} */",
                    f"  --color-{prefix}-ink: {format_oklch_css(t['ink'])}; /* {t['ink']} */",
                    f"  --color-{prefix}-hairline: {format_oklch_css(t['hairline'])}; /* {t['hairline']} */",
                    f"  --spacing-{prefix}-ma-section: clamp(4rem, 9vw, 7rem);",
                    f"  --spacing-{prefix}-ma-gutter: clamp(1.5rem, 4vw, 3.5rem);",
                    "}",
                    "",
                    "@supports not (color: oklch(0 0 0)) {",
                    "  :root {",
                    f"    --color-{prefix}-surface: {t['surface']};",
                    f"    --color-{prefix}-muted: {t['muted']};",
                    f"    --color-{prefix}-accent: {t['accent']};",
                    f"    --color-{prefix}-ink: {t['ink']};",
                    f"    --color-{prefix}-hairline: {t['hairline']};",
                    "  }",
                    "}",
                ]
            )
        )
    return "\n\n".join(blocks)


def render_lang_block(data: dict[str, Any], heading_suffix: str = "") -> list[str]:
    vg = data["visual_grammar"]
    at = data.get("artist_thinking") or {}
    pm = data.get("physical_medium") or {}
    tensions = " / ".join(data["emotional_tensions"])
    lines = []
    if heading_suffix:
        lines.append(f"#### {heading_suffix}")
    lines.append(f"- **Historical Moment**: {data['historical_moment']}")
    if at:
        lines.extend(
            [
                "- **Artist Thinking & Studio Practice**:",
                f"  - Core Philosophy: {at['core_philosophy']}",
                f"  - Primary Voice / Text: {at['primary_voice_or_text']}",
                f"  - Lived Context & Habit: {at['lived_context_and_habit']}",
            ]
        )
    if pm:
        preset_tag = f" (`{pm['medium_preset']}`)" if pm.get("medium_preset") else ""
        lines.extend(
            [
                f"- **Physical Medium & Hand-Painted Tactility{preset_tag}**:",
                f"  - Support: {pm['support']}",
                f"  - Pigment & Binder: {pm['pigment_and_binder']}",
                f"  - Tactile Signature: {pm['tactile_signature']}",
            ]
        )
    lines.extend(
        [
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
            *item.get("artist_thinking", {}).values(),
            *item.get("physical_medium", {}).values(),
            item["anti_slop_note"],
            item["vts_entry_question"],
            *item["emotional_tensions"],
            *item["visual_grammar"].values(),
            *(p["name"] for p in item["palette"]),
            en.get("historical_moment", ""),
            *en.get("artist_thinking", {}).values(),
            *en.get("physical_medium", {}).values(),
            en.get("anti_slop_note", ""),
            en.get("vts_entry_question", ""),
            *en.get("emotional_tensions", []),
            *en.get("visual_grammar", {}).values(),
        ]
    ).lower()
    return kw in haystack


# Keep this tiny, deterministic ranking in sync with gallery/reading.js.
# No embeddings, requests, saved passages or fallback mood for unknown language.
_DESCRIPTION_NEGATION = re.compile(
    r"(?:不是|不要|不像|沒有|并非|並非|不再|不想|不太|不|没|沒有了|别|別)(?:要|有|很|那麼|感到|覺得|是|再)?\s*$"
    r"|\b(?:no|not|without|never|don't|do not|isn't|aren't|wasn't|is not|don't want)"
    r"(?: (?:a|an|any|really|so|that|very|feel|feeling|like|to be))?\s+$"
)
MAX_DESCRIPTION = 4096


def _cue_strength(text: str, cues: list[str]) -> int:
    """Prefer independent details over nested synonyms, ignoring local negations."""
    matches = []
    for cue in cues:
        start = text.find(cue)
        while start >= 0:
            end = start + len(cue)
            if not (
                (cue[0].isascii() and start and text[start - 1] in "abcdefghijklmnopqrstuvwxyz")
                or (cue[-1].isascii() and text[end:end + 1] and text[end] in "abcdefghijklmnopqrstuvwxyz")
                or _DESCRIPTION_NEGATION.search(text[max(0, start - 40):start])
            ):
                matches.append((start, end))
                break
            start = text.find(cue, end)

    score = 0
    last_end = 0
    for start, end in sorted(matches, key=lambda m: (m[0], -m[1])):
        if start >= last_end:
            score += 2 + min(4, len(text[start:end].split()) if text[start].isascii() else end - start)
            last_end = end
    return score


def find_resonance(entries: list[dict[str, Any]], description: str) -> dict[str, Any] | None:
    """Select one optional curatorial note. Never put the input in the result."""
    if not isinstance(description, str) or not description.strip() or len(description) > MAX_DESCRIPTION:
        raise ValueError(f"description must contain 1–{MAX_DESCRIPTION} characters and cannot be blank.")
    text = " ".join(unicodedata.normalize("NFKC", description).lower().replace("’", "'").split())
    # An explicit gesture alone should not change the supporting artwork.
    if re.search(r"[一二兩三123]筆|\b(?:one|two|three|[123]|a) (?:[a-z]+ ){0,3}(?:brush ?)?strokes?\b", text):
        # Do not discard a later, unrelated subject ("my suitcase feels heavy").
        active = False

        def cues(match):
            nonlocal active
            phrase = match[0].strip()
            counted = re.search(r"[一二兩三123]筆|\b(?:one|two|three|[123]|a) (?:[a-z]+ ){0,3}(?:brush ?)?strokes?\b", phrase)
            named = re.search(r"第\s*[一二三123]\s*[筆道條]|最後(?:一)?[筆道條]|\b(?:first|second|third|last)\b", phrase)
            direction = re.match(r"再|然後|接著|先|慢慢|請|有點|稍微|非常|很|別|不要|不必|不用|繼續|把它|讓它|畫|用|手(?=停|頓|壓|按)|一重一輕|一輕一重|輕|重|快|慢|粗|細|橫|豎|停|頓|稍停|向|往|朝|提|逆|回|壓|飛白|乾[筆斷]|"
                                 r"(?:(?:then|and|please|very|a little|make it|keep it|do not|don't|don't ever|never|no) )*(?:(?:one|the other)(?: is)? (?:heavy|light)$|start (?:light|heavy)|pauses?|stops?|flicks?|lifts?|hooks?|reverse|heavy|light|slow|slowly|quick|quickly|fast|soft|softly|hard|firm|press|halfway|dry|thin|fine|thick|up|down|left|right|hold|hesitate|turn|complete|go|draw)\b", phrase)
            active = bool(counted or (active and (named or direction)))
            return re.sub(r"(?:停在?|只畫|畫到|走到)一半|停一下|很[輕重]|\bheavy\b", " ", match[0]) if active else match[0]

        text = re.sub(r"[^,、。!?…;\n|/.]+", cues, text)
    notes = json.loads((CANON_PATH.parent / "emotions/resonances.json").read_text(encoding="utf-8"))
    groups = notes["groups"]
    group_scores = {key: _cue_strength(text, d["cues"]) for key, d in groups.items()}
    best = 0
    choice = None
    for entry in entries:
        aid = entry["id"]
        group = entry["emotion_group"]
        note = notes["works"][aid]
        detail = _cue_strength(text, note["cues"])
        strength = 3 * detail + group_scores[group]
        if strength and aid == groups[group]["anchor"]:
            strength += 1
        if strength > best:
            best = strength
            choice = {k: entry[k] for k in (
                "id", "title", "artist", "artist_years", "year", "collection", "rights", "palette", "region", "emotion_group"
            )}
            choice["note"] = {lang: note[lang] for lang in ("zh", "en")}
    return choice


def format_resonance(choice: dict[str, Any] | None, lang: str) -> str:
    notes = choice["note"] if choice else {
        "zh": "暫不引畫。把原話裡的間隔、重複和斷點直接留在紙上。",
        "en": "No close reference. Keep the gaps, repetitions and breaks of the original on the page.",
    }
    parts = [notes[k] for k in ("zh", "en") if lang in ("both", k)]
    if choice:
        parts.append(format_citation(choice))
    return "\n\n".join(parts)


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Deterministically filter Atelier's public-domain canon (hard-capped at 1-3 works)."
    )
    parser.add_argument(
        "--describe", metavar="TEXT", help="One optional artist note for a free description. Use - for stdin."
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
        choices=("markdown", "json", "citation", "css", "dtcg", "tailwind"),
        default="markdown",
        help="Output format (default: markdown).",
    )
    parser.add_argument(
        "--dtcg-compat",
        choices=("2025.10", "hex"),
        default="2025.10",
        help=(
            "Color/dimension encoding for --format dtcg: native 2025.10 OKLCH object + {value,unit} "
            "(Style Dictionary v5.3+ GA) or hex/string compat for legacy Style Dictionary v4 (default: 2025.10)."
        ),
    )
    return parser.parse_args()


def main() -> int:
    args = parse_args()

    if args.dtcg_compat != "2025.10" and args.output_format != "dtcg":
        print("ERROR: --dtcg-compat can only be used with --format dtcg.", file=sys.stderr)
        return 2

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

    if args.describe is not None:
        raw = sys.stdin.read(MAX_DESCRIPTION + 1) if args.describe == "-" else args.describe
        try:
            choice = find_resonance(filtered, raw)
        except ValueError as exc:
            print(f"ERROR: {exc}", file=sys.stderr)
            return 2
        if args.output_format == "markdown":
            print(format_resonance(choice, args.lang))
            return 0
        if not choice:
            if args.output_format == "json":
                print("[]")
                return 0
            print(format_resonance(None, args.lang), file=sys.stderr)
            return 1
        filtered = [choice]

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
    elif args.output_format == "dtcg":
        print(format_dtcg(selected, compat=args.dtcg_compat))
    elif args.output_format == "tailwind":
        print(format_tailwind(selected))
    else:
        print(format_markdown(selected, args.lang))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
