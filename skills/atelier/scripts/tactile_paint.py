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
  python3 skills/atelier/scripts/tactile_paint.py --id huang-tu-shui-water-buffalo-1930 --format json
  python3 skills/atelier/scripts/tactile_paint.py --self-test
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import re
import sys
import unicodedata
from functools import lru_cache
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
        "tooth_scale": 1.35,
        "fiber_anisotropy": 0.72,
        "tooth_pattern": "mulberry_fiber",
        "capillary_bleed": 0.85,
        "pigment_granulation": 0.62,
        "feibai_threshold": 0.54,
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
        "tooth_scale": 2.40,
        "fiber_anisotropy": 0.35,
        "tooth_pattern": "silk_weave",
        "capillary_bleed": 0.34,
        "pigment_granulation": 0.38,
        "feibai_threshold": 0.36,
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
        "tooth_scale": 1.65,
        "fiber_anisotropy": 0.18,
        "tooth_pattern": "silver_leaf_grid",
        "capillary_bleed": 0.74,
        "pigment_granulation": 0.88,
        "feibai_threshold": 0.22,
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
        "tooth_scale": 1.75,
        "fiber_anisotropy": 0.58,
        "tooth_pattern": "woodgrain_kozo",
        "capillary_bleed": 0.28,
        "pigment_granulation": 0.44,
        "feibai_threshold": 0.28,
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
        "tooth_scale": 1.20,
        "fiber_anisotropy": 0.14,
        "tooth_pattern": "lime_plaster",
        "capillary_bleed": 0.32,
        "pigment_granulation": 0.56,
        "feibai_threshold": 0.30,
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
        "tooth_scale": 2.05,
        "fiber_anisotropy": 0.48,
        "tooth_pattern": "linen_weave",
        "capillary_bleed": 0.16,
        "pigment_granulation": 0.42,
        "feibai_threshold": 0.42,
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
        "tooth_scale": 1.55,
        "fiber_anisotropy": 0.28,
        "tooth_pattern": "chalk_linen",
        "capillary_bleed": 0.22,
        "pigment_granulation": 0.68,
        "feibai_threshold": 0.48,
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
        "tooth_scale": 2.25,
        "fiber_anisotropy": 0.80,
        "tooth_pattern": "laid_paper",
        "capillary_bleed": 0.08,
        "pigment_granulation": 0.92,
        "feibai_threshold": 0.66,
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
        "tooth_scale": 1.15,
        "fiber_anisotropy": 0.20,
        "tooth_pattern": "plaster_relief",
        "capillary_bleed": 0.05,
        "pigment_granulation": 0.35,
        "feibai_threshold": 0.15,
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
            if d <= r0:
                val = max(0.0, 1.0 - (d / r0) ** 2)
                water[y][x] = val
                wet_pigment[y][x] = val * 0.9
                initial_mass += wet_pigment[y][x]

    alpha_w = 0.16 * float(preset["capillary_bleed"]) + 0.03
    alpha_p = alpha_w * 0.42  # water front outruns heavier soot/mineral particles
    gran = float(preset["pigment_granulation"])
    absorb = float(preset["absorbency"])
    evap = 0.035 + 0.03 * (1.0 - absorb)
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
                perm = 0.55 + 0.9 * (1.0 - tooth[y][x])
                lap_w = (
                    wx_bias * (water[y][x - 1] + water[y][x + 1] - 2.0 * w_c)
                    + wy_bias * (water[y - 1][x] + water[y + 1][x] - 2.0 * w_c)
                )
                lap_p = (
                    wx_bias * (wet_pigment[y][x - 1] + wet_pigment[y][x + 1] - 2.0 * p_c)
                    + wy_bias * (wet_pigment[y - 1][x] + wet_pigment[y + 1][x] - 2.0 * p_c)
                )
                nw = max(0.0, w_c + alpha_w * perm * lap_w - evap * (0.4 + 0.6 * w_c))
                np_val = max(0.0, p_c + alpha_p * perm * lap_p) if nw > 0.01 else p_c

                # Pigment settles preferentially in paper valleys and along drying rims
                valley = 1.0 - tooth[y][x]
                is_rim = 1.0 if (0.02 < nw < 0.28) else 0.0
                deposit_frac = min(0.85, (0.08 + 0.24 * gran * valley + 0.18 * gran * is_rim))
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
        "water_spread_ratio": spread_ratio,
        "edge_granulation_index": edge_granulation_index,
        "mass_conservation_ratio": round(total_final_mass / max(1e-5, initial_mass), 3),
    }


