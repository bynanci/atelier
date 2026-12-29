#!/usr/bin/env python3
"""Verify all 48 canon artists, 9 physical media, 11 brushwork grammars, and 3 input modalities.

Zero external Python dependencies (Python 3.10+ stdlib only).
"""

from __future__ import annotations

import argparse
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


def _l2_rgb(a: bytes, b: bytes) -> float:
    return math.sqrt(sum((x - y) ** 2 for x, y in zip(a, b)) / len(a)) / 255.0


def _mean_luma(rgb: bytes) -> float:
    total = 0.0
    for i in range(0, len(rgb), 3):
        total += 0.299 * rgb[i] + 0.587 * rgb[i + 1] + 0.114 * rgb[i + 2]
    return total / (len(rgb) / 3 * 255.0)


def verify_all_styles() -> dict:
    canon = tp.load_canon()
    by_id = {w["id"]: w for w in canon}
    assert len(canon) == 48, f"Expected 48 works, got {len(canon)}"

    img_m, vid_m, aud_m = mt._synthetic_media()
    presets_seen, grammars_seen = set(), set()
    all_hashes = set()
    renders_160 = {}
    metrics_by_id = {}

    for work in canon:
        prof = tp.build_tactility_profile(work)
        presets_seen.add(prof["medium_preset"])
        res = mt.transfer_to_artist(img_m, work, width=96, height=104)
        grammars_seen.add(res["style"]["grammar"])
        all_hashes.add(res["sha256"])
        renders_160[work["id"]] = res
        metrics_by_id[work["id"]] = vm.measure_rgb(res["rgb"], res["width"], res["height"])

    assert presets_seen == set(tp.VALID_MEDIUM_PRESETS), f"Missing presets: {set(tp.VALID_MEDIUM_PRESETS) - presets_seen}"
    assert grammars_seen == set(mt.GRAMMARS), f"Missing grammars: {set(mt.GRAMMARS) - grammars_seen}"
    assert len(all_hashes) == 48, f"Expected 48 unique renders across canon, got {len(all_hashes)}"

    # Verify all 11 representative masters produce distinct outputs across image, video, and sound.
    rep_hashes = {"image": set(), "video": set(), "audio": set()}
    for aid in REPRESENTATIVE_IDS:
        w = by_id[aid]
        ri = renders_160[aid]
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

    dark_luma = sum(_mean_luma(renders_160[i]["rgb"]) for i in ("rembrandt-jewish-bride-1667", "caravaggio-calling-st-matthew-1600", "georges-de-la-tour-penitent-magdalen-1640")) / 3.0
    light_luma = sum(_mean_luma(renders_160[i]["rgb"]) for i in ("ma-yuan-angler-1195", "vermeer-milkmaid-1658", "berthe-morisot-cradle-1872")) / 3.0
    assert dark_luma < light_luma, f"Expected chiaroscuro luma ({dark_luma:.3f}) < light-ground luma ({light_luma:.3f})"

    # Pairwise L2 RGB separation across the 11 representative masters on the identical image.
    dists = [_l2_rgb(renders_160[a]["rgb"], renders_160[b]["rgb"]) for a, b in combinations(REPRESENTATIVE_IDS, 2)]
    min_dist = min(dists)
    med_dist = sorted(dists)[len(dists) // 2]
    assert min_dist > 0.04, f"Minimum pairwise style distance too small: {min_dist:.4f}"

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
