#!/usr/bin/env python3
"""Verify all 48 canon artists, 9 physical media, 11 brushwork grammars, 3 input modalities,
aspect-ratio preservation, and anti-grid organic stroke quality (pure-stdlib 2D DFT + autocorrelation).

Zero external Python dependencies (Python 3.10+ stdlib only).
"""

from __future__ import annotations

import argparse
import cmath
import json
import math
import sys
from html import escape
from itertools import combinations
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "scripts"), str(ROOT / "skills/atelier/scripts")]
import media_transfer as mt  # noqa: E402
import tactile_paint as tp  # noqa: E402
import visual_metrics as vm  # noqa: E402

REPRESENTATIVE_IDS = (
    "xu-wei-miscellaneous-flowers-1575",       # raw_xuan_ink / splash_calligraphic
    "fan-kuan-travelers-1000",                 # sized_silk_ink / monumental_raindrop
    "sakai-hoitsu-summer-autumn-grasses-1821", # silver_foil_tarashikomi / rinpa_tarashikomi
    "hokusai-great-wave-1831",                 # woodblock_bokashi / ukiyoe_bokashi
    "fra-angelico-annunciation-san-marco-1443",# buon_fresco_plaster / fresco_geometry
    "van-gogh-almond-blossom-1890",            # oil_impasto_glaze / swirling_impasto
    "rembrandt-jewish-bride-1667",             # oil_impasto_glaze / chiaroscuro_impasto
    "monet-water-lilies-1906",                 # oil_impasto_glaze / broken_taches
    "vermeer-milkmaid-1658",                   # oil_impasto_glaze / north_window_matte
    "kathe-kollwitz-self-portrait-1915",       # lithograph_laid_paper / charcoal_lithograph
    "huang-tu-shui-water-buffalo-1930",        # plaster_bas_relief / raking_bas_relief
)

ANTI_GRID_CHECK_IDS = (
    "van-gogh-almond-blossom-1890",
    "vermeer-milkmaid-1658",
    "xu-wei-miscellaneous-flowers-1575",
    "rembrandt-jewish-bride-1667",
    "monet-water-lilies-1906",
)


def _l2_rgb(a: bytes, b: bytes) -> float:
    return math.sqrt(sum((x - y) ** 2 for x, y in zip(a, b)) / len(a)) / 255.0


def _mean_luma(rgb: bytes) -> float:
    total = 0.0
    for i in range(0, len(rgb), 3):
        total += 0.299 * rgb[i] + 0.587 * rgb[i + 1] + 0.114 * rgb[i + 2]
    return total / (len(rgb) / 3 * 255.0)


