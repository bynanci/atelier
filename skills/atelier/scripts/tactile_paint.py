#!/usr/bin/env python3
"""Zero-dependency physical media & procedural painting tactility engine for bynanci/atelier.

Implements five pure-Python (stdlib-only) algorithms countering dead photographic / CGI
smoothness and restoring hand-painted physical craft:
  A. Kubelka-Munk two-flux subtractive pigment mixing (K/S reflectance space)
  B. Anisotropic paper/canvas tooth synthesis & capillary ink / tarashikomi diffusion
  C. Bristle kinematics, exponential ink depletion & dry-brush feibai (飛白) skipping
  D. Impasto & bas-relief heightfield normal perturbation under matte raking light
  E. Structure-preserving Kuwahara painterly simplification & focal edge decay

Usage:
  python3 skills/atelier/scripts/tactile_paint.py --id xu-wei-miscellaneous-flowers-1575 --format markdown
  python3 skills/atelier/scripts/tactile_paint.py --id rembrandt-jewish-bride-1667 --format css
  python3 skills/atelier/scripts/tactile_paint.py --id tohaku-pine-trees-1595 --format svg > study.svg
  python3 skills/atelier/scripts/tactile_paint.py --id tohaku-pine-trees-1595 --format stages --edition 3
  python3 skills/atelier/scripts/tactile_paint.py --id huang-tu-shui-water-buffalo-1930 --format json
  python3 skills/atelier/scripts/tactile_paint.py --self-test
"""

from __future__ import annotations

import argparse
import base64
import hashlib
import json
import math
import re
import struct
import sys
import unicodedata
import zlib
from array import array
from functools import lru_cache
from html import escape
from pathlib import Path
from typing import Any
from urllib.parse import quote

SKILL_ROOT = Path(__file__).resolve().parent.parent
CANON_PATH = SKILL_ROOT / "references" / "canon.json"

VALID_MEDIUM_PRESETS: tuple[str, ...] = (
    "raw_xuan_ink",
    "sized_silk_ink",
    "silver_foil_tarashikomi",
    "woodblock_bokashi",
    "buon_fresco_plaster",
    "oil_impasto_glaze",
    "chalk_matte_oil",
    "lithograph_laid_paper",
    "plaster_bas_relief",
)

MEDIUM_PRESETS: dict[str, dict[str, Any]] = {
    "raw_xuan_ink": {
        "label_zh": "生宣／韓紙水墨（高吸水性毛細暈滲與飛白）",
        "label_en": "Raw Xuan / Hanji Paper & Soot Ink (Capillary Bleed & Feibai)",
        "absorbency": 0.92,
        "drying_rate": 0.78,
        "seepage_rate": 0.92,
        "tooth_scale": 1.35,
        "fiber_anisotropy": 0.72,
        "tooth_pattern": "mulberry_fiber",
        "capillary_bleed": 0.85,
        "pigment_granulation": 0.62,
        "feibai_threshold": 0.54,
        "charcoal_bloom": 0.44,
        "edge_roughness": 0.78,
        "entry_taper": 0.17,
        "exit_taper": 0.21,
        "corner_overshoot": 0.028,
        "layer_glaze": 0.62,
        "impasto_height": 0.04,
        "raking_light_deg": (38.0, 52.0),
        "binder_specular": 0.01,
        "edge_softness_ratio": 0.78,
        "bare_ground_target": 0.55,
        "svg_turbulence_freq": "0.045 0.095",
        "svg_grain_opacity": 0.09,
        "anti_photo_rule_zh": "保留生宣纖維吸水毛邊、水氣先行於炭粒的淡暈，以及轉折處枯筆飛白，嚴禁平滑數位漸層與反光。",
        "anti_photo_rule_en": "Preserve mulberry-fiber capillary fringes, water-front halos, and dry-bristle feibai skips; forbid airbrushed gradients and glossy sheen.",
    },
    "sized_silk_ink": {
        "label_zh": "熟絹／繪絹水墨與礦物淡彩（細密絲紋與可控暈染）",
        "label_en": "Sized Silk & Mineral Ink Wash (Fine Weave & Controlled Wash)",
        "absorbency": 0.42,
        "drying_rate": 0.48,
        "seepage_rate": 0.34,
        "tooth_scale": 2.40,
        "fiber_anisotropy": 0.35,
        "tooth_pattern": "silk_weave",
        "capillary_bleed": 0.34,
        "pigment_granulation": 0.38,
        "feibai_threshold": 0.36,
        "charcoal_bloom": 0.14,
        "edge_roughness": 0.34,
        "entry_taper": 0.18,
        "exit_taper": 0.22,
        "corner_overshoot": 0.015,
        "layer_glaze": 0.74,
        "impasto_height": 0.06,
        "raking_light_deg": (35.0, 58.0),
        "binder_specular": 0.03,
        "edge_softness_ratio": 0.62,
        "bare_ground_target": 0.48,
        "svg_turbulence_freq": "0.14 0.14",
        "svg_grain_opacity": 0.06,
        "anti_photo_rule_zh": "呈現細密平織絹絲與層層積墨的溫潤過渡，提按起筆俐落而霧氣直接留白透出絹底，拒絕銳利相機細節。",
        "anti_photo_rule_en": "Let fine woven silk grain show through reserved mist bands, pairing crisp calligraphic lift-offs with soft layered washes.",
    },
    "silver_foil_tarashikomi": {
        "label_zh": "氧化銀箔與琳派垂込（濕中滴色礦物聚散）",
        "label_en": "Oxidized Silver Foil & Rinpa Tarashikomi (Wet-in-Wet Pooling)",
        "absorbency": 0.12,
        "drying_rate": 0.26,
        "seepage_rate": 0.10,
        "tooth_scale": 1.65,
        "fiber_anisotropy": 0.18,
        "tooth_pattern": "silver_leaf_grid",
        "capillary_bleed": 0.74,
        "pigment_granulation": 0.88,
        "feibai_threshold": 0.22,
        "charcoal_bloom": 0.16,
        "edge_roughness": 0.46,
        "entry_taper": 0.15,
        "exit_taper": 0.18,
        "corner_overshoot": 0.018,
        "layer_glaze": 0.70,
        "impasto_height": 0.10,
        "raking_light_deg": (42.0, 44.0),
        "binder_specular": 0.11,
        "edge_softness_ratio": 0.50,
        "bare_ground_target": 0.58,
        "svg_turbulence_freq": "0.06 0.06",
        "svg_grain_opacity": 0.08,
        "anti_photo_rule_zh": "保留非吸水氧化銀箔上的濕中滴色沉澱環紋（tarashikomi）與方格箔縫，絕非光滑鏡面金屬反光。",
        "anti_photo_rule_en": "Show wet-into-wet mineral flocculation rings and subtle leaf seams over matte oxidized silver—never chrome CGI reflection.",
    },
    "woodblock_bokashi": {
        "label_zh": "浮世繪木版與馬連手拭漸層（楮紙纖維壓痕）",
        "label_en": "Woodblock Print & Hand-Wiped Bokashi on Kozo Paper",
        "absorbency": 0.68,
        "drying_rate": 0.62,
        "seepage_rate": 0.58,
        "tooth_scale": 1.75,
        "fiber_anisotropy": 0.58,
        "tooth_pattern": "woodgrain_kozo",
        "capillary_bleed": 0.28,
        "pigment_granulation": 0.44,
        "feibai_threshold": 0.28,
        "charcoal_bloom": 0.28,
        "edge_roughness": 0.54,
        "entry_taper": 0.10,
        "exit_taper": 0.13,
        "corner_overshoot": 0.012,
        "layer_glaze": 0.48,
        "impasto_height": 0.08,
        "raking_light_deg": (32.0, 48.0),
        "binder_specular": 0.01,
        "edge_softness_ratio": 0.35,
        "bare_ground_target": 0.34,
        "svg_turbulence_freq": "0.03 0.16",
        "svg_grain_opacity": 0.08,
        "anti_photo_rule_zh": "強調雕版線條與手工馬連拭色（bokashi）的微微木紋與套色呼吸縫，拒絕平滑向量填充與高光渲染。",
        "anti_photo_rule_en": "Pair knife-carved keylines with slightly uneven hand-wiped bokashi woodgrain and kozo fiber impressions—never flat vector fills.",
    },
    "buon_fresco_plaster": {
        "label_zh": "濕石灰壁畫（礦物碳化入牆的純粹粉質啞光）",
        "label_en": "Buon Fresco on Wet Lime Plaster (Dead-Matte Mineral Absorption)",
        "absorbency": 0.84,
        "drying_rate": 0.86,
        "seepage_rate": 0.74,
        "tooth_scale": 1.20,
        "fiber_anisotropy": 0.14,
        "tooth_pattern": "lime_plaster",
        "capillary_bleed": 0.32,
        "pigment_granulation": 0.56,
        "feibai_threshold": 0.30,
        "charcoal_bloom": 0.40,
        "edge_roughness": 0.60,
        "entry_taper": 0.12,
        "exit_taper": 0.15,
        "corner_overshoot": 0.017,
        "layer_glaze": 0.44,
        "impasto_height": 0.14,
        "raking_light_deg": (40.0, 46.0),
        "binder_specular": 0.00,
        "edge_softness_ratio": 0.45,
        "bare_ground_target": 0.42,
        "svg_turbulence_freq": "0.075 0.075",
        "svg_grain_opacity": 0.09,
        "anti_photo_rule_zh": "保留石灰灰泥粉質吸光與細微一日工（giornata）接縫，零油亮反光、零人工聚光燈暈。",
        "anti_photo_rule_en": "Keep dead-matte chalky plaster absorption and subtle giornata trowel marks with zero glossy reflection.",
    },
    "oil_impasto_glaze": {
        "label_zh": "亞麻畫布油畫厚塗與透明罩染（受光浮雕脊線 × 暗部薄釉）",
        "label_en": "Linen Canvas Oil Impasto & Glaze (Raised Lit Ridges vs. Thin Shadows)",
        "absorbency": 0.25,
        "drying_rate": 0.16,
        "seepage_rate": 0.18,
        "tooth_scale": 2.05,
        "fiber_anisotropy": 0.48,
        "tooth_pattern": "linen_weave",
        "capillary_bleed": 0.16,
        "pigment_granulation": 0.42,
        "feibai_threshold": 0.42,
        "charcoal_bloom": 0.20,
        "edge_roughness": 0.62,
        "entry_taper": 0.12,
        "exit_taper": 0.16,
        "corner_overshoot": 0.023,
        "layer_glaze": 0.78,
        "impasto_height": 0.78,
        "raking_light_deg": (34.0, 32.0),
        "binder_specular": 0.12,
        "edge_softness_ratio": 0.66,
        "bare_ground_target": 0.22,
        "svg_turbulence_freq": "0.11 0.11",
        "svg_grain_opacity": 0.07,
        "anti_photo_rule_zh": "亮處保留明顯筆刷溝槽與畫刀厚塗微影（impasto），暗處則薄透露出粗亞麻布紋，拒絕像相片般均勻平滑。",
        "anti_photo_rule_en": "Build raised bristle and palette-knife impasto ridges in lit passages against thin transparent glazes showing canvas weave—never uniform camera smoothness.",
    },
    "chalk_matte_oil": {
        "label_zh": "吸油紙板／未上光啞光油彩與蛋彩（粉質乾燥零反光）",
        "label_en": "Chalk-Matte Lean Oil / Tempera on Absorbent Ground",
        "absorbency": 0.74,
        "drying_rate": 0.72,
        "seepage_rate": 0.48,
        "tooth_scale": 1.55,
        "fiber_anisotropy": 0.28,
        "tooth_pattern": "chalk_linen",
        "capillary_bleed": 0.22,
        "pigment_granulation": 0.68,
        "feibai_threshold": 0.48,
        "charcoal_bloom": 0.66,
        "edge_roughness": 0.76,
        "entry_taper": 0.13,
        "exit_taper": 0.17,
        "corner_overshoot": 0.021,
        "layer_glaze": 0.56,
        "impasto_height": 0.34,
        "raking_light_deg": (36.0, 42.0),
        "binder_specular": 0.01,
        "edge_softness_ratio": 0.72,
        "bare_ground_target": 0.32,
        "svg_turbulence_freq": "0.085 0.085",
        "svg_grain_opacity": 0.09,
        "anti_photo_rule_zh": "抽離油畫亮面清漆反光，呈現粉筆灰、刮擦土質與細碎乾點筆觸，邊緣柔和融入底色。",
        "anti_photo_rule_en": "Strip away glossy varnish glare in favor of dry chalky dabs, scraped mineral grit, and hushed lost edges.",
    },
    "lithograph_laid_paper": {
        "label_zh": "粗糙羅紋紙石版炭筆（紙紋峰谷跳白顆粒）",
        "label_en": "Lithograph Grease Crayon on Coarse Laid Paper",
        "absorbency": 0.62,
        "drying_rate": 0.82,
        "seepage_rate": 0.14,
        "tooth_scale": 2.25,
        "fiber_anisotropy": 0.80,
        "tooth_pattern": "laid_paper",
        "capillary_bleed": 0.08,
        "pigment_granulation": 0.92,
        "feibai_threshold": 0.66,
        "charcoal_bloom": 0.88,
        "edge_roughness": 0.92,
        "entry_taper": 0.13,
        "exit_taper": 0.18,
        "corner_overshoot": 0.026,
        "layer_glaze": 0.50,
        "impasto_height": 0.16,
        "raking_light_deg": (30.0, 50.0),
        "binder_specular": 0.00,
        "edge_softness_ratio": 0.54,
        "bare_ground_target": 0.45,
        "svg_turbulence_freq": "0.05 0.22",
        "svg_grain_opacity": 0.11,
        "anti_photo_rule_zh": "利用羅紋紙凹凸讓炭條自然斷裂跳白，形成粗礪黑白顆粒肌理，嚴禁數位高斯模糊或平滑灰階。",
        "anti_photo_rule_en": "Break charcoal strokes across coarse laid-paper ridges for granular black-and-white tooth—never smooth Gaussian grayscale.",
    },
    "plaster_bas_relief": {
        "label_zh": "原石膏／氧化青銅淺浮雕（公釐級實體高度場與斜側光）",
        "label_en": "Monochrome Plaster / Bronze Bas-Relief (Raking-Light Heightfield)",
        "absorbency": 0.55,
        "drying_rate": 0.68,
        "seepage_rate": 0.06,
        "tooth_scale": 1.15,
        "fiber_anisotropy": 0.20,
        "tooth_pattern": "plaster_relief",
        "capillary_bleed": 0.05,
        "pigment_granulation": 0.35,
        "feibai_threshold": 0.15,
        "charcoal_bloom": 0.10,
        "edge_roughness": 0.38,
        "entry_taper": 0.10,
        "exit_taper": 0.12,
        "corner_overshoot": 0.010,
        "layer_glaze": 0.24,
        "impasto_height": 0.94,
        "raking_light_deg": (26.0, 22.0),
        "binder_specular": 0.05,
        "edge_softness_ratio": 0.48,
        "bare_ground_target": 0.30,
        "svg_turbulence_freq": "0.065 0.065",
        "svg_grain_opacity": 0.07,
        "anti_photo_rule_zh": "完全以單色石膏或青銅包漿的淺浮雕起伏與斜側柔光塑造體量，留有泥塑刮刀溫厚刀痕，拒絕金屬鏡面 CGI 光澤。",
        "anti_photo_rule_en": "Form volume purely through shallow modeled heightfield ridges and warm raking light with clay-knife marks—never glossy metallic CGI.",
    },
}


