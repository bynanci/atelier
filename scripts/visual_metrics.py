"""Pixel descriptors and exact matched tests. No aesthetic thresholds or learned classifiers."""

from __future__ import annotations

import base64
import io
import math
import random
import statistics
from itertools import groupby

METRICS = {
    "texture": "微表面殘差",
    "colorfulness": "彩度 M",
    "saturation_pct": "高飽和 %",
    "ma_pct": "低梯度 Ma %",
    "hard_pct": "硬邊 %",
}
DRAWS = 5_000
LONG_EDGE = 768


def decode(raw: bytes):
    """Read a single raster only. Strip metadata on the in-memory analysis copy."""
    try:
        from PIL import Image, ImageOps
    except ImportError as exc:
        raise ValueError(
            "To read images, install evals/requirements-eval.txt in a separate environment"
        ) from exc
    with Image.open(io.BytesIO(raw), formats=("PNG", "JPEG", "WEBP")) as src:
        if src.width * src.height > 32_000_000 or getattr(src, "n_frames", 1) != 1:
            raise ValueError("Use a still image of at most 32 megapixels")
        image = ImageOps.exif_transpose(src).convert("RGBA")
        size = image.size
        # Treat input as sRGB. Composite before resampling to avoid hidden RGB bleeding through.
        white = Image.new("RGB", size, "white")
        white.paste(image, mask=image.getchannel("A"))
        if max(size) > LONG_EDGE:
            target = tuple(max(1, round(n * LONG_EDGE / max(size))) for n in size)
            white = white.resize(target, Image.Resampling.LANCZOS)
    return size, white


def data_uri(image, *, lossless=True) -> str:
    """Encode from fresh, white-composited pixels. Never forward file headers or paths."""
    encoded = io.BytesIO()
    if lossless:
        image.save(encoded, "PNG")
        mime = "png"
    else:
        image.save(encoded, "JPEG", quality=91, subsampling=0)
        mime = "jpeg"
    return f"data:image/{mime};base64," + base64.b64encode(encoded.getvalue()).decode("ascii")


def reflected(i: int, length: int) -> int:
    """Half-sample symmetry, as in scipy.ndimage's mode='reflect'."""
    x = i % (2 * length)
    return min(x, 2 * length - 1 - x)


def measure_rgb(rgb: bytes, width: int, height: int) -> dict[str, float]:
    """Five area-weighted whole-image descriptors at the supplied resolution, stdlib only."""
    n = width * height
    if min(width, height) < 1 or len(rgb) != n * 3:
        raise ValueError("RGB byte length must match a nonempty raster")
    rg_sum = yb_sum = rg2 = yb2 = saturated = 0
    luminance = []
    pixels = iter(rgb)
    for _ in range(height):
        row = []
        for _ in range(width):
            r, g, b = next(pixels), next(pixels), next(pixels)
            rg, yb = r - g, (r + g) * 0.5 - b
            rg_sum += rg
            rg2 += rg * rg
            yb_sum += yb
            yb2 += yb * yb
            peak = max(r, g, b)
            saturated += 100 * (peak - min(r, g, b)) > 65 * peak
            row.append((0.299 * r + 0.587 * g + 0.114 * b) / 255)
        luminance.append(row)
    means2 = (rg_sum / n) ** 2 + (yb_sum / n) ** 2
    colorfulness = math.sqrt(max(0, (rg2 + yb2) / n - means2)) + 0.3 * math.sqrt(means2)

    offsets = range(-5, 6)
    weights = [math.exp(-0.5 * (i / 1.2) ** 2) for i in offsets]
    kernel = [v / sum(weights) for v in weights]
    indices = [[reflected(x + i, width) for i in offsets] for x in range(width)]
    horizontal = [
        [sum(w * line[i] for w, i in zip(kernel, neighbors)) for neighbors in indices] for line in luminance
    ]
    quiet = hard = 0
    residual = 0.0
    for y, middle in enumerate(luminance):
        strip = [horizontal[reflected(y + i, height)] for i in offsets]
        upper, lower = luminance[max(0, y - 1)], luminance[min(height - 1, y + 1)]
        for x, column in enumerate(zip(*strip)):
            blurred = sum(w * v for w, v in zip(kernel, column))
            residual += abs(middle[x] - blurred)
            left, right = max(0, x - 1), min(width - 1, x + 1)
            gx = upper[right] - upper[left] + 2 * (middle[right] - middle[left]) + lower[right] - lower[left]
            gy = lower[left] - upper[left] + 2 * (lower[x] - upper[x]) + lower[right] - upper[right]
            gradient = math.hypot(gx, gy) / 4
            quiet += gradient < 0.04
            hard += gradient > 0.18
    return {
        "texture": residual * 100 / n,
        "colorfulness": colorfulness,
        "saturation_pct": saturated * 100 / n,
        "ma_pct": quiet * 100 / n,
        "hard_pct": hard * 100 / n,
    }