# ---------------------------------------------------------------------------
# Algorithm C — Bristle Kinematics, Ink Depletion & Dry-Brush Feibai (飛白)
# ---------------------------------------------------------------------------

def simulate_bristle_stroke(
    preset: dict[str, Any],
    bristle_count: int = 11,
    samples: int = 36,
    seed: int = 17,
) -> dict[str, Any]:
    """Simulate elastic micro-bristles depleting ink and skipping paper tooth (feibai)."""
    tooth = generate_tooth_field(samples, bristle_count, preset, seed=seed + 5)
    k_absorb = 0.55 + 1.45 * float(preset["absorbency"])
    feibai_thresh = float(preset["feibai_threshold"])

    total_slots = bristle_count * samples
    skipped = 0
    polylines: list[list[tuple[float, float, float]]] = []

    for b in range(bristle_count):
        u_offset = (b / max(1, bristle_count - 1)) - 0.5  # [-0.5, 0.5]
        # Outer bristles deplete faster than central reservoir
        ink_load = 1.0 - 0.22 * abs(u_offset)
        pts: list[tuple[float, float, float]] = []
        for s_idx in range(samples):
            s = s_idx / max(1, samples - 1)
            # Natural calligraphic pressure envelope: firm attack -> lifted middle -> tapered exit
            pressure = 0.42 + 0.58 * math.sin(math.pi * (s ** 0.78))
            ds = 1.0 / max(1, samples - 1)
            ink_load *= math.exp(-k_absorb * pressure * ds)
            paper_h = tooth[b][s_idx] * feibai_thresh
            eff = ink_load * pressure
            if eff <= paper_h:
                deposit = 0.0
                skipped += 1
            else:
                deposit = min(1.0, (eff - paper_h) / max(0.08, 1.0 - paper_h))
            pts.append((round(s, 4), round(u_offset, 4), round(deposit, 4)))
        polylines.append(pts)

    return {
        "bristle_count": bristle_count,
        "samples": samples,
        "feibai_skip_ratio": round(skipped / max(1, total_slots), 3),
        "polylines": polylines,
    }


# ---------------------------------------------------------------------------
# Algorithm D — Impasto & Bas-Relief Heightfield Raking Light
# ---------------------------------------------------------------------------

def simulate_impasto_relief(preset: dict[str, Any], grid_size: int = 24) -> dict[str, Any]:
    """Compute heightfield bristle ridges H(x,y) and matte Lambertian raking-light shading."""
    height_scale = float(preset["impasto_height"])
    az_deg, el_deg = preset["raking_light_deg"]
    az = math.radians(az_deg)
    el = math.radians(el_deg)
    lx = math.cos(el) * math.cos(az)
    ly = math.cos(el) * math.sin(az)
    lz = math.sin(el)

    h_grid: list[list[float]] = []
    for y in range(grid_size):
        row: list[float] = []
        v = (y / max(1, grid_size - 1)) * 2.0 - 1.0
        for x in range(grid_size):
            u = (x / max(1, grid_size - 1)) * 2.0 - 1.0
            envelope = max(0.0, 1.0 - (u * u * 0.7 + v * v * 1.4))
            ridges = 0.65 + 0.35 * math.cos(v * 14.0)
            row.append(height_scale * envelope * ridges)
        h_grid.append(row)

    shades: list[float] = []
    slopes: list[float] = []
    k_amb = 0.42
    for y in range(1, grid_size - 1):
        for x in range(1, grid_size - 1):
            dhdx = (h_grid[y][x + 1] - h_grid[y][x - 1]) * 0.5 * grid_size * 0.25
            dhdy = (h_grid[y + 1][x] - h_grid[y - 1][x]) * 0.5 * grid_size * 0.25
            slopes.append(math.hypot(dhdx, dhdy))
            inv_len = 1.0 / math.sqrt(dhdx * dhdx + dhdy * dhdy + 1.0)
            nx, ny, nz = -dhdx * inv_len, -dhdy * inv_len, inv_len
            ndotl = max(0.0, nx * lx + ny * ly + nz * lz)
            shades.append(k_amb + (1.0 - k_amb) * ndotl)

    return {
        "impasto_height": height_scale,
        "raking_light_deg": [az_deg, el_deg],
        "mean_slope": round(sum(slopes) / max(1, len(slopes)), 4),
        "raking_contrast": round(max(shades) - min(shades), 4) if shades else 0.0,
        "binder_specular": float(preset["binder_specular"]),
    }