# ---------------------------------------------------------------------------
# Algorithm A — 10-Band Spectral Kubelka-Munk Subtractive Pigment Mixing
# ---------------------------------------------------------------------------
# Visible spectrum bands (420..690 nm, 30 nm spacing) with partition-of-unity
# primary reflectance curves (R + G + B = 1 at every band) and exact dual
# projection back to linear sRGB. Uplifting sRGB into 10 spectral bands lets
# blue and yellow pigments overlap physically at 510-540 nm to mix into true
# mineral greens rather than dead 3-channel RGB grey.

_SPEC_R: tuple[float, ...] = (0.00, 0.00, 0.00, 0.00, 0.04, 0.28, 0.78, 1.00, 1.00, 1.00)
_SPEC_G: tuple[float, ...] = (0.00, 0.00, 0.08, 0.44, 0.80, 0.72, 0.22, 0.00, 0.00, 0.00)
_SPEC_B: tuple[float, ...] = (1.00, 1.00, 0.92, 0.56, 0.16, 0.00, 0.00, 0.00, 0.00, 0.00)


def _build_spectral_dual_projection() -> tuple[tuple[float, ...], ...]:
    curves = (_SPEC_R, _SPEC_G, _SPEC_B)
    gram = [
        [sum(curves[i][k] * curves[j][k] for k in range(10)) for j in range(3)]
        for i in range(3)
    ]
    a, b, c = gram[0]
    d, e, f = gram[1]
    g, h, i = gram[2]
    det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g)
    inv = (
        ((e * i - f * h) / det, (c * h - b * i) / det, (b * f - c * e) / det),
        ((f * g - d * i) / det, (a * i - c * g) / det, (c * d - a * f) / det),
        ((d * h - e * g) / det, (b * g - a * h) / det, (a * e - b * d) / det),
    )
    return tuple(
        tuple(sum(inv[ch][j] * curves[j][k] for j in range(3)) for k in range(10))
        for ch in range(3)
    )


_SPEC_DUAL_PROJ = _build_spectral_dual_projection()


def _hex_to_linear_rgb(hex_color: str) -> tuple[float, float, float]:
    h = hex_color.lstrip("#")
    out: list[float] = []
    for i in (0, 2, 4):
        c = int(h[i : i + 2], 16) / 255.0
        lin = c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
        out.append(lin)
    return (out[0], out[1], out[2])


def _linear_rgb_to_hex(rgb: tuple[float, float, float]) -> str:
    chars: list[str] = []
    for lin in rgb:
        clamped = max(0.0, min(1.0, lin))
        srgb = clamped * 12.92 if clamped <= 0.0031308 else 1.055 * (clamped ** (1.0 / 2.4)) - 0.055
        chars.append(f"{round(max(0.0, min(1.0, srgb)) * 255):02X}")
    return "#" + "".join(chars)


def _reflectance_to_ks(r: float) -> float:
    rc = max(0.004, min(0.996, r))
    return ((1.0 - rc) ** 2) / (2.0 * rc)


def _ks_to_reflectance(ks: float) -> float:
    k = max(0.0, ks)
    return max(0.0, min(1.0, 1.0 + k - math.sqrt(k * k + 2.0 * k)))


def kubelka_munk_mix(hex_a: str, hex_b: str, weight_b: float = 0.5) -> str:
    """Physically mix two mineral pigments subtractively in 10-band spectral K/S space."""
    w = max(0.0, min(1.0, weight_b))
    if w <= 0.0:
        return hex_a.upper()
    if w >= 1.0:
        return hex_b.upper()
    ra, ga, ba = _hex_to_linear_rgb(hex_a)
    rb, gb, bb = _hex_to_linear_rgb(hex_b)
    spec_mix = [
        _ks_to_reflectance(
            (1.0 - w) * _reflectance_to_ks(ra * _SPEC_R[k] + ga * _SPEC_G[k] + ba * _SPEC_B[k])
            + w * _reflectance_to_ks(rb * _SPEC_R[k] + gb * _SPEC_G[k] + bb * _SPEC_B[k])
        )
        for k in range(10)
    ]
    rgb_out = (
        max(0.0, min(1.0, sum(_SPEC_DUAL_PROJ[0][k] * spec_mix[k] for k in range(10)))),
        max(0.0, min(1.0, sum(_SPEC_DUAL_PROJ[1][k] * spec_mix[k] for k in range(10)))),
        max(0.0, min(1.0, sum(_SPEC_DUAL_PROJ[2][k] * spec_mix[k] for k in range(10)))),
    )
    return _linear_rgb_to_hex(rgb_out)


def srgb_linear_mix(hex_a: str, hex_b: str, weight_b: float = 0.5) -> str:
    """Naive sRGB channel lerp (kept purely for contrast against Kubelka-Munk physics)."""
    w = max(0.0, min(1.0, weight_b))
    ha = hex_a.lstrip("#")
    hb = hex_b.lstrip("#")
    vals = [
        round(int(ha[i : i + 2], 16) * (1.0 - w) + int(hb[i : i + 2], 16) * w)
        for i in (0, 2, 4)
    ]
    return "#{:02X}{:02X}{:02X}".format(*vals)


def compute_palette_km_mixes(palette: list[dict[str, str]]) -> list[dict[str, Any]]:
    """Compute key subtractive Kubelka-Munk pigment mixtures for an artwork's palette."""
    if len(palette) < 2:
        return []
    # Pair ground (0) with accent/mid (1..n-2) and darkest ink (-1), plus chromatic pair if >= 3 swatches
    pairs: list[tuple[int, int, str]] = [
        (0, len(palette) - 1, "ground_x_ink"),
        (0, 1, "ground_x_midtone"),
    ]
    if len(palette) >= 3:
        pairs.append((1, len(palette) - 2 if len(palette) >= 4 else len(palette) - 1, "midtone_x_accent"))

    seen: set[tuple[int, int]] = set()
    mixes: list[dict[str, Any]] = []
    for i, j, role in pairs:
        if i == j or (i, j) in seen:
            continue
        seen.add((i, j))
        a = palette[i]
        b = palette[j]
        mixes.append(
            {
                "role": role,
                "from": a,
                "to": b,
                "km_25": kubelka_munk_mix(a["hex"], b["hex"], 0.25),
                "km_50": kubelka_munk_mix(a["hex"], b["hex"], 0.50),
                "km_75": kubelka_munk_mix(a["hex"], b["hex"], 0.75),
                "srgb_50_naive": srgb_linear_mix(a["hex"], b["hex"], 0.50),
            }
        )
    return mixes


# ---------------------------------------------------------------------------
# Algorithm B — Deterministic Support Tooth & Capillary Ink Diffusion
# ---------------------------------------------------------------------------

def _hash01(ix: int, iy: int, seed: int) -> float:
    n = (ix * 374761393 + iy * 668265263 + seed * 1442695041) & 0xFFFFFFFF
    n = ((n ^ (n >> 13)) * 1274126177) & 0xFFFFFFFF
    n = n ^ (n >> 16)
    return n / 4294967295.0


def _value_noise(x: float, y: float, seed: int) -> float:
    ix = math.floor(x)
    iy = math.floor(y)
    fx = x - ix
    fy = y - iy
    ux = fx * fx * (3.0 - 2.0 * fx)
    uy = fy * fy * (3.0 - 2.0 * fy)
    v00 = _hash01(ix, iy, seed)
    v10 = _hash01(ix + 1, iy, seed)
    v01 = _hash01(ix, iy + 1, seed)
    v11 = _hash01(ix + 1, iy + 1, seed)
    return (v00 * (1.0 - ux) + v10 * ux) * (1.0 - uy) + (v01 * (1.0 - ux) + v11 * ux) * uy