def _synthetic_portrait_gradient(width: int = 180, height: int = 240) -> tuple[bytes, int, int]:
    """Deterministic portrait-like scene: smooth tonal gradients + local facial-feature edges."""
    buf = bytearray(width * height * 3)
    cx, cy = width * 0.5, height * 0.44
    rx, ry = width * 0.27, height * 0.30
    for y in range(height):
        yn = y / max(1, height - 1)
        row_off = y * width * 3
        for x in range(width):
            xn = x / max(1, width - 1)
            # Smooth directional background gradient.
            bg_r = 196.0 - 42.0 * xn - 28.0 * yn
            bg_g = 188.0 - 38.0 * xn - 22.0 * yn
            bg_b = 176.0 - 30.0 * xn - 18.0 * yn

            # Shoulders / torso silhouette at bottom.
            sx = (x - cx) / (width * 0.44)
            sy = (y - height * 0.96) / (height * 0.24)
            if sx * sx + sy * sy < 1.0:
                shade = 0.85 - 0.35 * xn
                r, g, b = 78.0 * shade, 90.0 * shade, 108.0 * shade
            else:
                r, g, b = bg_r, bg_g, bg_b

            # Oval head with smooth side-lit skin gradient.
            fx = (x - cx) / rx
            fy = (y - cy) / ry
            d2 = fx * fx + fy * fy
            if d2 <= 1.0:
                lit = max(0.0, min(1.0, 0.88 - 0.28 * fx - 0.12 * fy - 0.18 * d2))
                r = 232.0 * lit + 22.0
                g = 192.0 * lit + 18.0
                b = 166.0 * lit + 16.0

                # Subtle hair crown edge at top of oval.
                if fy < -0.52 + 0.14 * fx * fx:
                    r, g, b = 52.0, 44.0, 40.0

                # Local facial features: two eyes, eyebrows, nose bridge shadow, and mouth curve.
                for ex in (-0.36, 0.36):
                    # Eyebrow arc
                    if abs(fx - ex) < 0.22 and abs(fy - (-0.22 + 0.35 * (fx - ex) ** 2)) < 0.045:
                        r, g, b = 64.0, 52.0, 46.0
                    # Almond eye + pupil
                    ex_d = ((fx - ex) / 0.17) ** 2 + ((fy - (-0.08)) / 0.065) ** 2
                    if ex_d < 1.0:
                        if (fx - ex) ** 2 + (fy + 0.08) ** 2 < 0.0038:
                            r, g, b = 34.0, 32.0, 36.0
                        else:
                            r, g, b = 236.0, 230.0, 224.0
                # Nose bridge soft shadow
                if abs(fx - 0.03) < 0.055 and -0.05 < fy < 0.28:
                    r, g, b = r * 0.82, g * 0.80, b * 0.78
                # Mouth curve
                if abs(fx) < 0.24 and abs(fy - (0.42 + 0.22 * fx * fx)) < 0.042:
                    r, g, b = 156.0, 88.0, 82.0

            p = row_off + x * 3
            buf[p] = max(0, min(255, int(r)))
            buf[p + 1] = max(0, min(255, int(g)))
            buf[p + 2] = max(0, min(255, int(b)))
    return bytes(buf), width, height


def _synthetic_aspect_scene(width: int, height: int) -> tuple[bytes, int, int]:
    """Deterministic landscape/portrait scene with smooth gradient and clear diagonal/circular edges."""
    buf = bytearray(width * height * 3)
    cx, cy = width * 0.35, height * 0.32
    rad2 = (min(width, height) * 0.16) ** 2
    for y in range(height):
        yn = y / max(1, height - 1)
        row_off = y * width * 3
        for x in range(width):
            xn = x / max(1, width - 1)
            if (x - cx) ** 2 + (y - cy) ** 2 < rad2:
                r, g, b = 214, 96, 62
            elif yn < 0.56 + 0.07 * math.sin(xn * 5.2):
                r = int(226 - 24 * yn)
                g = int(218 - 18 * yn)
                b = int(202 - 14 * yn)
            else:
                r = int(54 + 28 * xn)
                g = int(76 + 22 * yn)
                b = int(112 - 18 * xn)
            p = row_off + x * 3
            buf[p], buf[p + 1], buf[p + 2] = r, g, b
    return bytes(buf), width, height


def _fft1d(vals: list[complex]) -> list[complex]:
    """Pure-stdlib iterative Cooley-Tukey radix-2 1D FFT."""
    n = len(vals)
    out = list(vals)
    j = 0
    for i in range(1, n):
        bit = n >> 1
        while j & bit:
            j ^= bit
            bit >>= 1
        j ^= bit
        if i < j:
            out[i], out[j] = out[j], out[i]
    size = 2
    while size <= n:
        half = size // 2
        step = -2.0 * math.pi / size
        w_step = cmath.exp(1j * step)
        for start in range(0, n, size):
            w = 1.0 + 0.0j
            for k in range(half):
                u = out[start + k]
                v = out[start + k + half] * w
                out[start + k] = u + v
                out[start + k + half] = u - v
                w *= w_step
        size <<= 1
    return out