# ---------------------------------------------------------------------------
# Algorithm E — Structure-Preserving Kuwahara Simplification (Anti-Photo Noise)
# ---------------------------------------------------------------------------

def kuwahara_filter_grid(grid: list[list[float]], radius: int = 2) -> list[list[float]]:
    """4-quadrant Kuwahara filter: flattens photographic noise while keeping crisp plane edges."""
    h = len(grid)
    w = len(grid[0]) if h else 0
    out = [[0.0] * w for _ in range(h)]
    quads = (
        (-radius, 0, -radius, 0),
        (0, radius, -radius, 0),
        (-radius, 0, 0, radius),
        (0, radius, 0, radius),
    )
    for y in range(h):
        for x in range(w):
            best_mean = grid[y][x]
            best_var = float("inf")
            for x0, x1, y0, y1 in quads:
                vals: list[float] = []
                for dy in range(y0, y1 + 1):
                    yy = max(0, min(h - 1, y + dy))
                    for dx in range(x0, x1 + 1):
                        xx = max(0, min(w - 1, x + dx))
                        vals.append(grid[yy][xx])
                mean = sum(vals) / len(vals)
                var = sum((v - mean) ** 2 for v in vals) / len(vals)
                if var < best_var:
                    best_var = var
                    best_mean = mean
            out[y][x] = best_mean
    return out


# ---------------------------------------------------------------------------
# Payload Assembly & Formatters (JSON / Markdown / CSS / Procedural SVG)
# ---------------------------------------------------------------------------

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