def generate_tooth_field(
    width: int,
    height: int,
    preset: dict[str, Any],
    seed: int = 17,
) -> list[list[float]]:
    """Synthesize a physical paper/silk/linen/plaster tooth heightfield in [0, 1]."""
    scale = float(preset["tooth_scale"])
    aniso = float(preset["fiber_anisotropy"])
    pattern = str(preset["tooth_pattern"])
    grid: list[list[float]] = []

    for y in range(height):
        row: list[float] = []
        for x in range(width):
            nx = x / max(1.0, width / (6.0 * scale))
            ny = y / max(1.0, height / (6.0 * scale))
            base = (
                0.55 * _value_noise(nx, ny, seed)
                + 0.30 * _value_noise(nx * 2.1, ny * 2.1, seed + 7)
                + 0.15 * _value_noise(nx * 4.3, ny * 4.3, seed + 19)
            )
            if pattern in ("linen_weave", "silk_weave"):
                weave = 0.5 + 0.25 * math.sin(x * 1.45 * scale) + 0.25 * math.sin(y * 1.45 * scale)
                val = (1.0 - aniso) * base + aniso * weave
            elif pattern == "laid_paper":
                rib = 0.5 + 0.5 * math.sin(y * 1.85 * scale)
                val = (1.0 - 0.55 * aniso) * base + (0.55 * aniso) * rib
            elif pattern in ("mulberry_fiber", "woodgrain_kozo"):
                fiber = _value_noise(nx * 0.45, ny * 3.1, seed + 31)
                val = (1.0 - 0.55 * aniso) * base + (0.55 * aniso) * fiber
            else:
                val = base
            row.append(max(0.0, min(1.0, val)))
        grid.append(row)
    return grid


def simulate_capillary_ink(
    preset: dict[str, Any],
    grid_size: int = 24,
    steps: int = 12,
    seed: int = 17,
    *,
    fields: bool = False,
    deposits: list[tuple[float, float, float]] | None = None,
) -> dict[str, Any]:
    """Simulate 2D anisotropic water-vs-pigment capillary diffusion and edge granulation."""
    tooth = generate_tooth_field(grid_size, grid_size, preset, seed=seed)
    water = [[0.0] * grid_size for _ in range(grid_size)]
    wet_pigment = [[0.0] * grid_size for _ in range(grid_size)]
    fixed_pigment = [[0.0] * grid_size for _ in range(grid_size)]

    cx = grid_size / 2.0
    cy = grid_size / 2.0
    r0 = grid_size * 0.18
    initial_mass = 0.0
    for y in range(grid_size):
        for x in range(grid_size):
            d = math.hypot(x - cx, y - cy)
            val = max(0.0, 1.0 - (d / r0) ** 2)
            if deposits:
                # Staggered contacts of a broad loaded brush, in field coordinates.
                dist2 = min(((x - a) ** 2 + (y - b) ** 2) / (r*r) for a, b, r in deposits)
                val = _clamp((1 - dist2) * (1.2 + 0.7 * tooth[y][x]))
            water[y][x] = val
            wet_pigment[y][x] = val * 0.9
            initial_mass += wet_pigment[y][x]

    drying = float(preset.get("drying_rate", 0.5))
    seepage = float(preset.get("seepage_rate", preset["absorbency"]))
    alpha_w = 0.14 * float(preset["capillary_bleed"]) + 0.04 * seepage + 0.02
    alpha_p = alpha_w * (0.36 + 0.14 * seepage)  # water front outruns heavier soot/mineral particles
    gran = float(preset["pigment_granulation"])
    evap = 0.018 + 0.055 * drying
    aniso = float(preset["fiber_anisotropy"])
    wx_bias = 1.0 + 0.45 * aniso
    wy_bias = 1.0 - 0.25 * aniso

    for _ in range(steps):
        next_w = [row[:] for row in water]
        next_p = [row[:] for row in wet_pigment]
        for y in range(1, grid_size - 1):
            for x in range(1, grid_size - 1):
                w_c = water[y][x]
                p_c = wet_pigment[y][x]
                perm = (0.48 + 0.22 * seepage) + (0.72 + 0.35 * seepage) * (1.0 - tooth[y][x])
                lap_w = (
                    wx_bias * (water[y][x - 1] + water[y][x + 1] - 2.0 * w_c)
                    + wy_bias * (water[y - 1][x] + water[y + 1][x] - 2.0 * w_c)
                )
                lap_p = (
                    wx_bias * (wet_pigment[y][x - 1] + wet_pigment[y][x + 1] - 2.0 * p_c)
                    + wy_bias * (wet_pigment[y - 1][x] + wet_pigment[y + 1][x] - 2.0 * p_c)
                )
                nw = max(0.0, w_c + alpha_w * perm * lap_w - evap * (0.35 + 0.65 * w_c))
                np_val = max(0.0, p_c + alpha_p * perm * lap_p) if nw > 0.01 else p_c

                # Pigment settles preferentially in paper valleys and along drying rims
                valley = 1.0 - tooth[y][x]
                is_rim = 1.0 if (0.02 < nw < 0.28) else 0.0
                deposit_frac = min(
                    0.88,
                    0.06 + 0.22 * gran * valley + (0.15 * gran + 0.08 * drying) * is_rim + 0.05 * seepage * valley,
                )
                if nw <= 0.02:
                    deposit_frac = 1.0
                dep = np_val * deposit_frac
                fixed_pigment[y][x] += dep
                next_w[y][x] = nw
                next_p[y][x] = max(0.0, np_val - dep)
        water = next_w
        wet_pigment = next_p

    # Flush remaining suspended pigment to paper
    total_final_mass = 0.0
    wet_area = 0
    center_vals: list[float] = []
    rim_vals: list[float] = []
    for y in range(grid_size):
        for x in range(grid_size):
            total = fixed_pigment[y][x] + wet_pigment[y][x]
            fixed_pigment[y][x] = total
            total_final_mass += total
            if total > 0.02:
                wet_area += 1
            d = math.hypot(x - cx, y - cy)
            if d < r0 * 0.6:
                center_vals.append(total)
            elif r0 * 0.85 <= d <= r0 * 1.45:
                rim_vals.append(total)

    mean_center = sum(center_vals) / max(1, len(center_vals))
    mean_rim = sum(rim_vals) / max(1, len(rim_vals))
    edge_granulation_index = round(mean_rim / max(1e-5, mean_center), 3)
    spread_ratio = round(wet_area / max(1.0, math.pi * r0 * r0), 3)
    return {
        "grid_size": grid_size,
        "steps": steps,
        "drying_rate": round(drying, 3),
        "seepage_rate": round(seepage, 3),
        "water_spread_ratio": spread_ratio,
        "edge_granulation_index": edge_granulation_index,
        **({"pigment": fixed_pigment} if fields else {}),
        "mass_conservation_ratio": round(total_final_mass / max(1e-5, initial_mass), 3),
    }


# ---------------------------------------------------------------------------
# Algorithm C — the geometric path leads, then speed, contact and pigment.
# Distances and times are normalized. These are controls for a simulated draft,
# never measurements of an author's movements or a filter for supplied marks.


def _clamp(value: float, low: float = 0.0, high: float = 1.0) -> float:
    return min(high, max(low, value))


def _gesture(seed: int, pattern: str = "mulberry_fiber") -> list[tuple[float, float]]:
    """Invent a contact path for each tool, without tracing a work or a supplied mark."""
    paths = {
        "mulberry_fiber": [
            (0, 0.76),
            (0.23, 0.57),
            (0.51, 0.12),
            (0.46, 0.48),
            (0.37, 0.79),
            (0.67, 0.57),
            (1, 0.18),
        ],
        "silk_weave": [
            (0, 0.75),
            (0.17, 0.65),
            (0.36, 0.28),
            (0.57, 0.19),
            (0.58, 0.43),
            (0.73, 0.61),
            (1, 0.49),
        ],
        "silver_leaf_grid": [
            (0, 0.49),
            (0.25, 0.8),
            (0.48, 0.56),
            (0.68, 0.16),
            (0.54, 0.33),
            (0.67, 0.52),
            (1, 0.51),
        ],
        "woodgrain_kozo": [
            (0, 0.63),
            (0.34, 0.34),
            (0.63, 0.22),
            (0.87, 0.37),
            (0.64, 0.54),
            (0.25, 0.57),
            (0.08, 0.71),
        ],
        "lime_plaster": [
            (0, 0.79),
            (0.26, 0.46),
            (0.49, 0.17),
            (0.56, 0.31),
            (0.58, 0.64),
            (0.77, 0.5),
            (1, 0.26),
        ],
        "linen_weave": [
            (0, 0.68),
            (0.25, 0.48),
            (0.46, 0.21),
            (0.65, 0.19),
            (0.52, 0.53),
            (0.46, 0.78),
            (0.75, 0.53),
            (1, 0.49),
        ],
        "chalk_linen": [
            (0, 0.48),
            (0.17, 0.21),
            (0.32, 0.23),
            (0.27, 0.59),
            (0.34, 0.74),
            (0.57, 0.37),
            (0.85, 0.23),
            (1, 0.36),
        ],
        "laid_paper": [
            (0, 0.75),
            (0.38, 0.22),
            (0.67, 0.21),
            (0.8, 0.47),
            (0.51, 0.72),
            (0.45, 0.55),
            (0.58, 0.42),
            (1, 0.61),
        ],
        "plaster_relief": [
            (0, 0.77),
            (0.18, 0.44),
            (0.27, 0.14),
            (0.37, 0.18),
            (0.45, 0.58),
            (0.57, 0.69),
            (0.89, 0.37),
            (1, 0.17),
        ],
    }
    points = paths.get(pattern, paths["mulberry_fiber"])
    knots = [(x, y + 0.2 * (_hash01(i, 3, seed) - 0.5)) for i, (x, y) in enumerate(points)]
    padded = [knots[0], *knots, knots[-1]]
    path = []
    for i in range(len(knots) - 1):
        for j in range(18):
            t = j / 18

            # Catmull-Rom is used only for the invented trajectory.
            def blend(a, b, c, d):
                return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * b - a - 3 * c + d)))

            path.append(tuple(blend(*v) for v in zip(*padded[i : i + 4])))
    return [*path, knots[-1]]


def _resample(path: list[tuple[float, float]], count: int) -> tuple[list, float]:
    """Equal arc-length samples. Repeated waypoints have no spatial extent."""
    points = []
    lengths = []
    for x, y in path:
        if not math.isfinite(x) or not math.isfinite(y):
            raise ValueError("Non-finite position")
        d = math.dist((x, y), points[-1]) if points else 0.0
        if points and d < 1e-10:
            continue
        points.append((x, y))
        lengths.append(lengths[-1] + d if lengths else 0.0)
    if len(points) < 2 or not math.isfinite(lengths[-1]):
        raise ValueError("A stroke needs two distinct finite points")
    out, j = [], 1
    for i in range(count):
        s = lengths[-1] * i / (count - 1)
        while j < len(points) - 1 and lengths[j] < s:
            j += 1
        t = (s - lengths[j - 1]) / (lengths[j] - lengths[j - 1])
        out.append(tuple((1 - t) * a + t * b for a, b in zip(points[j - 1], points[j])))
    return out, lengths[-1]