def signed_rank(deltas: list[float]) -> dict:
    """Exact two-sided Wilcoxon, dropping zero differences and using midranks for ties.

    Multiply ranks by two for an integer subset-sum distribution, including tied ranks.
    Round only to suppress binary noise from equivalent computed differences.
    """
    diffs = sorted((round(x, 10) for x in deltas if round(x, 10)), key=abs)
    ranks, positive = [], 0
    for _, group in groupby(diffs, key=abs):
        values = list(group)
        twice = 2 * len(ranks) + len(values) + 1
        positive += twice * sum(x > 0 for x in values)
        ranks.extend([twice] * len(values))
    counts = [1]
    for rank in ranks:
        counts = [a + b for a, b in zip(counts + [0] * rank, [0] * rank + counts)]
    w = min(positive, sum(ranks) - positive)
    return {"nonzero": len(ranks), "w": w / 2, "p": min(1.0, 2 * sum(counts[: w + 1]) / (2 ** len(ranks)))}


def holm(p_values: dict[str, float]) -> dict[str, float]:
    result = {}
    last = 0.0
    for i, (name, p) in enumerate(sorted(p_values.items(), key=lambda item: item[1])):
        last = min(1.0, max(last, p * (len(p_values) - i)))
        result[name] = last
    return result


def mcnemar(pairs: list[tuple[bool, bool]]) -> dict:
    """Exact two-sided paired binary test, conditional on discordant pairs."""
    gains = pairs.count((False, True))
    losses = pairs.count((True, False))
    n = gains + losses
    tail = sum(math.comb(n, i) for i in range(min(gains, losses) + 1))
    return {
        "n": len(pairs),
        "gains": gains,
        "losses": losses,
        "control": sum(a for a, _ in pairs),
        "material": sum(b for _, b in pairs),
        "p": min(1.0, 2 * tail / 2**n) if pairs else None,
    }


def paired(rows: list[tuple[dict, dict]]) -> dict:
    """Resample whole prompt pairs."""
    if not rows:
        return {}
    result = {}
    for metric in METRICS:
        differences = [b[metric] - a[metric] for a, b in rows]
        n = len(differences)
        ci = None
        if n > 1:
            rng = random.Random(210)
            draws = sorted(sum(rng.choices(differences, k=n)) / n for _ in range(DRAWS))
            ci = [draws[124], draws[4874]]
        result[metric] = {
            "n": n,
            "mean_delta": statistics.fmean(differences),
            "bootstrap_95": ci,
            **signed_rank(differences),
        }
    for metric, adjusted in holm({k: v["p"] for k, v in result.items()}).items():
        result[metric]["holm_p"] = adjusted
    return result


def fisher_exact(row_a: tuple[int, int], row_b: tuple[int, int]) -> float:
    """Two-sided conditional test used only to check the published historical counts."""
    n_a, n_b = sum(row_a), sum(row_b)
    successes = row_a[0] + row_b[0]

    def weight(x):
        return math.comb(n_a, x) * math.comb(n_b, successes - x)

    observed = weight(row_a[0])
    support = range(max(0, successes - n_b), min(n_a, successes) + 1)
    return sum(weight(x) for x in support if weight(x) <= observed) / math.comb(n_a + n_b, successes)