def portrait_contrast(rgb: bytes) -> float:
    """Mean absolute central luminance difference near features in the 240×260 fixture."""
    def light(x: int, y: int) -> float:
        i = (y * 240 + x) * 3
        return 0.299 * rgb[i] + 0.587 * rgb[i+1] + 0.114 * rgb[i+2]

    # Two eyes with brows, nose and mouth in _synthetic_portrait_gradient.
    boxes = [(80, 92, 114, 119), (125, 92, 160, 119), (110, 114, 133, 136), (99, 138, 141, 156)]
    values = [
        0.5 * (abs(light(x+1, y) - light(x-1, y)) + abs(light(x, y+1) - light(x, y-1)))
        for left, top, right, bottom in boxes for y in range(top, bottom) for x in range(left, right)
    ]
    return round(sum(values) / len(values), 3)


def measure_grid_artifact(rgb: bytes, width: int, height: int) -> dict[str, float]:
    """Pure-stdlib 2D DFT radial peak-to-median ratio & lag spatial autocorrelation anti-grid detector."""
    if width < 128 or height < 128:
        raise ValueError("Anti-grid spectral measurement requires at least 128x128 resolution")
    crop = 128
    x0 = (width - crop) // 2
    y0 = (height - crop) // 2

    # Extract central 128x128 luma crop and remove mean.
    luma = [[0.0] * crop for _ in range(crop)]
    total = 0.0
    for y in range(crop):
        row_off = (y0 + y) * width * 3
        for x in range(crop):
            p = row_off + (x0 + x) * 3
            lv = (0.299 * rgb[p] + 0.587 * rgb[p + 1] + 0.114 * rgb[p + 2]) / 255.0
            luma[y][x] = lv
            total += lv
    mean_v = total / (crop * crop)

    # Apply 2D Hann window to suppress border leakage before 2D FFT.
    hann = [0.5 * (1.0 - math.cos(2.0 * math.pi * i / (crop - 1))) for i in range(crop)]
    rows_fft = [
        _fft1d([complex((luma[y][x] - mean_v) * hann[y] * hann[x], 0.0) for x in range(crop)])
        for y in range(crop)
    ]
    # Transpose and run column FFTs.
    cols_fft = [
        _fft1d([rows_fft[y][x] for y in range(crop)])
        for x in range(crop)
    ]

    # Collect power in mid-to-high frequency annulus r in [6, 56] (periods ~2.3px to ~21px).
    annulus_powers: list[float] = []
    ring_bins: dict[int, list[float]] = {}
    half = crop // 2
    for kx in range(crop):
        fx = kx if kx <= half else kx - crop
        col = cols_fft[kx]
        for ky in range(crop):
            fy = ky if ky <= half else ky - crop
            r = math.hypot(fx, fy)
            if 6.0 <= r <= 56.0:
                val = col[ky]
                pwr = val.real * val.real + val.imag * val.imag
                annulus_powers.append(pwr)
                rb = int(r)
                ring_bins.setdefault(rb, []).append(pwr)

    annulus_powers.sort()
    annulus_med = max(1e-12, annulus_powers[len(annulus_powers) // 2])
    max_ring_peak_ratio = 0.0
    for rb, vals in ring_bins.items():
        if len(vals) < 8:
            continue
        vals.sort()
        med = max(1e-12, vals[len(vals) // 2])
        ratio = vals[-1] / med
        if ratio > max_ring_peak_ratio:
            max_ring_peak_ratio = ratio

    # High-pass lag spatial autocorrelation (lags 5..18 px) on horizontal & vertical residuals.
    hp = [[0.0] * crop for _ in range(crop)]
    hp_var = 0.0
    for y in range(1, crop - 1):
        for x in range(1, crop - 1):
            v = luma[y][x] - 0.25 * (luma[y - 1][x] + luma[y + 1][x] + luma[y][x - 1] + luma[y][x + 1])
            hp[y][x] = v
            hp_var += v * v
    hp_var = max(1e-12, hp_var / ((crop - 2) * (crop - 2)))
    max_lag_corr = 0.0
    for lag in range(5, 19):
        cx_sum = cy_sum = 0.0
        cnt = (crop - 2 - lag) * (crop - 2)
        for y in range(1, crop - 1):
            for x in range(1, crop - 1 - lag):
                cx_sum += hp[y][x] * hp[y][x + lag]
        for y in range(1, crop - 1 - lag):
            for x in range(1, crop - 1):
                cy_sum += hp[y][x] * hp[y + lag][x]
        corr = max(cx_sum / cnt, cy_sum / cnt) / hp_var
        if corr > max_lag_corr:
            max_lag_corr = corr

    return {
        "dft_radial_peak_ratio": round(max_ring_peak_ratio, 2),
        "dft_global_peak_ratio": round(annulus_powers[-1] / annulus_med, 2),
        "max_lag_autocorr": round(max_lag_corr, 4),
    }


def _synthetic_pill_grid_control(width: int = 240, height: int = 260, pitch: int = 10) -> bytes:
    """Negative control: deliberate regular pill-grid artifact that must be flagged by measure_grid_artifact."""
    buf = bytearray(width * height * 3)
    for y in range(height):
        dy = ((y % pitch) - pitch * 0.5) / (pitch * 0.34)
        row_off = y * width * 3
        for x in range(width):
            dx = ((x % pitch) - pitch * 0.5) / (pitch * 0.42)
            v = 110 if (dx * dx + dy * dy) < 1.0 else 224
            p = row_off + x * 3
            buf[p] = buf[p + 1] = buf[p + 2] = v
    return bytes(buf)


def verify_all_styles() -> dict:
    canon = tp.load_canon()
    by_id = {w["id"]: w for w in canon}
    assert len(canon) == 48, f"Expected 48 works, got {len(canon)}"

    img_m, vid_m, aud_m = mt._synthetic_media()
    presets_seen, grammars_seen = set(), set()
    all_hashes = set()
    renders_96 = {}
    metrics_by_id = {}

    for work in canon:
        prof = tp.build_tactility_profile(work)
        presets_seen.add(prof["medium_preset"])
        res = mt.transfer_to_artist(img_m, work, width=96, height=104)
        grammars_seen.add(res["style"]["grammar"])
        all_hashes.add(res["sha256"])
        renders_96[work["id"]] = res
        metrics_by_id[work["id"]] = vm.measure_rgb(res["rgb"], res["width"], res["height"])

    assert presets_seen == set(tp.VALID_MEDIUM_PRESETS), f"Missing presets: {set(tp.VALID_MEDIUM_PRESETS) - presets_seen}"
    assert grammars_seen == set(mt.GRAMMARS), f"Missing grammars: {set(mt.GRAMMARS) - grammars_seen}"
    assert len(all_hashes) == 48, f"Expected 48 unique renders across canon, got {len(all_hashes)}"

    # Verify all 11 representative masters produce distinct outputs across image, video, and sound.
    rep_hashes = {"image": set(), "video": set(), "audio": set()}
    for aid in REPRESENTATIVE_IDS:
        w = by_id[aid]
        ri = renders_96[aid]
        rv = mt.transfer_to_artist(vid_m, w, width=96, height=104)
        ra = mt.transfer_to_artist(aud_m, w, width=96, height=104)
        rep_hashes["image"].add(ri["sha256"])
        rep_hashes["video"].add(rv["sha256"])
        rep_hashes["audio"].add(ra["sha256"])
        assert len({ri["sha256"], rv["sha256"], ra["sha256"]}) == 3, f"{aid}: modalities collided"
    for mod, hs in rep_hashes.items():
        assert len(hs) == len(REPRESENTATIVE_IDS), f"{mod}: expected {len(REPRESENTATIVE_IDS)} unique renders"

    # Physical & medium law checks across presets.
    xuan_cap = tp.simulate_capillary_ink(tp.MEDIUM_PRESETS["raw_xuan_ink"], grid_size=20, steps=10, seed=42)
    litho_cap = tp.simulate_capillary_ink(tp.MEDIUM_PRESETS["lithograph_laid_paper"], grid_size=20, steps=10, seed=42)
    oil_cap = tp.simulate_capillary_ink(tp.MEDIUM_PRESETS["oil_impasto_glaze"], grid_size=20, steps=10, seed=42)
    assert xuan_cap["water_spread_ratio"] > litho_cap["water_spread_ratio"]
    assert xuan_cap["water_spread_ratio"] > oil_cap["water_spread_ratio"]
    assert tp.MEDIUM_PRESETS["buon_fresco_plaster"]["drying_rate"] > tp.MEDIUM_PRESETS["oil_impasto_glaze"]["drying_rate"]
    assert tp.MEDIUM_PRESETS["lithograph_laid_paper"]["charcoal_bloom"] > tp.MEDIUM_PRESETS["sized_silk_ink"]["charcoal_bloom"]

    relief_hi = tp.simulate_impasto_relief(tp.MEDIUM_PRESETS["plaster_bas_relief"], grid_size=20)
    relief_lo = tp.simulate_impasto_relief(tp.MEDIUM_PRESETS["raw_xuan_ink"], grid_size=20)
    assert relief_hi["raking_contrast"] > relief_lo["raking_contrast"] * 5.0

    # Optical palette & tone separation checks on real rendered images.
    chrom_m = sum(metrics_by_id[i]["colorfulness"] for i in ("van-gogh-almond-blossom-1890", "hokusai-great-wave-1831", "hilma-af-klint-swan-17-1915", "monet-water-lilies-1906")) / 4.0
    mono_m = sum(metrics_by_id[i]["colorfulness"] for i in ("xu-wei-miscellaneous-flowers-1575", "kathe-kollwitz-self-portrait-1915", "huang-tu-shui-water-buffalo-1930")) / 3.0
    assert chrom_m > mono_m, f"Expected chromatic colorfulness ({chrom_m:.2f}) > monochrome ({mono_m:.2f})"

    dark_luma = sum(_mean_luma(renders_96[i]["rgb"]) for i in ("rembrandt-jewish-bride-1667", "caravaggio-calling-st-matthew-1600", "georges-de-la-tour-penitent-magdalen-1640")) / 3.0
    light_luma = sum(_mean_luma(renders_96[i]["rgb"]) for i in ("ma-yuan-angler-1195", "vermeer-milkmaid-1658", "berthe-morisot-cradle-1872")) / 3.0
    assert dark_luma < light_luma, f"Expected chiaroscuro luma ({dark_luma:.3f}) < light-ground luma ({light_luma:.3f})"

    # Pairwise L2 RGB separation across the 11 representative masters on the identical image.
    dists = [_l2_rgb(renders_96[a]["rgb"], renders_96[b]["rgb"]) for a, b in combinations(REPRESENTATIVE_IDS, 2)]
    min_dist = min(dists)
    med_dist = sorted(dists)[len(dists) // 2]
    assert min_dist > 0.04, f"Minimum pairwise style distance too small: {min_dist:.4f}"

    # Non-square aspect-ratio preservation checks (3:2 landscape and 2:3 portrait).
    aspect_checks = {}
    for label, (sw, sh) in (("3:2", (180, 120)), ("2:3", (120, 180))):
        a_media = mt.analyze_image_rgb(*_synthetic_aspect_scene(sw, sh))
        grid_ratio = a_media["cols"] / a_media["rows"]
        src_ratio = sw / sh
        assert abs(grid_ratio - src_ratio) < 0.04, f"{label}: grid ratio {grid_ratio:.3f} != {src_ratio:.3f}"
        a_res = mt.transfer_to_artist(a_media, by_id["van-gogh-almond-blossom-1890"])
        out_ratio = a_res["width"] / a_res["height"]
        assert abs(out_ratio - src_ratio) < 0.04, f"{label}: output ratio {out_ratio:.3f} != {src_ratio:.3f}"
        aspect_checks[label] = {
            "grid": [a_media["cols"], a_media["rows"]],
            "output": [a_res["width"], a_res["height"]],
        }

    # Anti-grid spectral & spatial autocorrelation gate at >= 240x260 on synthetic portrait gradient.
    grid_ctrl = measure_grid_artifact(_synthetic_pill_grid_control(240, 260, pitch=10), 240, 260)
    assert grid_ctrl["dft_radial_peak_ratio"] > 25.0 and grid_ctrl["max_lag_autocorr"] > 0.35, (
        f"Negative control pill-grid was not strongly detected: {grid_ctrl}"
    )

    portrait_media = mt.analyze_image_rgb(*_synthetic_portrait_gradient(180, 240))
    anti_grid_scores = {}
    for aid in ANTI_GRID_CHECK_IDS:
        p_res = mt.transfer_to_artist(portrait_media, by_id[aid], width=240, height=260)
        ag = measure_grid_artifact(p_res["rgb"], p_res["width"], p_res["height"])
        ag["feature_contrast"] = portrait_contrast(p_res["rgb"])
        anti_grid_scores[aid] = ag
        assert ag["dft_radial_peak_ratio"] < 22.0, f"{aid}: pill-grid DFT peak ratio too high ({ag})"
        assert ag["max_lag_autocorr"] < 0.05, f"{aid}: periodic spatial autocorrelation too high ({ag})"

    contrast = sum(v["feature_contrast"] for v in anti_grid_scores.values()) / len(anti_grid_scores)
    assert contrast > 9.2, f"Final pass lost local contrasts ({contrast}, v2.7 baseline 9.03)"
    return {
        "works_verified": len(canon),
        "unique_renders": len(all_hashes),
        "presets_covered": len(presets_seen),
        "grammars_covered": len(grammars_seen),
        "representative_modalities": {k: len(v) for k, v in rep_hashes.items()},
        "chromatic_colorfulness": round(chrom_m, 2),
        "monochrome_colorfulness": round(mono_m, 2),
        "chiaroscuro_luma": round(dark_luma, 3),
        "light_ground_luma": round(light_luma, 3),
        "min_pairwise_distance": round(min_dist, 4),
        "median_pairwise_distance": round(med_dist, 4),
        "aspect_ratio_checks": aspect_checks,
        "anti_grid_negative_control": grid_ctrl,
        "anti_grid_portrait_240x260": anti_grid_scores,
    }


def export_matrix(out_dir: Path) -> dict:
    out_dir.mkdir(parents=True, exist_ok=True)
    summary = verify_all_styles()
    canon = {w["id"]: w for w in tp.load_canon()}
    img_m, vid_m, aud_m = mt._synthetic_media()
    cards = []
    for aid in REPRESENTATIVE_IDS:
        w = canon[aid]
        row_imgs = []
        for label, media in (("image", img_m), ("video", vid_m), ("audio", aud_m)):
            res = mt.transfer_to_artist(media, w, width=240, height=260)
            fname = f"{aid}-{label}.png"
            (out_dir / fname).write_bytes(res["png"])
            row_imgs.append(f'<figure><img src="{fname}" width="240" height="260"><figcaption>{label}</figcaption></figure>')
        cards.append(
            f'<section class="row"><h3>{escape(w["artist"])} · {escape(w["title"])} ({escape(w["year"])})</h3>'
            f'<div class="grid">{"".join(row_imgs)}</div></section>'
        )
    html = (
        "<!doctype html><meta charset='utf-8'><title>Atelier Style Matrix</title>"
        "<style>body{font-family:Georgia,serif;background:#f8f7f2;color:#19282d;padding:24px}"
        ".grid{display:flex;gap:14px;flex-wrap:wrap}figure{margin:0}figcaption{font-size:12px;color:#555}</style>"
        f"<h1>Atelier 11-Grammar Style Verification Matrix</h1><p>{escape(json.dumps(summary))}</p>{''.join(cards)}"
    )
    (out_dir / "matrix.html").write_text(html, encoding="utf-8")
    (out_dir / "report.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")
    return summary


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--self-test", action="store_true")
    parser.add_argument("--export-matrix", type=Path, help="Export 11x3 rendered PNG matrix and offline HTML sheet.")
    args = parser.parse_args()
    try:
        report = export_matrix(args.export_matrix) if args.export_matrix else verify_all_styles()
    except (AssertionError, ValueError, OSError) as exc:
        print(f"Style verification failed: {exc}", file=sys.stderr)
        return 1
    print(json.dumps(report, indent=2, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