def stroke_kinematics(
    path: list[tuple[float, float]],
    samples: int = 64,
    seed: int = 17,
    *,
    pace: float = 1.0,
    tremor: float = 1.0,
    pause: float = 1.0,
    entry_taper: float = 0.14,
    exit_taper: float = 0.16,
    overshoot: float = 0.022,
) -> list[dict[str, float]]:
    """Sample a synthetic gesture in order. Speed is tangential travel speed.
    Dwell time is recorded separately, so it does not masquerade as curvature.
    Captures entry/exit cone tapering, low-speed curved micro-tremor, and inertial
    corner overshoot without distorting the 2/3 power-law speed profile.
    """
    if not 3 <= samples <= 4096 or not 0.25 <= pace <= 4:
        raise ValueError("Use 3..4096 samples and a pace between 0.25 and 4")
    if not 0 <= tremor <= 2 or not 0 <= pause <= 2:
        raise ValueError("Use tremor and pause controls between 0 and 2")
    if not 0 <= entry_taper <= 0.45 or not 0 <= exit_taper <= 0.45:
        raise ValueError("Use entry_taper and exit_taper between 0 and 0.45")
    if not 0 <= overshoot <= 0.08:
        raise ValueError("Use overshoot between 0 and 0.08")
    points, length = _resample(path, samples)
    ds = length / (samples - 1)
    elapsed, pressure = 0.0, 0.22
    ov_x, ov_y = 0.0, 0.0
    prev_speed_norm = 0.5
    motion = []
    for i, (x, y) in enumerate(points):
        s = i / (samples - 1)
        ax, ay = points[max(0, i - 1)]
        bx, by = points[min(samples - 1, i + 1)]
        chord = math.hypot(bx - ax, by - ay)
        cross = (x - ax) * (by - y) - (y - ay) * (bx - x)
        if chord > 1e-10:
            nx, ny = (ay - by) / chord, (bx - ax) / chord
            curvature = 2 * abs(cross) / (ds * ds * chord)
        else:  # A true hairpin has no centred tangent.
            nx, ny = (ay - y) / ds, (x - ax) / ds
            curvature = 2 / ds
        if i == 0 or i == samples - 1:
            curvature = 0.0
        # Equi-affine two-thirds law for angular speed, one-third
        # inverse exponent for tangential speed. Regularize straight lines.
        speed = pace * (curvature + 0.08) ** (-1 / 3)
        turn = curvature / (curvature + 4.0)
        travel = ds / speed if i else 0
        dwell = pause * travel * turn**2
        elapsed += travel + dwell
        normalized_speed = speed**2 / (1 + speed**2)
        target = 0.16 + 0.84 * (1 - normalized_speed)
        beta = -math.expm1(-(travel + dwell) / 0.044)
        pressure += beta * (target - pressure)
        # Tapered entry landing cone and concave feathered exit lift-off.
        entry_u = _clamp(s / entry_taper) if entry_taper > 0 else 1.0
        entry_env = 0.18 + 0.82 * (entry_u * entry_u * (3.0 - 2.0 * entry_u))
        if i == samples - 1:
            exit_env = 0.0
        else:
            exit_u = _clamp((1.0 - s) / exit_taper) if exit_taper > 0 else 1.0
            exit_env = exit_u**1.35
        taper = entry_env * exit_env
        contact = 0.0 if i == samples - 1 else _clamp(pressure * taper)
        # Band-limited normal micro-tremor intensifies gently on slow curved bends.
        slow_curve = 0.42 + 0.95 * (1.0 - normalized_speed) + 0.72 * turn
        drift = 0.0135 * (_value_noise(3.5 * s, 1, seed + 12) - 0.5)
        flutter = (
            0.0042 * (_value_noise(15 * s, 3, seed + 37) - 0.5)
            + 0.0032 * (_value_noise(29 * s, 7, seed + 61) - 0.5)
        ) * slow_curve
        offset = tremor * length * (drift + flutter) * _clamp(12 * min(s, 1 - s))
        # Natural corner overshoot: incoming momentum briefly carries outward past sharp bends.
        target_ox, target_oy = 0.0, 0.0
        if 0 < i < samples - 1 and overshoot > 0:
            in_len = math.hypot(x - ax, y - ay)
            out_len = math.hypot(bx - x, by - y)
            if in_len > 1e-10 and out_len > 1e-10:
                ox = (x - ax) / in_len - (bx - x) / out_len
                oy = (y - ay) / in_len - (by - y) / out_len
                omag = math.hypot(ox, oy)
                if omag > 1e-6:
                    ov_mag = (
                        overshoot
                        * length
                        * (turn**1.35)
                        * (0.45 + 0.55 * prev_speed_norm)
                        * _clamp(10 * min(s, 1 - s))
                    )
                    target_ox = (ox / omag) * ov_mag
                    target_oy = (oy / omag) * ov_mag
        if i == 0 or i == samples - 1:
            ov_x = ov_y = 0.0
        else:
            ov_x += 0.48 * (target_ox - ov_x)
            ov_y += 0.48 * (target_oy - ov_y)
        prev_speed_norm = normalized_speed
        motion.append(
            dict(
                s=s,
                x=x + offset * nx + ov_x,
                y=y + offset * ny + ov_y,
                nx=nx,
                ny=ny,
                curvature=curvature,
                speed=speed,
                pressure=contact,
                taper=taper,
                overshoot=math.hypot(ov_x, ov_y),
                dwell=dwell,
                time=elapsed,
                turn=turn,
                offset=offset,
            )
        )
    return motion


def simulate_bristle_stroke(
    preset: dict[str, Any],
    bristle_count: int = 11,
    samples: int = 36,
    seed: int = 17,
    *,
    path: list[tuple[float, float]] | None = None,
    pace: float = 1.0,
    tremor: float = 1.0,
    pause: float = 1.0,
    charge: float = 1.0,
) -> dict[str, Any]:
    """Project flexible bristles into paper coordinates with Beer–Lambert coverage."""
    if not 0 < charge <= 3:
        raise ValueError("Charge must be positive and at most 3")
    if not 1 <= bristle_count <= 64:
        raise ValueError("Use 1..64 bristles")
    motion = stroke_kinematics(
        _gesture(seed, preset["tooth_pattern"]) if path is None else path,
        samples,
        seed,
        pace=pace,
        tremor=tremor,
        pause=pause,
        entry_taper=float(preset.get("entry_taper", 0.14)),
        exit_taper=float(preset.get("exit_taper", 0.16)),
        overshoot=float(preset.get("corner_overshoot", 0.022)),
    )
    tooth = generate_tooth_field(samples, bristle_count, preset, seed=seed + 5)
    absorb = float(preset["absorbency"])
    drying = float(preset.get("drying_rate", 0.5))
    seepage = float(preset.get("seepage_rate", absorb))
    threshold = float(preset["feibai_threshold"])
    skipped, lines = 0, []
    for b in range(bristle_count):
        u = (b / (bristle_count - 1) - 0.5) if bristle_count > 1 else 0.0
        if bristle_count > 1:
            u += (_hash01(b, 0, seed) - 0.5) * 0.95 / (bristle_count - 1)
        load = (1.0 - 0.48 * abs(u)) * (0.8 + 0.32 * _hash01(b, 23, seed))
        brush = []
        # Brush orientation follows the bend with some lag. Only the simulated bundle
        # flexes, the trajectory itself always remains in the order it was sampled.
        bx, by = motion[0]["nx"], motion[0]["ny"]
        stiffness = 0.18 + 0.22 * _hash01(b, 5, seed)
        lag = _hash01(b, 22, seed) - 0.5
        for m in motion:
            p, s, taper = m["pressure"], m["s"], m["taper"]
            # Bristle tips converge into a tapered cone at entry/exit and splay under load.
            cone = 0.24 + 0.76 * taper
            split = (1.45 - load) * 0.034 * (_value_noise(6 * s, b, seed + 9) - 0.5) * (0.45 + 0.55 * cone)
            normal = u * cone * (0.032 + 0.130 * p + 0.022 * m["turn"]) + split
            flex = 1 - (1 - stiffness) ** (72 / samples)
            bx += flex * (m["nx"] - bx)
            by += flex * (m["ny"] - by)
            # Outer hairs lag and lift slightly earlier for delicate feathered tapering.
            trail = (0.018 + 0.035 * (1 - p)) * lag
            x = m["x"] + normal * bx * 0.66 + trail * by
            y = m["y"] + normal * by + 0.02 * u * cone - trail * bx
            hair_p = 0.0 if p == 0.0 else _clamp(p - 0.10 * abs(u) * (1.0 - taper))
            # Capacity varies with contact time, seepage pooling, and medium drying rate.
            spread = 1 + (0.65 + 0.55 * seepage) * pause * m["turn"] ** 2
            density = 3.35 * charge * load * spread
            coverage = -math.expm1(-density * hair_p)
            dry_progress = 1.0 + 0.42 * drying * s
            gate = threshold * (0.22 + 1.02 * (1 - tooth[b][len(brush)]) + 0.24 * abs(u)) * (0.86 + 0.14 * dry_progress)
            alpha = _clamp((coverage - gate) / max(0.08, 1 - gate))
            skipped += alpha == 0.0
            brush.append((round(x, 6), round(y, 6), round(alpha, 6)))
            load *= math.exp(
                -(0.35 + 1.15 * seepage + 0.65 * drying) * (p * spread + 0.22 * m["speed"]) / (samples - 1)
            )
        lines.append(brush)
    return {
        "bristle_count": bristle_count,
        "samples": samples,
        "feibai_skip_ratio": round(skipped / (bristle_count * samples), 3),
        "max_overshoot": round(max(m["overshoot"] for m in motion), 5),
        "polylines": lines,
        "motion": motion,
    }


# Algorithm D — irregular impasto and a matte plaster relief in raking light.
def _rough_diffuse(nx, ny, nz, light, roughness):
    """Oren–Nayar diffuse with a front-facing observer, no specular term."""
    lx, ly, lz = light
    nl = _clamp(nx * lx + ny * ly + nz * lz)
    nv = _clamp(nz)
    if nl == 0:
        return 0.0
    s2 = roughness * roughness
    a = 1 - 0.5 * s2 / (s2 + 0.33)
    b = 0.45 * s2 / (s2 + 0.09)
    # Projected dot product includes both sines. Divide by cos(smaller angle).
    return _clamp(nl * (a + b * max(0, lz - nl * nv) / max(1e-9, nl, nv)))


def simulate_impasto_relief(
    preset: dict[str, Any],
    grid_size: int = 24,
    seed: int = 17,
    *,
    fields: bool = False,
    motion: list[dict[str, float]] | None = None,
) -> dict[str, Any]:
    """Bristle ridges and a one-sided knife cut, in distance × cross-stroke coordinates."""
    if not 3 <= grid_size <= 512:
        raise ValueError("Use a 3..512 relief grid")
    height_scale = float(preset["impasto_height"])
    az, el = map(math.radians, preset["raking_light_deg"])
    light = (math.cos(el) * math.cos(az), math.cos(el) * math.sin(az), math.sin(el))
    roughness = 0.35 + 0.45 * preset["pigment_granulation"]
    if motion is None:
        motion = stroke_kinematics(_gesture(seed, preset["tooth_pattern"]), grid_size, seed)
    plaster = preset["tooth_pattern"] == "plaster_relief"
    ridges = [
        (i / 4.5 - 0.83 + 0.12 * _hash01(i, 1, seed), 0.04 + 0.07 * _hash01(i, 2, seed)) for i in range(8)
    ]
    cut = 0.3 + 0.28 * _hash01(0, 3, seed)
    height = []
    for y in range(grid_size):
        v = 2 * y / (grid_size - 1) - 1
        row = []
        for x in range(grid_size):
            s = x / (grid_size - 1)
            m = motion[round(s * (len(motion) - 1))]
            u = v - 0.17 * m["turn"] - 0.12 * (_value_noise(3 * s, 1, seed) - 0.5)
            section = max(0, 1 - u * u) * _clamp(6 * min(s, 1 - s))
            finger = (s - 0.46) ** 2 * 1.7 if plaster else 0
            channels = sum(
                math.exp(-(((u - c - finger - 0.06 * math.sin(6 * s + i)) / width) ** 2))
                for i, (c, width) in enumerate(ridges)
            )
            knife = abs(v - (cut + 0.23 * s - 0.14 * _value_noise(7 * s, 4, seed))) < 0.083
            scrape = 0.31 if knife and 0.24 < s < 0.82 else 1
            mound = 0.25 + 0.65 * m["pressure"] + m["turn"] * (0.24 + 0.14 * v)
            row.append(height_scale * section * mound * (0.74 + 0.24 * channels) * scrape)
        height.append(row)
    shade, slopes = [], []
    for y, row in enumerate(height):
        tones = []
        for x in range(grid_size):
            gx = (row[min(grid_size - 1, x + 1)] - row[max(0, x - 1)]) * grid_size / 8
            gy = (height[min(grid_size - 1, y + 1)][x] - height[max(0, y - 1)][x]) * grid_size / 8
            slopes.append(math.hypot(gx, gy))
            scale = 1 / math.sqrt(gx * gx + gy * gy + 1)
            tones.append(0.42 + 0.58 * _rough_diffuse(-gx * scale, -gy * scale, scale, light, roughness))
        shade.append(tones)
    result = {
        "impasto_height": height_scale,
        "raking_light_deg": list(preset["raking_light_deg"]),
        "mean_slope": round(sum(slopes) / len(slopes), 4),
        "raking_contrast": round(max(map(max, shade)) - min(map(min, shade)), 4),
        "binder_specular": float(preset["binder_specular"]),
    }
    if fields:
        result.update(height=height, shade=shade)
    return result