def build_tactility_profile(item: dict[str, Any]) -> dict[str, Any]:
    pm = item["physical_medium"]
    preset_id = pm["medium_preset"]
    if preset_id not in MEDIUM_PRESETS:
        raise ValueError(f"Unknown medium_preset {preset_id!r} for {item['id']}")
    preset = MEDIUM_PRESETS[preset_id]
    seed = _seed_from_id(item["id"])
    km_mixes = compute_palette_km_mixes(item["palette"])
    cap_sim = simulate_capillary_ink(preset, grid_size=20, steps=10, seed=seed)
    bristle_sim = simulate_bristle_stroke(preset, bristle_count=9, samples=28, seed=seed)
    relief_sim = simulate_impasto_relief(preset, grid_size=20)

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
            "absorbency": preset["absorbency"],
            "tooth_scale": preset["tooth_scale"],
            "fiber_anisotropy": preset["fiber_anisotropy"],
            "tooth_pattern": preset["tooth_pattern"],
            "capillary_bleed": preset["capillary_bleed"],
            "pigment_granulation": preset["pigment_granulation"],
            "feibai_threshold": preset["feibai_threshold"],
            "impasto_height": preset["impasto_height"],
            "raking_light_deg": list(preset["raking_light_deg"]),
            "binder_specular": preset["binder_specular"],
            "edge_softness_ratio": preset["edge_softness_ratio"],
            "bare_ground_target": preset["bare_ground_target"],
            "svg_turbulence_freq": preset["svg_turbulence_freq"],
            "svg_grain_opacity": preset["svg_grain_opacity"],
        },
        "kubelka_munk_mixes": km_mixes,
        "simulation_telemetry": {
            "capillary_diffusion": cap_sim,
            "bristle_feibai": {
                "bristle_count": bristle_sim["bristle_count"],
                "samples": bristle_sim["samples"],
                "feibai_skip_ratio": bristle_sim["feibai_skip_ratio"],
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


def format_tactile_svg(item: dict[str, Any]) -> str:
    """Generate a deterministic, offline abstract tactile brushstroke & pigment study SVG."""
    prof = build_tactility_profile(item)
    preset = MEDIUM_PRESETS[prof["medium_preset"]]
    seed = _seed_from_id(item["id"])
    stroke_sim = simulate_bristle_stroke(preset, bristle_count=11, samples=34, seed=seed)

    palette = item["palette"]
    ground = palette[0]["hex"]
    mid = palette[1]["hex"] if len(palette) > 1 else ground
    accent = palette[-2]["hex"] if len(palette) >= 3 else mid
    ink = palette[-1]["hex"]

    km_wash = kubelka_munk_mix(ground, accent, 0.48)
    km_deep = kubelka_munk_mix(accent, ink, 0.55)
    freq = preset["svg_turbulence_freq"]
    blur_sd = round(0.6 + 2.8 * float(preset["capillary_bleed"]), 2)
    relief_elev = max(12, round(float(preset["raking_light_deg"][1])))
    relief_scale = round(1.0 + 4.5 * float(preset["impasto_height"]), 2)

    bristle_paths: list[str] = []
    for b_idx, line in enumerate(stroke_sim["polylines"]):
        # Build discrete segments whenever deposit > 0 (naturally showing feibai gaps!)
        seg_pts: list[str] = []
        for s, u_off, dep in line:
            x = 76.0 + s * 488.0
            y = 186.0 + math.sin(s * math.pi * 1.15 - 0.35) * 42.0 + u_off * 68.0
            if dep > 0.04:
                seg_pts.append(f"{x:.1f},{y:.1f}")
            else:
                if len(seg_pts) >= 2:
                    op = round(0.28 + 0.52 * (1.0 - abs(u_off)), 2)
                    sw = round(1.8 + 2.4 * (1.0 - float(preset["feibai_threshold"]) * 0.4), 2)
                    d_str = "M " + " L ".join(seg_pts)
                    col = ink if b_idx % 2 == 0 else km_deep
                    bristle_paths.append(
                        f'    <path d="{d_str}" fill="none" stroke="{col}" stroke-width="{sw}" '
                        f'stroke-linecap="round" stroke-linejoin="round" opacity="{op}"/>'
                    )
                seg_pts = []
        if len(seg_pts) >= 2:
            op = round(0.32 + 0.52 * (1.0 - abs(line[0][1])), 2)
            sw = round(1.9 + 2.2 * (1.0 - float(preset["feibai_threshold"]) * 0.4), 2)
            d_str = "M " + " L ".join(seg_pts)
            col = ink if b_idx % 2 == 0 else km_deep
            bristle_paths.append(
                f'    <path d="{d_str}" fill="none" stroke="{col}" stroke-width="{sw}" '
                f'stroke-linecap="round" stroke-linejoin="round" opacity="{op}"/>'
            )

    swatches_svg: list[str] = []
    study_hexes = [ground, km_wash, mid, accent, km_deep, ink]
    for idx, hx in enumerate(study_hexes):
        sx = 44 + idx * 92
        swatches_svg.append(
            f'  <rect x="{sx}" y="294" width="82" height="18" fill="{hx}" stroke="{ink}" stroke-opacity="0.22"/>'
        )
        swatches_svg.append(
            f'  <text x="{sx}" y="326" font-family="ui-monospace, monospace" font-size="10" fill="{ink}" opacity="0.72">{hx}</text>'
        )

    safe_title = (
        f"{item['artist']} — {item['title']} ({item['year']}) · {prof['medium_preset']}"
        .replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
    )
    safe_meta = (
        f"Abstract tactile study | feibai={stroke_sim['feibai_skip_ratio']} "
        f"| bleed={preset['capillary_bleed']} | impasto={preset['impasto_height']} | Kubelka-Munk K/S"
    )

    return "\n".join(
        [
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360" width="640" height="360" role="img">',
            f"  <title>{safe_title}</title>",
            "  <defs>",
            '    <filter id="paper-tooth" x="0%" y="0%" width="100%" height="100%">',
            f'      <feTurbulence type="fractalNoise" baseFrequency="{freq}" numOctaves="4" seed="{seed % 97 + 1}" result="noise"/>',
            f'      <feDiffuseLighting in="noise" lighting-color="{ground}" surfaceScale="{relief_scale}" result="lit">',
            f'        <feDistantLight azimuth="{round(preset["raking_light_deg"][0])}" elevation="{relief_elev}"/>',
            "      </feDiffuseLighting>",
            '      <feBlend in="SourceGraphic" in2="lit" mode="multiply"/>',
            "    </filter>",
            '    <filter id="capillary-bleed" x="-10%" y="-10%" width="120%" height="120%">',
            f'      <feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="3" seed="{seed % 53 + 3}" result="warp"/>',
            f'      <feDisplacementMap in="SourceGraphic" in2="warp" scale="{round(4 + 14 * float(preset["capillary_bleed"]), 1)}" xChannelSelector="R" yChannelSelector="G"/>',
            f'      <feGaussianBlur stdDeviation="{blur_sd}"/>',
            "    </filter>",
            "  </defs>",
            f'  <rect width="640" height="360" fill="{ground}"/>',
            f'  <rect width="640" height="360" fill="{ground}" filter="url(#paper-tooth)" opacity="0.55"/>',
            '  <g filter="url(#capillary-bleed)" opacity="0.52">',
            f'    <ellipse cx="220" cy="176" rx="142" ry="62" fill="{km_wash}"/>',
            f'    <ellipse cx="420" cy="192" rx="135" ry="52" fill="{accent}" opacity="0.65"/>',
            "  </g>",
            '  <g id="bristle-kinematics">',
            *bristle_paths,
            "  </g>",
            f'  <text x="44" y="42" font-family="Georgia, serif" font-size="14" fill="{ink}" opacity="0.88">{safe_title}</text>',
            f'  <text x="44" y="62" font-family="ui-monospace, monospace" font-size="10.5" fill="{ink}" opacity="0.65">{safe_meta}</text>',
            *swatches_svg,
            "</svg>",
        ]
    )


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
                f"- **Support & Capillary Physics**: pattern=`{p['tooth_pattern']}`, absorbency=`{p['absorbency']}`, "
                f"bleed=`{p['capillary_bleed']}`, granulation=`{p['pigment_granulation']}` "
                f"→ simulated spread=`{sim['capillary_diffusion']['water_spread_ratio']}x`, "
                f"edge_granulation=`{sim['capillary_diffusion']['edge_granulation_index']}`"
            ),
            (
                f"- **Bristle Kinematics & Feibai (飛白)**: threshold=`{p['feibai_threshold']}` "
                f"→ simulated dry-skip ratio=`{sim['bristle_feibai']['feibai_skip_ratio']}`"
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

    assert presets_seen == set(VALID_MEDIUM_PRESETS), f"Uncovered presets: {set(VALID_MEDIUM_PRESETS) - presets_seen}"
    print(
        f"OK: tactile_paint.py self-test passed "
        f"(Kubelka-Munk #1B3A8A+#E8C547 -> {km_green} vs sRGB {naive_grey}; "
        f"capillary, feibai, impasto relief, Kuwahara, and all {len(entries)} works across {len(presets_seen)} presets OK)."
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
        choices=("markdown", "css", "svg", "json", "brief"),
        default="markdown",
        help="Output format when --id is specified (default: markdown).",
    )
    parser.add_argument(
        "--lang",
        choices=("zh", "en", "both"),
        default="both",
        help="Language for markdown and brief output (default: both).",
    )
    parser.add_argument("--self-test", action="store_true", help="Run zero-dependency algorithm self-tests.")
    return parser.parse_args()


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
        print(format_tactile_svg(match))
    else:
        print(format_tactile_markdown(match, lang=args.lang))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