# Medium-conditioned Tier-I physical-surface expectations.
# High-grain/dry-brush media expect active micro-surface residuals; deliberately
# veiled/atmospheric/fresco media instead expect low hard-edge density, high quiet
# Ma, and low neon saturation (S > 0.65), preventing false failures on soft masters.
TIER1_MEDIUM_BANDS: dict[str, dict] = {
    "raw_xuan_ink": {
        "profile": "high_micro_surface",
        "bounds": {"texture": {"min": 0.8}, "ma_pct": {"min": 20.0}, "saturation_pct": {"max": 25.0}},
    },
    "woodblock_bokashi": {
        "profile": "high_micro_surface",
        "bounds": {"texture": {"min": 0.8}, "saturation_pct": {"max": 45.0}},
    },
    "lithograph_laid_paper": {
        "profile": "high_micro_surface",
        "bounds": {"texture": {"min": 0.8}, "ma_pct": {"min": 15.0}, "saturation_pct": {"max": 15.0}},
    },
    "oil_impasto_glaze": {
        "profile": "high_micro_surface",
        "bounds": {"texture": {"min": 0.9}, "saturation_pct": {"max": 45.0}},
    },
    "plaster_bas_relief": {
        "profile": "high_micro_surface",
        "bounds": {"texture": {"min": 0.7}, "saturation_pct": {"max": 20.0}},
    },
    "sized_silk_ink": {
        "profile": "soft_atmospheric",
        "bounds": {"hard_pct": {"max": 8.0}, "ma_pct": {"min": 40.0}, "saturation_pct": {"max": 22.0}},
    },
    "buon_fresco_plaster": {
        "profile": "soft_atmospheric",
        "bounds": {"hard_pct": {"max": 10.0}, "ma_pct": {"min": 35.0}, "saturation_pct": {"max": 22.0}},
    },
    "chalk_matte_oil": {
        "profile": "soft_atmospheric",
        "bounds": {"hard_pct": {"max": 10.0}, "ma_pct": {"min": 30.0}, "saturation_pct": {"max": 28.0}},
    },
    "silver_foil_tarashikomi": {
        "profile": "soft_atmospheric",
        "bounds": {"hard_pct": {"max": 12.0}, "ma_pct": {"min": 30.0}, "saturation_pct": {"max": 30.0}},
    },
}


def evaluate_tier1_medium(metrics: dict[str, float], preset: str) -> dict:
    """Evaluate one image's descriptors against its medium-conditioned Tier-I interval."""
    spec = TIER1_MEDIUM_BANDS.get(preset)
    if spec is None:
        raise ValueError(f"Unknown medium preset for Tier-I evaluation: {preset!r}")
    checks: dict[str, dict] = {}
    failed: list[str] = []
    for metric, rule in spec["bounds"].items():
        if metric not in metrics:
            raise ValueError(f"Missing descriptor {metric!r} for Tier-I evaluation")
        val = float(metrics[metric])
        ok = True
        if "min" in rule and val < rule["min"]:
            ok = False
        if "max" in rule and val > rule["max"]:
            ok = False
        checks[metric] = {"value": round(val, 4), **rule, "passed": ok}
        if not ok:
            failed.append(metric)
    return {
        "preset": preset,
        "profile": spec["profile"],
        "passed": not failed,
        "checks": checks,
        "failed_checks": failed,
    }


def evaluate_tier1_cases(records: list[dict]) -> dict:
    """Evaluate matched control/material records under medium-conditioned Tier-I bands.

    Missing images remain strictly 'pending'—never fabricated.
    """
    by_case: dict[str, dict] = {}
    paired_pass: list[tuple[bool, bool]] = []
    for row in records:
        preset = row["preset"]
        case_out: dict[str, dict] = {"preset": preset, "profile": TIER1_MEDIUM_BANDS[preset]["profile"]}
        for arm in ("control", "material"):
            m = row.get(arm, {}).get("metrics")
            if m is None:
                case_out[arm] = {"status": "pending"}
            else:
                case_out[arm] = {"status": "evaluated", **evaluate_tier1_medium(m, preset)}
        if case_out["control"].get("status") == "evaluated" and case_out["material"].get("status") == "evaluated":
            paired_pass.append((bool(case_out["control"]["passed"]), bool(case_out["material"]["passed"])))
        by_case[row["id"]] = case_out
    complete = len(paired_pass) == len(records) and len(records) > 0
    return {
        "status": "complete" if complete else "pending",
        "evaluated_pairs": len(paired_pass),
        "target_pairs": len(records),
        "control_pass": sum(a for a, _ in paired_pass),
        "material_pass": sum(b for _, b in paired_pass),
        "mcnemar": mcnemar(paired_pass) if complete else None,
        "by_case": by_case,
    }