# Algorithm E — use solely on an invented wash, never on supplied marks.
def kuwahara_filter_grid(
    grid: list[list[float]],
    radius: int = 2,
    *,
    focus: tuple[float, float] | None = None,
    softness: float = 0.8,
) -> list[list[float]]:
    """Eight tensor-aligned sectors. Optional focal point is in normalized coordinates."""
    h = len(grid)
    w = len(grid[0]) if h else 0
    if any(len(row) != w for row in grid):
        raise ValueError("Use a rectangular raster")
    if not 0 <= radius <= 32 or not 0 <= softness <= 1:
        raise ValueError("Radius must be 0..32 and softness 0..1")
    if focus is not None and (len(focus) != 2 or not all(0 <= f <= 1 for f in focus)):
        raise ValueError("Use a normalized focus point")
    if not w or not radius:
        return [row[:] for row in grid]

    # Clamp the two axes once. Keep the exact row-major addition order below.
    cols = [0] * radius + list(range(w)) + [w - 1] * radius
    rows = [grid[0]] * radius + list(grid) + [grid[-1]] * radius

    def at(x, y):
        return rows[y + radius][cols[x + radius]]

    gradients = [
        [(at(x + 1, y) - at(x - 1, y), at(x, y + 1) - at(x, y - 1)) for x in range(w)] for y in range(h)
    ]
    output = []
    for y in range(h):
        line = []
        for x in range(w):
            far = (
                0.0
                if focus is None
                else _clamp(math.hypot(x / max(1, w - 1) - focus[0], y / max(1, h - 1) - focus[1]))
            )
            falloff = far * far * softness
            r = radius if focus is None else 1 + round((radius - 1) * far)
            xx = xy = yy = 0.0
            for j in range(max(0, y - 1), min(h, y + 2)):
                for gx, gy in gradients[j][max(0, x - 1) : x + 2]:
                    xx += gx * gx
                    yy += gy * gy
                    xy += gx * gy
            theta = 0.5 * math.atan2(2 * xy, xx - yy)
            c, sn = math.cos(theta), math.sin(theta)
            coherence = math.hypot(xx - yy, 2 * xy) / (xx + yy + 1e-12)
            sectors = [[grid[y][x]] for _ in range(8)]
            for dy in range(-r, r + 1):
                for dx in range(-r, r + 1):
                    if not (dx or dy):
                        continue
                    cross = (dx * c + dy * sn) * (1 + 0.8 * coherence)
                    along = dy * c - dx * sn
                    if cross * cross + along * along > (r + 0.55) ** 2:
                        continue
                    sector = round(4 * math.atan2(cross, along) / math.pi) % 8
                    sectors[sector].append(at(x + dx, y + dy))
            means = []
            for sector in sectors:
                if len(sector) < 2:
                    continue
                avg = sum(sector) / len(sector)
                means.append((sum((v - avg) ** 2 for v in sector) / len(sector), avg))
            best = min(means, default=(0, grid[y][x]))[1]
            # Dissolve selected distant boundaries, even for a noiseless step.
            if falloff:
                window = cols[x + radius - r : x + radius + r + 1]
                total = sum(row[i] for row in rows[y + radius - r : y + radius + r + 1] for i in window)
                best += falloff * (total / (2 * r + 1) ** 2 - best)
            line.append(best)
        output.append(line)
    return output


def _seed_from_id(artwork_id: str) -> int:
    return int(hashlib.sha256(artwork_id.encode("utf-8")).hexdigest()[:8], 16) % 100000


@lru_cache(maxsize=1)
def material_directions() -> dict[str, Any]:
    """Scene-free directions shared with the studio, bundled prompts and visual controls."""
    return json.loads((CANON_PATH.parent / "material-directions.json").read_text(encoding="utf-8"))


@lru_cache(maxsize=1)
def _material_matcher() -> tuple[re.Pattern, dict[str, str]]:
    cues = {
        word: preset for preset, terms in material_directions()["cues"].items() for word in terms.split("|")
    }
    alternatives = [
        rf"(?<![a-z]){re.escape(w)}(?![a-z])" if w.isascii() else re.escape(w)
        for w in sorted(cues, key=len, reverse=True)
    ]
    return re.compile("|".join(alternatives)), cues


_NEGATED_MEDIUM = re.compile(
    r"(?:不要|不用|別|不想|不是|拒絕|沒有|避免)(?:再)?(?:用|使用|畫|做成|以)?\s*$|"
    r"(?<![a-z0-9_])(?:no|not|without|avoid|never|don't|do not)(?: want| use| using| in| a| an| any| the)*\s+$"
)
_JOINED_MEDIA = re.compile(r"\s*(?:或是|或者|和|跟|與|或|及|、|(?:or|and|nor)(?: an?)?)\s*")


def choose_material(text: str, work: dict[str, Any] | None = None) -> tuple[str, str | None] | None:
    """The last affirmative medium takes priority. Never infer one through an exclusion."""
    normalized = " ".join(unicodedata.normalize("NFKC", text).lower().replace("’", "'").split())
    pattern, cues = _material_matcher()
    choices = []
    end = 0
    excluded = False
    for match in pattern.finditer(normalized):
        name = cues[match.group()]
        between = normalized[end:match.start()]
        excluded = bool(
            _NEGATED_MEDIUM.search(between[-40:]) or (excluded and _JOINED_MEDIA.fullmatch(between))
        )
        end = match.end()
        if excluded:
            choices = [c for c in choices if c != name]
        else:
            choices.append(name)
    if end:
        return (choices[-1], None) if choices and choices[-1] != "other" else None
    if work:
        return work["physical_medium"]["medium_preset"], work["id"]
    return None


def material_layers(preset: str, lang: str = "zh", work_id: str | None = None) -> dict[str, str]:
    data = material_directions()
    directions = data["works"].get(work_id, data["presets"][preset])[lang]
    return dict(zip(data["layers"], directions, strict=True))


def material_brief(preset: str, lang: str = "zh", work_id: str | None = None) -> str:
    layers = material_layers(preset, lang, work_id)
    if lang == "zh":
        return "。".join(layers.values()) + "。"
    return ". ".join(layers.values()) + "."


_SPARSE_STUDIES = {"ma-yuan-angler-1195", "hishida-shunso-fallen-leaves-1909"}


def study_stroke(item: dict, seed: int) -> dict:
    """Generate the same main stroke for the profile, the stage viewer and the audit."""
    preset = MEDIUM_PRESETS[item["physical_medium"]["medium_preset"]]
    tremor = 0.65 if item["id"] in _SPARSE_STUDIES else 1.0
    return simulate_bristle_stroke(preset, bristle_count=9, samples=72, seed=seed, tremor=tremor)


def build_tactility_profile(item: dict[str, Any]) -> dict[str, Any]:
    pm = item["physical_medium"]
    preset_id = pm["medium_preset"]
    if preset_id not in MEDIUM_PRESETS:
        raise ValueError(f"Unknown medium_preset {preset_id!r} for {item['id']}")
    preset = MEDIUM_PRESETS[preset_id]
    seed = _seed_from_id(item["id"])
    km_mixes = compute_palette_km_mixes(item["palette"])
    cap_sim = simulate_capillary_ink(preset, grid_size=20, steps=10, seed=seed)
    bristle_sim = study_stroke(item, seed)
    motion = bristle_sim["motion"]
    relief_sim = simulate_impasto_relief(preset, grid_size=24, seed=seed, motion=motion)

    return {
        "id": item["id"],
        "title": item["title"],
        "artist": item["artist"],
        "artist_years": item["artist_years"],
        "year": item["year"],
        "collection": item["collection"],
        "medium_preset": preset_id,
        "preset_label": {"zh": preset["label_zh"], "en": preset["label_en"]},
        "physical_medium": {
            "zh": {
                "support": pm["support"],
                "pigment_and_binder": pm["pigment_and_binder"],
                "tactile_signature": pm["tactile_signature"],
            },
            "en": item["en"]["physical_medium"],
        },
        "algorithm_parameters": {
            k: (list(v) if k == "raking_light_deg" else v)
            for k, v in preset.items()
            if not k.startswith(("label_", "anti_photo_rule_"))
        },
        "kubelka_munk_mixes": km_mixes,
        "simulation_telemetry": {
            "capillary_diffusion": cap_sim,
            "bristle_feibai": {
                "bristle_count": bristle_sim["bristle_count"],
                "samples": bristle_sim["samples"],
                "feibai_skip_ratio": bristle_sim["feibai_skip_ratio"],
                "max_overshoot": bristle_sim["max_overshoot"],
            },
            "impasto_raking_light": relief_sim,
        },
        "anti_photorealism_rule": {
            "zh": preset["anti_photo_rule_zh"],
            "en": preset["anti_photo_rule_en"],
        },
        "credit_line": (
            f"{item['artist']} ({item['artist_years']}), {item['title']} ({item['year']}). "
            f"{item['collection']}. {item['rights']['status']}."
        ),
    }


def format_tactile_css(item: dict[str, Any]) -> str:
    """Emit zero-external-asset CSS matte grain (inline SVG data URI) + Kubelka-Munk stops."""
    prof = build_tactility_profile(item)
    p = prof["algorithm_parameters"]
    km = prof["kubelka_munk_mixes"]
    ground = item["palette"][0]["hex"]
    ink = item["palette"][-1]["hex"]
    km_mid = km[0]["km_50"] if km else kubelka_munk_mix(ground, ink, 0.5)
    km_tint = km[0]["km_25"] if km else kubelka_munk_mix(ground, ink, 0.25)
    km_deep = km[0]["km_75"] if km else kubelka_munk_mix(ground, ink, 0.75)

    freq = p["svg_turbulence_freq"]
    seed = _seed_from_id(item["id"]) % 97 + 1
    grain_svg = (
        f"<svg xmlns='http://www.w3.org/2000/svg' width='220' height='220'>"
        f"<filter id='g'><feTurbulence type='fractalNoise' baseFrequency='{freq}' "
        f"numOctaves='3' seed='{seed}' stitchTiles='stitch'/>"
        f"<feColorMatrix type='saturate' values='0'/></filter>"
        f"<rect width='100%' height='100%' filter='url(#g)' opacity='{p['svg_grain_opacity']:.2f}'/></svg>"
    )
    data_uri = "data:image/svg+xml;utf8," + quote(grain_svg, safe=":,;=/()")

    return "\n".join(
        [
            f"/* atelier Physical Media & Tactile Surface — {item['artist']} ({item['artist_years']}), {item['title']} ({item['year']}) */",
            f"/* Medium Preset: {prof['medium_preset']} ({prof['preset_label']['en']}) */",
            f"/* Anti-Photorealism Rule: {prof['anti_photorealism_rule']['en']} */",
            ":root {",
            f"  --atelier-tactile-preset: '{prof['medium_preset']}';",
            f"  --atelier-km-ground: {ground};",
            f"  --atelier-km-wash-25: {km_tint}; /* Kubelka-Munk 25% subtractive mix */",
            f"  --atelier-km-wash-50: {km_mid}; /* Kubelka-Munk 50% subtractive mix */",
            f"  --atelier-km-wash-75: {km_deep}; /* Kubelka-Munk 75% subtractive mix */",
            f"  --atelier-km-ink: {ink};",
            f"  --atelier-tooth-grain: url(\"{data_uri}\");",
            f"  --atelier-absorbency: {p['absorbency']};",
            f"  --atelier-drying-rate: {p['drying_rate']};",
            f"  --atelier-seepage-rate: {p['seepage_rate']};",
            f"  --atelier-charcoal-bloom: {p['charcoal_bloom']};",
            f"  --atelier-edge-roughness: {p['edge_roughness']};",
            f"  --atelier-feibai-threshold: {p['feibai_threshold']};",
            f"  --atelier-impasto-height: {p['impasto_height']};",
            "}",
            "",
            ".atelier-tactile-surface {",
            "  background-color: var(--atelier-km-ground);",
            "  background-image: var(--atelier-tooth-grain);",
            "  background-repeat: repeat;",
            "  background-size: 220px 220px;",
            "  color: var(--atelier-km-ink);",
            "}",
        ]
    )


STUDY_SIZE = (640, 288)
STUDY_STAGES = ("paper", "wash", "edge", "lift")


def study_notes(item: dict, lang: str) -> list[str]:
    """Observations about the order of this simulation, never a claim of human authorship."""
    preset = item["physical_medium"]["medium_preset"]
    layers = list(material_layers(preset, lang, item["id"]).values())
    if lang == "zh":
        return [
            f"先看底色。{layers[0]}。",
            f"先鋪一片寬的色面，讓外緣淡下來。{layers[1]}。",
            f"轉彎時放慢，落點變深。{layers[2]}。",
            f"短短一筆帶出邊緣就收手。{layers[3]}。右邊那一段留給你，也可以讓它空著。",
        ]
    return [
        f"Begin with the ground. {layers[0]}.",
        f"Lay a broad plane, losing the far edge. {layers[1]}.",
        f"The stroke slows and deepens at a turn. {layers[2]}.",
        f"Lift after a short touch. {layers[3]}. The right margin is yours to mark or leave open.",
    ]


def _study_lines(sim, shade, bounds, weight=1.0):
    """Compact integer coordinates are shared by SVG, the collection and Quiet Studio."""
    x0, y0, width, height = bounds
    lines = []
    for idx, line in enumerate(sim["polylines"]):
        out = []
        for i, (x, y, alpha) in enumerate(line):
            tone = 1.0
            if shade:
                light = shade[round(idx * (len(shade) - 1) / (len(sim["polylines"]) - 1))]
                tone = 1.0 + 1.42 * (0.78 - light[round(i * (len(light) - 1) / (len(line) - 1))])
            out.extend(
                [round(x0 + x * width), round(y0 + y * height), round(255 * _clamp(weight * alpha * tone))]
            )
        lines.append(out)
    return lines


def study_packet(item: dict, edition: int = 0, *, include_motion: bool = False) -> dict:
    """Prepare a public recipe. Only the gallery needs the shared brush clocks."""
    if type(edition) is not int or not 0 <= edition <= 9999:
        raise ValueError("Edition must be in 0..9999")
    key = item["physical_medium"]["medium_preset"]
    p = MEDIUM_PRESETS[key]
    seed = _seed_from_id(item["id"]) + 997 * edition
    palette = [v["hex"] for v in item["palette"]]

    def light(c):
        return sum(int(c[i : i + 2], 16) * w for i, w in zip((1, 3, 5), (0.299, 0.587, 0.114)))

    ink, *mids, paper = sorted(palette, key=light)
    accent = max(mids or [ink], key=lambda c: abs(light(paper) - light(c)))
    # Keep the return visible when all three catalogue swatches are mid-tones.
    # Only the study's support and paint mixture change, never the canon palette.
    if light(paper) - light(ink) < 78:
        paper = "#E9E3D3"
    if light(paper) - light(accent) < 80:
        accent = kubelka_munk_mix(accent, ink, 0.55)
    if key == "plaster_bas_relief":
        paper, ink, accent = "#E6DDC9", "#827668", "#B0A796"
    quiet = item["id"] in _SPARSE_STUDIES
    stroke = study_stroke(item, seed)
    side = 32
    motion = stroke["motion"]
    deposits = [(6 + 17 * m["x"], 9 + 13 * m["y"], 2.5 + 4.2 * m["pressure"]) for m in motion[4:57:4]]
    wet = simulate_capillary_ink(p, side, 9, seed, fields=True, deposits=deposits)["pigment"]
    anchor = max(motion, key=lambda m: m["dwell"])
    focus = ((6 + 17 * anchor["x"]) / side, (9 + 13 * anchor["y"]) / side)
    flat = kuwahara_filter_grid(wet, 3, focus=focus, softness=p["edge_softness_ratio"])
    peak = max(map(max, flat)) or 1.0
    wash = [
        round((95 + 51 * _hash01(x, y, seed)) * _clamp(v / peak) ** 0.63)
        for y, row in enumerate(flat)
        for x, v in enumerate(row)
    ]
    shade = simulate_impasto_relief(p, 24, seed, fields=True, motion=stroke["motion"])["shade"]
    # Subtle revision trace (pentimento): a faint, slightly offset tentative search pass near the opening turn.
    base_path = _gesture(seed, p["tooth_pattern"])
    ghost_path = [
        (x + 0.026 * (_hash01(idx, 11, seed) - 0.35), y + 0.034 * (_hash01(idx, 17, seed) - 0.48))
        for idx, (x, y) in enumerate(base_path[2:34:2])
    ]
    ghost_sim = simulate_bristle_stroke(
        p,
        3,
        16,
        seed + 41,
        path=ghost_path,
        pace=1.22,
        tremor=1.25,
        pause=0.45,
        charge=0.42 + 0.25 * p["feibai_threshold"],
    )
    # A short return is a separate touch. It can go over the earlier layer.
    tip = simulate_bristle_stroke(
        p,
        5,
        32,
        seed + 83,
        pace=1.03,
        charge=1.10 + 0.55 * p["feibai_threshold"],
        path=_gesture(seed + 83, p["tooth_pattern"])[12:63],
    )
    body = (62, 125, 270, 106) if quiet else (52, 48, 482, 192)
    end = (229, 199, 148, 58) if quiet else (329, 165, 236, 96)
    # The two renderers receive the exact same coordinates, opacity, and shade.
    packet = {
        "preset": key,
        "seed": seed,
        "size": list(STUDY_SIZE),
        "grain": p["svg_grain_opacity"],
        "dry": round(255 * p["feibai_threshold"]),
        "smudge": round(255 * p["charcoal_bloom"]),
        "rough": round(255 * p["edge_roughness"]),
        "glaze": round(255 * p["layer_glaze"]),
        "colors": [paper, kubelka_munk_mix(paper, accent, 0.72), ink, accent],
        "wash": wash,
        "field": side,
        "washBox": [165, 177, 197, 90] if quiet else [274, 139, 294, 150],
        "ghost": _study_lines(ghost_sim, None, body, 0.26 if quiet else 0.34),
        "broad": _study_lines(stroke, shade, body, 0.64 if quiet else 1.0),
        "fine": _study_lines(tip, None, end, 0.91),
        "radii": [1.65 if quiet else round(3.12 + 2.0 * p["impasto_height"], 2), 1.35 if quiet else 1.58],
        "notes": {lang: study_notes(item, lang) for lang in ("zh", "en")},
    }
    if include_motion:
        # One motion per brush, not per hair. Time already includes the dwell.
        # Keep pressure separate from the bristles' pigment coverage and skips.
        packet["motion"] = {
            name: [
                [round(m["time"] * 1000), round(m["pressure"] * 255),
                 round(m["taper"] * 255), round(m["dwell"] * 1000)]
                for m in sim["motion"]
            ]
            for name, sim in (("ghost", ghost_sim), ("broad", stroke), ("fine", tip))
        }
    return packet


def max_ink_mask(
    lines: list[list[int]], width: int, height: int, radius: float, *, into: bytearray | None = None
) -> bytearray:
    """Deposit each bristle into the same alpha plane using max, including at self-crossings.
    Every three entries are x, y, and 8-bit coverage. An empty sample breaks the strand.
    """
    if not (0 < width <= 4096 and 0 < height <= 4096 and 0 < radius <= 128):
        raise ValueError("Invalid mask dimensions or radius")
    # Max is associative and idempotent only on raw ink, before paper texture.
    if into is not None and (not isinstance(into, bytearray) or len(into) != width * height):
        raise ValueError("Invalid coverage plane")
    data = bytearray(width * height) if into is None else into
    r = math.floor(radius + 0.5)  # samples and pixel centers have integer coordinates
    for line in lines:
        for j in range(3, len(line), 3):
            x0, y0, a, x1, y1, b = line[j - 3 : j + 3]
            if not a or not b:
                continue
            dx, dy = x1 - x0, y1 - y0
            den = dx * dx + dy * dy or 1
            left, right = max(0, min(x0, x1) - r), min(width, max(x0, x1) + r + 1)
            peak = max(a, b)
            for y in range(max(0, min(y0, y1) - r), min(height, max(y0, y1) + r + 1)):
                row, vy = y * width, y - y0
                for x in range(left, right):
                    k = row + x
                    if data[k] >= peak:
                        continue
                    vx = x - x0
                    dot = vx * dx + vy * dy
                    t = 0.0 if dot <= 0 else 1.0 if dot >= den else dot / den
                    d = math.sqrt((vx - dx * t) ** 2 + (vy - dy * t) ** 2)
                    if d > radius + 0.5:
                        continue
                    ink = a + t * (b - a)
                    fringe = radius * (0.45 + 0.55 * ink / 255) + 0.5 - d
                    if fringe <= 0:
                        continue
                    v = int(ink * min(1.0, fringe) + 0.5)
                    if v > data[k]:
                        data[k] = v
    return data


_SMUDGE_RINGS: tuple[tuple[tuple[int, int], ...], ...] = (
    ((-1, 0), (1, 0), (0, -1), (0, 1), (-1, -1), (1, -1), (-1, 1), (1, 1)),
    ((-2, 0), (2, 0), (0, -2), (0, 2), (-2, -1), (2, 1), (-1, 2), (1, -2)),
    ((-3, 0), (3, 0), (0, -3), (0, 3), (-3, 1), (3, -1)),
)


def study_mask(packet: dict, name: str) -> bytearray:
    """Composite ghost revision mark, charcoal powder smudge halo, and two-scale rough tooth bite."""
    w, h = packet["size"]
    radius = packet["radii"][0 if name == "broad" else 1]
    mask = max_ink_mask(packet[name], w, h, radius)
    if name == "broad" and packet.get("ghost"):
        max_ink_mask(packet["ghost"], w, h, max(0.85, radius * 0.5), into=mask)
    return texture_mask(packet, mask)


def texture_mask(packet: dict, base: bytearray) -> bytearray:
    """Apply charcoal dust and tooth once, never feeding either into the next stroke."""
    w, h = packet["size"]
    mask = base.copy()
    seed = packet["seed"]
    dry = packet["dry"]
    smudge = packet.get("smudge", 0)
    rough = packet.get("rough", 0)
    hash01 = _hash01
    if smudge > 0:
        rings = 1 + (1 if smudge > 80 else 0) + (1 if smudge > 165 else 0)
        ring_spec = tuple((510 * 255 * (d + 2), _SMUDGE_RINGS[d]) for d in range(rings))
        dust_cut = 135 - (smudge // 3)
        seed_dust, seed_clump = seed + 19, seed + 43
        # All neighbouring taps see the same dust field at a destination.
        # -1 is unsampled, 0 is below the cut and 1..510 are retained grains.
        dust_field = array("h", [-1]) * (w * h)
        wm1, hm1 = w - 1, h - 1
        for i, v in enumerate(base):
            if v <= 20:
                continue
            x, y = i % w, i // w
            if not (
                x == 0
                or x == wm1
                or y == 0
                or y == hm1
                or base[i - 1] < v
                or base[i + 1] < v
                or base[i - w] < v
                or base[i + w] < v
            ):
                continue
            vs = v * smudge
            for denom, taps in ring_spec:
                for dx, dy in taps:
                    nx, ny = x + dx, y + dy
                    if 0 <= nx < w and 0 <= ny < h:
                        nk = ny * w + nx
                        if base[nk] < v:
                            strength = dust_field[nk]
                            if strength < 0:
                                dust = int(255 * hash01(nx, ny, seed_dust))
                                strength = (dust + int(255 * hash01(nx >> 1, ny >> 1, seed_clump))
                                            if dust > dust_cut else 0)
                                dust_field[nk] = strength
                            if strength:
                                powder = vs * strength // denom
                                if powder > mask[nk]:
                                    mask[nk] = powder
    seed_fiber = seed + 7
    for i, v in enumerate(mask):
        if v:
            x, y = i % w, i // w
            grain = int(255 * hash01(x, y, seed))
            bite = (grain * dry * (305 - v)) // 76000
            edge_bite = 0
            if rough and v < 235:
                fiber = int(255 * hash01(x >> 1, y >> 2, seed_fiber))
                edge_bite = (fiber * rough * (235 - v)) // 62000
            nv = v - bite - edge_bite
            mask[i] = nv if nv > 0 else 0
    return mask


def _alpha_image(mask, w, h, color):
    """Indexed PNG with a fixed pigment and 256 coverage levels. No image dependencies."""

    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))

    rows = b"".join(b"\0" + mask[i : i + w] for i in range(0, len(mask), w))
    png = (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", struct.pack(">2I5B", w, h, 8, 3, 0, 0, 0))
        + chunk(b"PLTE", bytes.fromhex(color[1:]) * 256)
        + chunk(b"tRNS", bytes(range(256)))
        + chunk(b"IDAT", zlib.compress(rows))
        + chunk(b"IEND", b"")
    )
    return "data:image/png;base64," + base64.b64encode(png).decode("ascii")


def study_layers(packet: dict) -> list[str]:
    w, h = packet["size"]
    paper, wash, ink, accent = packet["colors"]
    cx, cy, rx, ry = packet["washBox"]
    size = packet["field"]
    glaze = packet.get("glaze", 0)
    wash_url = _alpha_image(bytes(packet["wash"]), size, size, wash)
    layers = [
        f'<rect width="{w}" height="{h}" fill="{paper}"/><rect width="{w}" height="{h}" filter="url(#paper-tooth)" opacity="{packet["grain"]}"/>',
        f'<image x="{cx - rx}" y="{cy - ry}" width="{2 * rx}" height="{2 * ry}" preserveAspectRatio="none" href="{wash_url}"/>',
    ]
    for name, color in zip(("broad", "fine"), (ink, accent)):
        mask = study_mask(packet, name)
        url = _alpha_image(mask, w, h, color)
        blend = ' style="mix-blend-mode:multiply"' if name == "fine" and glaze >= 100 else ""
        layers.append(f'<image width="{w}" height="{h}"{blend} href="{url}"/>')
    return layers


def study_svg(item, packet, layers, stage, lang="zh"):
    if type(stage) is not int or not 1 <= stage <= 4:
        raise ValueError("Use a study stage from 1 to 4")
    w, h = packet["size"]
    title = escape(f"{item['artist']} — {item['title']} ({item['year']}) · {packet['preset']}")
    text = escape(packet["notes"][lang][stage - 1])
    freq = MEDIUM_PRESETS[packet["preset"]]["svg_turbulence_freq"]
    content = [
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="{w}" height="{h}" role="img">',
        f"<title>{title}</title><desc>{text}</desc>",
        f'<defs><filter id="paper-tooth"><feTurbulence type="fractalNoise" baseFrequency="{freq}" '
        f'numOctaves="3" seed="{packet["seed"] % 97 + 1}"/><feColorMatrix type="saturate" values="0"/></filter>',
        f'<clipPath id="reserve"><rect width="{w * 9 // 10}" height="{h}"/></clipPath></defs>',
        f'<g id="paper">{layers[0]}</g>',
        '<g id="bristle-kinematics" clip-path="url(#reserve)">',
    ]
    for i in range(1, stage):
        content.append(f'<g id="{STUDY_STAGES[i]}">{layers[i]}</g>')
    return "\n".join([*content, "</g>", '<g id="your-marks"/>', "</svg>"])


def format_tactile_svg(item: dict[str, Any], stage: int = 4, edition: int = 0, lang: str = "zh") -> str:
    """One cumulative, self-contained study, with a separate editable top group."""
    packet = study_packet(item, edition)
    return study_svg(item, packet, study_layers(packet), stage, lang)


def build_process_provenance(item: dict[str, Any], edition: int = 0, packet: dict | None = None) -> dict:
    p = packet if packet is not None else study_packet(item, edition)
    edge_n = len(p["ghost"]) + len(p["broad"])
    lift_n = len(p["fine"])
    return {
        "schema": "atelier.process-provenance/v1",
        "artwork_id": item["id"],
        "medium_preset": p["preset"],
        "edition": edition,
        "source": "procedural",
        "stages": list(STUDY_STAGES),
        "stroke_count": edge_n + lift_n,
        "stage_strokes": {"paper": 0, "wash": 1, "edge": edge_n, "lift": lift_n},
        "ai_scope": "provisional_procedural_study_90pct",
        "human_reserved_fraction": 0.1,
        "human_layer_id": "your-marks",
    }


def format_tactile_stages(item: dict[str, Any], edition: int = 0, lang: str = "both") -> dict:
    packet = study_packet(item, edition)
    layers = study_layers(packet)
    languages = ("zh", "en") if lang == "both" else (lang,)
    return {
        "id": item["id"],
        "edition": edition,
        "source": "procedural",
        "reserved_right": 0.1,
        "process_provenance": build_process_provenance(item, edition, packet),
        "frames": [
            {
                "step": i + 1,
                "stage": name,
                "note": {code: packet["notes"][code][i] for code in languages},
                "svg": study_svg(item, packet, layers, i + 1, languages[0]),
            }
            for i, name in enumerate(STUDY_STAGES)
        ],
    }


def format_tactile_markdown(item: dict[str, Any], lang: str = "both") -> str:
    prof = build_tactility_profile(item)
    p = prof["algorithm_parameters"]
    sim = prof["simulation_telemetry"]
    lines = [
        f"### Physical Media & Painting Tactility — {item['title']} ({item['artist']}, {item['year']})",
        f"- **Medium Preset**: `{prof['medium_preset']}` — {prof['preset_label']['zh']} / {prof['preset_label']['en']}",
    ]
    if lang in ("zh", "both"):
        pm_zh = prof["physical_medium"]["zh"]
        lines.extend(
            [
                "#### 物理媒材與手繪觸感 (zh-TW)",
                f"- **載體與底紋 (Support)**: {pm_zh['support']}",
                f"- **顏料與介質 (Pigment & Binder)**: {pm_zh['pigment_and_binder']}",
                f"- **手繪觸感特徵 (Tactile Signature)**: {pm_zh['tactile_signature']}",
                f"- **反過度寫實原則**: {prof['anti_photorealism_rule']['zh']}",
            ]
        )
    if lang in ("en", "both"):
        pm_en = prof["physical_medium"]["en"]
        lines.extend(
            [
                "#### Physical Media & Hand-Painted Tactility (en)",
                f"- **Support & Tooth**: {pm_en['support']}",
                f"- **Pigment & Binder**: {pm_en['pigment_and_binder']}",
                f"- **Tactile Signature**: {pm_en['tactile_signature']}",
                f"- **Anti-Photorealism Rule**: {prof['anti_photorealism_rule']['en']}",
            ]
        )

    lines.extend(
        [
            "#### Subtractive Pigment Mixing (Kubelka–Munk `K/S` vs. Naive sRGB)",
        ]
    )
    for m in prof["kubelka_munk_mixes"]:
        lines.append(
            f"- **{m['from']['name']} (`{m['from']['hex']}`) × {m['to']['name']} (`{m['to']['hex']}`)**: "
            f"KM 25% `{m['km_25']}` · KM 50% `{m['km_50']}` · KM 75% `{m['km_75']}` "
            f"*(naive sRGB 50%: `{m['srgb_50_naive']}`)*"
        )

    lines.extend(
        [
            "#### Procedural Painting Algorithm Parameters & Telemetry",
            (
                f"- **Support, Drying & Seepage Physics**: pattern=`{p['tooth_pattern']}`, absorbency=`{p['absorbency']}`, "
                f"drying_rate=`{p['drying_rate']}`, seepage_rate=`{p['seepage_rate']}`, "
                f"bleed=`{p['capillary_bleed']}`, granulation=`{p['pigment_granulation']}` "
                f"→ simulated spread=`{sim['capillary_diffusion']['water_spread_ratio']}x`, "
                f"edge_granulation=`{sim['capillary_diffusion']['edge_granulation_index']}`"
            ),
            (
                f"- **Bristle Kinematics, Taper & Overshoot**: threshold=`{p['feibai_threshold']}`, "
                f"taper=`{p['entry_taper']}/{p['exit_taper']}`, corner_overshoot=`{p['corner_overshoot']}`, "
                f"charcoal_bloom=`{p['charcoal_bloom']}`, edge_roughness=`{p['edge_roughness']}`, "
                f"layer_glaze=`{p['layer_glaze']}` "
                f"→ simulated dry-skip ratio=`{sim['bristle_feibai']['feibai_skip_ratio']}`, "
                f"max_overshoot=`{sim['bristle_feibai']['max_overshoot']}`"
            ),
            (
                f"- **Impasto / Relief Heightfield**: height=`{p['impasto_height']}`, "
                f"raking_light=`{p['raking_light_deg']}°`, binder_specular=`{p['binder_specular']}` "
                f"→ raking_contrast=`{sim['impasto_raking_light']['raking_contrast']}`"
            ),
            f"- **Edge Economy & Bare Ground**: edge_softness_ratio=`{p['edge_softness_ratio']}`, bare_ground_target=`{p['bare_ground_target']}`",
            f"- **Credit Line**: {prof['credit_line']}",
        ]
    )
    return "\n".join(lines)


def load_canon() -> list[dict[str, Any]]:
    return json.loads(CANON_PATH.read_text(encoding="utf-8"))


# ---------------------------------------------------------------------------
# Self-Test Suite (Zero External Dependencies)
# ---------------------------------------------------------------------------

def run_self_test() -> int:
    # 1. Kubelka-Munk physical subtractive check: Blue + Yellow -> Olive-Green (G > R and G > B!)
    #    Naive sRGB linear mix of #1B3A8A and #E8C547 gives neutral grey-ish #828069 (R > G!).
    km_green = kubelka_munk_mix("#1B3A8A", "#E8C547", 0.5)
    naive_grey = srgb_linear_mix("#1B3A8A", "#E8C547", 0.5)
    kr, kg, kb = int(km_green[1:3], 16), int(km_green[3:5], 16), int(km_green[5:7], 16)
    nr, ng, nb = int(naive_grey[1:3], 16), int(naive_grey[3:5], 16), int(naive_grey[5:7], 16)
    assert kg > kr and kg > kb, f"Kubelka-Munk blue+yellow must shift green, got {km_green} ({kr},{kg},{kb})"
    assert not (ng > nr and ng > nb), f"Expected naive sRGB mix to be non-green mud, got {naive_grey}"

    # Endpoint identity check
    assert kubelka_munk_mix("#2D5A47", "#E6DFD1", 0.0) == "#2D5A47"
    assert kubelka_munk_mix("#2D5A47", "#E6DFD1", 1.0) == "#E6DFD1"

    # 2. Capillary ink diffusion mass conservation & higher bleed on raw_xuan_ink vs lithograph
    xuan_sim = simulate_capillary_ink(MEDIUM_PRESETS["raw_xuan_ink"], grid_size=20, steps=10, seed=42)
    litho_sim = simulate_capillary_ink(MEDIUM_PRESETS["lithograph_laid_paper"], grid_size=20, steps=10, seed=42)
    assert 0.90 <= xuan_sim["mass_conservation_ratio"] <= 1.05, xuan_sim
    assert xuan_sim["water_spread_ratio"] > litho_sim["water_spread_ratio"], (xuan_sim, litho_sim)

    # 3. Feibai dry-brush skipping higher on parched lithograph/raw_xuan than plaster_bas_relief
    dry_stroke = simulate_bristle_stroke(MEDIUM_PRESETS["lithograph_laid_paper"], bristle_count=9, samples=28, seed=42)
    wet_stroke = simulate_bristle_stroke(MEDIUM_PRESETS["plaster_bas_relief"], bristle_count=9, samples=28, seed=42)
    assert dry_stroke["feibai_skip_ratio"] > wet_stroke["feibai_skip_ratio"], (dry_stroke, wet_stroke)

    # 4. Impasto/relief raking contrast much stronger on plaster_bas_relief & oil_impasto than raw_xuan_ink
    relief_high = simulate_impasto_relief(MEDIUM_PRESETS["plaster_bas_relief"], grid_size=20)
    relief_flat = simulate_impasto_relief(MEDIUM_PRESETS["raw_xuan_ink"], grid_size=20)
    assert relief_high["raking_contrast"] > relief_flat["raking_contrast"] * 5.0, (relief_high, relief_flat)

    # 5. Kuwahara simplification preserves step edge while reducing flat-region noise variance
    noisy_step = [
        [0.15 + ((x + y) % 2) * 0.08 if x < 6 else 0.85 - ((x + y) % 2) * 0.08 for x in range(12)]
        for y in range(12)
    ]
    filtered = kuwahara_filter_grid(noisy_step, radius=2)
    left_var_before = sum((noisy_step[6][x] - 0.19) ** 2 for x in range(1, 5)) / 4.0
    left_var_after = sum((filtered[6][x] - sum(filtered[6][1:5]) / 4.0) ** 2 for x in range(1, 5)) / 4.0
    assert left_var_after < left_var_before, (left_var_before, left_var_after)
    assert filtered[6][7] - filtered[6][4] > 0.55, "Kuwahara must preserve crisp painterly plane edge"

    # 6. Validate all 48 canon entries across JSON, CSS, SVG, and Markdown exports
    entries = load_canon()
    assert len(entries) >= 48, f"Expected >= 48 canon works, got {len(entries)}"
    directions = material_directions()
    assert set(directions["presets"]) == set(VALID_MEDIUM_PRESETS)
    assert set(directions["works"]) <= {e["id"] for e in entries}
    assert set(directions["cues"]) == set(VALID_MEDIUM_PRESETS) | {"other"}
    for kind in ("presets", "works"):
        for card in directions[kind].values():
            for lang in ("zh", "en"):
                assert len(card[lang]) == 4 and all(v.strip() for v in card[lang])
    presets_seen: set[str] = set()
    for item in entries:
        prof = build_tactility_profile(item)
        presets_seen.add(prof["medium_preset"])
        css = format_tactile_css(item)
        assert "--atelier-tooth-grain:" in css and "data:image/svg+xml" in css, item["id"]
        svg = format_tactile_svg(item)
        assert svg.startswith("<svg ") and "paper-tooth" in svg and "bristle-kinematics" in svg, item["id"]
        md = format_tactile_markdown(item, lang="both")
        assert "Kubelka" in md and "Anti-Photorealism" in md, item["id"]

    # The transparent reserve is part of the output contract. Backtracking over
    # one gesture cannot turn it black. A separate gesture has its own mask.
    crossing = [[1, 1, 120, 7, 7, 120, 7, 1, 120, 1, 7, 120]]
    assert max_ink_mask(crossing * 2, 9, 9, 1.5)[40] == 120
    assert [frame["stage"] for frame in format_tactile_stages(entries[0])["frames"]] == list(STUDY_STAGES)
    assert presets_seen == set(VALID_MEDIUM_PRESETS), f"Uncovered presets: {set(VALID_MEDIUM_PRESETS) - presets_seen}"
    print(
        f"OK: tactile_paint.py self-test passed "
        f"(Kubelka-Munk #1B3A8A+#E8C547 -> {km_green} vs sRGB {naive_grey}; "
        f"capillary, curved bristles, max coverage, relief, Kuwahara, four stages and all {len(entries)} works across {len(presets_seen)} presets OK)."
    )
    return 0


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Zero-dependency physical media & procedural painting tactility engine for Atelier."
    )
    parser.add_argument("--id", dest="artwork_id", help="Exact canon artwork ID.")
    parser.add_argument("--list-presets", action="store_true", help="List all 9 physical medium presets.")
    parser.add_argument(
        "--mix",
        nargs=2,
        metavar=("HEX_A", "HEX_B"),
        help="Run Kubelka-Munk subtractive pigment mix on two #RRGGBB hex colors.",
    )
    parser.add_argument(
        "--ratio",
        type=float,
        default=0.5,
        help="Mixing weight for HEX_B in --mix (0.0..1.0, default: 0.5).",
    )
    parser.add_argument(
        "--format",
        dest="output_format",
        choices=("markdown", "css", "svg", "json", "brief", "stages", "provenance", "chronicle"),
        default="markdown",
        help="Output format when --id is specified (default: markdown).",
    )
    parser.add_argument(
        "--lang",
        choices=("zh", "en", "both"),
        default="both",
        help="Language for markdown, brief and study output (default: both).",
    )
    parser.add_argument("--self-test", action="store_true", help="Run zero-dependency algorithm self-tests.")
    parser.add_argument("--stage", type=int, choices=range(1, 5), help="Cumulative SVG step (default: 4).")
    parser.add_argument("--edition", type=int, help="Repeatable study variant, 0..9999 (default: 0).")
    parser.add_argument("--export-frames", type=Path, metavar="NEW_DIR", help="Lossless PNGs and frame hashes")
    parser.add_argument("--chronicle", type=Path, help="Read a verified local JSONL instead of --id")
    parser.add_argument("--every", type=int, help="One frame per N strokes, including the last")
    args = parser.parse_args()
    if args.export_frames:
        if (bool(args.artwork_id) == bool(args.chronicle) or args.mix or args.self_test or args.list_presets
                or args.stage is not None or args.output_format not in ("markdown", "chronicle")):
            parser.error("--export-frames needs exactly one --id or --chronicle and no other output mode")
        args.output_format = "chronicle"
    elif args.chronicle or args.every is not None:
        parser.error("--chronicle and --every need --export-frames")
    elif args.output_format == "chronicle" and (
        not args.artwork_id or args.mix or args.self_test or args.list_presets
    ):
        parser.error("--format chronicle needs a single study with --id")
    if args.stage is not None and args.output_format != "svg":
        parser.error("--stage needs --format svg")
    if args.edition is not None and (args.output_format not in ("svg", "stages", "provenance", "chronicle") or not 0 <= args.edition <= 9999):
        parser.error("--edition needs --format svg, stages, provenance or chronicle and an integer from 0 to 9999")
    if (args.edition is not None or args.stage is not None) and (
        not args.artwork_id or args.mix or args.list_presets or args.self_test
    ):
        parser.error("--stage and --edition apply only to a study with --id")
    return args


def main() -> int:
    args = parse_args()
    if args.self_test:
        return run_self_test()

    if args.list_presets:
        for key in VALID_MEDIUM_PRESETS:
            p = MEDIUM_PRESETS[key]
            print(f"{key:24s} | {p['label_zh']} | {p['label_en']}")
        return 0

    if args.mix:
        hex_a, hex_b = args.mix
        km = kubelka_munk_mix(hex_a, hex_b, args.ratio)
        naive = srgb_linear_mix(hex_a, hex_b, args.ratio)
        print(
            json.dumps(
                {
                    "hex_a": hex_a.upper(),
                    "hex_b": hex_b.upper(),
                    "weight_b": args.ratio,
                    "kubelka_munk_hex": km,
                    "srgb_naive_hex": naive,
                },
                indent=2,
            )
        )
        return 0

    if args.output_format == "chronicle":
        # The read-only MCPB uses this file as a library. Only the full
        # Skill and toolkit ship the local log and filesystem exporters.
        scripts = Path(__file__).resolve().parent
        modules = ["chronicle.py"] + (["chronicle_frames.py"] if args.export_frames else [])
        if not all((scripts / name).is_file() for name in modules):
            print("ERROR: use the full Atelier Skill or toolkit for local stroke exports.", file=sys.stderr)
            return 2
        sys.path.insert(0, str(scripts))
        import chronicle

    if args.export_frames:
        import chronicle_frames

        try:
            if args.chronicle:
                log = chronicle.read_log(args.chronicle)
            else:
                item = next((e for e in load_canon() if e["id"] == args.artwork_id), None)
                if not item:
                    raise ValueError("Unknown study")
                edition = args.edition or 0
                data = chronicle.serialize(*chronicle.study(item, study_packet(item, edition), edition))
                log = chronicle.deserialize(data)
            report = chronicle_frames.export(log, args.export_frames, 1 if args.every is None else args.every)
        except (ValueError, OSError) as exc:
            print(f"ERROR: {exc}", file=sys.stderr)
            return 2
        print(f"{len(report['frames'])} PNG frames, SHA-256 records in frames.json")
        return 0

    if not args.artwork_id:
        print("ERROR: pass --id <artwork_id>, --mix <HEX_A> <HEX_B>, --list-presets, or --self-test.", file=sys.stderr)
        return 2

    entries = load_canon()
    match = next((e for e in entries if e["id"] == args.artwork_id), None)
    if match is None:
        print(f"ERROR: Artwork ID {args.artwork_id!r} not found in references/canon.json.", file=sys.stderr)
        return 1

    if args.output_format == "brief":
        for lang in ("zh", "en"):
            if args.lang in ("both", lang):
                print(material_brief(match["physical_medium"]["medium_preset"], lang, match["id"]))
    elif args.output_format == "json":
        print(json.dumps(build_tactility_profile(match), indent=2, ensure_ascii=False))
    elif args.output_format == "css":
        print(format_tactile_css(match))
    elif args.output_format == "svg":
        lang = "zh" if args.lang == "both" else args.lang
        print(format_tactile_svg(match, args.stage or 4, args.edition or 0, lang))
    elif args.output_format == "stages":
        print(json.dumps(format_tactile_stages(match, args.edition or 0, args.lang), ensure_ascii=False))
    elif args.output_format == "chronicle":
        edition = args.edition or 0
        log = chronicle.study(match, study_packet(match, edition), edition)
        sys.stdout.buffer.write(chronicle.serialize(*log))
    elif args.output_format == "provenance":
        print(json.dumps(build_process_provenance(match, args.edition or 0), indent=2, ensure_ascii=False))
    else:
        print(format_tactile_markdown(match, lang=args.lang))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
