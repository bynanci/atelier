#!/usr/bin/env python3
"""Offline change detector for aligned drafts. A white mask selects the trace and its local paper."""

from __future__ import annotations

import argparse
import hashlib
import io
import json
import math
import re
from dataclasses import dataclass
from pathlib import Path

MAX_PIXELS = 24_000_000


@dataclass(frozen=True)
class Raster:
    width: int
    height: int
    rgb: bytes

    def __post_init__(self):
        check_size(self.width, self.height)
        if len(self.rgb) != self.width * self.height * 3:
            raise ValueError("Invalid pixel buffer length")


def check_size(width, height):
    if min(width, height) <= 0 or width * height > MAX_PIXELS:
        raise ValueError("Expected a nonempty image of at most 24 MP")


def read_image(path: Path) -> Raster:
    """Raw 8-bit P5/P6 are stdlib-only. Composite transparency on white paper."""
    with path.open("rb") as handle:
        magic = handle.read(2)
        if magic in (b"P5", b"P6"):
            header = magic
            for _ in range(64):
                header += handle.readline(256)
                tokens = re.sub(rb"#[^\r\n]*", b"", header).split()
                if len(tokens) >= 4:
                    break
            if len(tokens) != 4 or tokens[-1] != b"255" or not header.endswith(b"\n"):
                raise ValueError("Use a binary P5/P6 header ending with 255 and a newline")
            w, h = map(int, tokens[1:3])
            check_size(w, h)
            n = w * h * (1 if magic == b"P5" else 3)
            data = handle.read(n + 1)
            if len(data) != n:
                raise ValueError("Unexpected PNM pixel count")
            if magic == b"P5":
                return grayscale(w, h, data)
            return Raster(w, h, data)
    try:
        from PIL import Image
    except ImportError as exc:
        raise ValueError("Use P5/P6 or install the optional evals/requirements-eval.txt") from exc
    with Image.open(path) as image:
        check_size(*image.size)
        if getattr(image, "n_frames", 1) != 1:
            raise ValueError("Supply single, aligned, still images")
        result = Image.new("RGB", image.size, "white")
        layer = image.convert("RGBA")
        result.paste(layer, mask=layer.getchannel("A"))
        return Raster(*image.size, result.tobytes())


def grayscale(width, height, plane):
    data = bytearray(3 * width * height)
    for c in range(3):
        data[c::3] = plane
    return Raster(width, height, bytes(data))


def masked_ssim(a: Raster, b: Raster, mask: bytes) -> tuple[float, float]:
    """Weighted mean and worst 8x8 window. Only unedited RGB samples enter the moments."""
    c1, c2 = (0.01 * 255) ** 2, (0.03 * 255) ** 2
    total, count, worst = 0.0, 0, 1.0
    w, h = a.width, a.height
    for y in range(0, h, 8):
        for x in range(0, w, 8):
            indices = [
                3 * (j * w + i)
                for j in range(y, min(h, y + 8))
                for i in range(x, min(w, x + 8))
                if not mask[j * w + i]
            ]
            n = len(indices)
            if not n:
                continue
            ssim = 0.0
            for channel in range(3):
                u = v = xx = yy = xy = 0
                for index in indices:
                    left, right = a.rgb[index + channel], b.rgb[index + channel]
                    u += left
                    v += right
                    xx += left * left
                    yy += right * right
                    xy += left * right
                u /= n
                v /= n
                numerator = (2 * u * v + c1) * (2 * (xy / n - u * v) + c2)
                denominator = (u * u + v * v + c1) * (xx / n - u * u + yy / n - v * v + c2)
                ssim += numerator / denominator / 3
            worst = min(ssim, worst)
            total += ssim * n
            count += n
    return total / count, worst


def residuals(a: Raster, b: Raster, mask: bytes) -> tuple[float, float, float]:
    """Gaussian residual power per channel and cosine alignment in the edit region.

    The 3x3 sampled Gaussian is [1,2,1] outer [1,2,1], sigma=1/sqrt(2 log 2).
    Renormalise on the mask so an unrelated redraw cannot shift a trace statistic.
    """
    aa = bb = ab = 0.0
    w, h = a.width, a.height
    for p, edit in enumerate(mask):
        if not edit:
            continue
        y, x = divmod(p, w)
        neighbors = []
        norm = 0
        for j in range(max(0, y - 1), min(y + 2, h)):
            for i in range(max(0, x - 1), min(x + 2, w)):
                q = j * w + i
                if mask[q]:
                    weight = (2 if i == x else 1) * (2 if j == y else 1)
                    neighbors.append((3 * q, weight))
                    norm += weight
        for c in range(3):
            la = lb = 0
            for offset, weight in neighbors:
                la += a.rgb[offset + c] * weight
                lb += b.rgb[offset + c] * weight
            ra, rb = a.rgb[3 * p + c] - la / norm, b.rgb[3 * p + c] - lb / norm
            aa += ra * ra
            bb += rb * rb
            ab += ra * rb
    count = 3 * sum(mask)
    return aa / count, bb / count, ab / math.sqrt(aa * bb) if aa and bb else 0.0


def lpips_distance(a, b, mask):
    """Optional AlexNet on CPU. Require local weights and prohibit implicit downloads."""
    try:
        import lpips
        import torch
    except ImportError as exc:
        raise ValueError("LPIPS requires the optional lpips, torch and torchvision packages") from exc
    weights = Path(torch.hub.get_dir()) / "checkpoints" / "alexnet-owt-7be5be79.pth"
    if not weights.is_file() or min(a.width, a.height) < 64:
        raise ValueError("LPIPS requires cached AlexNet weights and images at least 64 by 64")
    # pnet_rand disables torchvision's pretrained fetch. Restore the feature
    # layers explicitly. Learned LPIPS calibration ships with the package.
    net = lpips.LPIPS(net="alex", pnet_rand=True, pretrained=False, verbose=False).eval()
    # PyTorch no longer opens the legacy LPIPS calibration in weights-only
    # mode. Accept only the exact 5.9 KiB package asset, never a user path.
    calibration = (Path(lpips.__file__).parent / "weights/v0.1/alex.pth").read_bytes()
    expected = "df73285e35b22355a2df87cdb6b70b343713b667eddbda73e1977e0c860835c0"
    if hashlib.sha256(calibration).hexdigest() != expected:
        raise ValueError("Unexpected LPIPS calibration. Use lpips==0.1.4")
    layers = torch.load(io.BytesIO(calibration), map_location="cpu", weights_only=False)
    net.load_state_dict(layers, strict=False)
    with weights.open("rb") as f:
        digest = hashlib.sha256()
        for block in iter(lambda: f.read(1024 * 1024), b""):
            digest.update(block)
        if digest.hexdigest() != "7be5be791159472b1fbf3c69796f7cb30dca7ad8466c2df70058c37116cdee02":
            raise ValueError("AlexNet weights do not match torchvision's official archive")
    state = torch.load(weights, map_location="cpu", weights_only=True)
    for name, module in net.net.named_modules():
        if isinstance(module, torch.nn.Conv2d):
            prefix = "features." + name.split(".")[-1] + "."
            module.load_state_dict({k: state[prefix + k] for k in ("weight", "bias")})

    def tensor(image):
        values = torch.frombuffer(bytearray(image.rgb), dtype=torch.uint8).view(-1, 3).float()
        values = values / 127.5 - 1
        values[torch.frombuffer(bytearray(mask), dtype=torch.uint8).bool()] = 0
        return values.view(1, a.height, a.width, 3).permute(0, 3, 1, 2)

    with torch.no_grad():
        distance = float(net(tensor(a), tensor(b)).item())
    if not math.isfinite(distance):
        raise ValueError("LPIPS returned a non-finite value")
    return distance


def audit(
    original: Raster,
    edited: Raster,
    region: Raster,
    *,
    ssim_min=0.99,
    local_min=0.85,
    energy_min=0.75,
    energy_max=1.25,
    alignment_min=0.90,
    lpips_max=None,
) -> dict:
    if len({(im.width, im.height) for im in (original, edited, region)}) != 1:
        raise ValueError("Images and mask must have exactly the same dimensions")
    if (
        not all(0 <= x <= 1 for x in (ssim_min, local_min, alignment_min))
        or not (0 < energy_min <= 1 <= energy_max and math.isfinite(energy_max))
        or (lpips_max is not None and not 0 <= lpips_max < math.inf)
    ):
        raise ValueError("Invalid similarity, residual or distance threshold")
    channels = region.rgb[::3]
    if channels != region.rgb[1::3] or channels != region.rgb[2::3] or not set(channels) <= {0, 255}:
        raise ValueError("Use a binary mask with white trace regions and black protected paper")
    mask = channels.translate(bytes([0] * 255 + [1]))
    inside = sum(mask)
    if not 0 < inside < len(mask):
        raise ValueError("Both edit and non-edit regions are required")
    similarity, worst = masked_ssim(original, edited, mask)
    before, after, alignment = residuals(original, edited, mask)
    ratio = after / before if before else None
    distance = lpips_distance(original, edited, mask) if lpips_max is not None else None
    issues = []
    if similarity < ssim_min or worst < local_min:
        issues.append("protected_region_changed")
    if distance is not None and distance > lpips_max:
        issues.append("lpips_distance")
    if ratio is None:
        issues.append("no_trace_evidence")
    elif ratio < energy_min:
        issues.append("smoothing")
    elif ratio > energy_max:
        issues.append("over_sharpening")
    if before and alignment < alignment_min:
        issues.append("trace_displaced")
    return {
        "passed": not issues,
        "issues": issues,
        "non_edit": {
            "pixels": len(mask) - inside,
            "ssim": similarity,
            "worst_window": worst,
            "lpips": distance,
        },
        "edit": {
            "pixels": inside,
            "original_energy": before,
            "output_energy": after,
            "energy_retention": ratio,
            "residual_alignment": alignment,
        },
        "thresholds": {
            "ssim_min": ssim_min,
            "local_min": local_min,
            "lpips_max": lpips_max,
            "energy_min": energy_min,
            "energy_max": energy_max,
            "alignment_min": alignment_min,
        },
    }


def fixture():
    w = h = 64
    mask = bytearray(w * h)
    raw = bytearray([180]) * (w * h)
    smooth, straight, sharp, redraw = [raw.copy() for _ in range(4)]
    for x in range(8, 56):
        for y in range(8, 56):
            mask[y * w + x] = 255
        for y in (20, 30, 40):
            row = y + (x % 5) - 2
            raw[row * w + x] = 90
            sharp[row * w + x] = 20
            straight[y * w + x] = 90
            for d in range(-2, 3):
                smooth[(row + d) * w + x] = 162
    redraw[:] = raw
    redraw[2 * w : 3 * w] = bytes(w)
    return tuple(grayscale(w, h, plane) for plane in (raw, mask, smooth, straight, sharp, redraw))


_SVG_MARKS_OPEN_RE = re.compile(r"""<g\b[^>]*\bid=(["'])your-marks\1[^>]*(/?)>""")
_SVG_G_TAG_RE = re.compile(r"<(/?)g\b[^>]*(/?)>")


def extract_svg_marks(svg_text: str) -> str | None:
    """Return the exact raw UTF-8 slice of `<g id="your-marks">...</g>` (or self-closing)."""
    m = _SVG_MARKS_OPEN_RE.search(svg_text)
    if not m:
        return None
    if m.group(2) == "/":
        return svg_text[m.start() : m.end()]
    depth = 1
    pos = m.end()
    for tm in _SVG_G_TAG_RE.finditer(svg_text, pos):
        is_close = tm.group(1) == "/"
        is_self = tm.group(2) == "/"
        if is_close:
            depth -= 1
            if depth == 0:
                return svg_text[m.start() : tm.end()]
        elif not is_self:
            depth += 1
    return None


def audit_svg_marks(original_svg: str, output_svg: str) -> dict:
    """Verify `<g id="your-marks">` survives background re-transfer byte-identically."""
    orig_marks = extract_svg_marks(original_svg)
    out_marks = extract_svg_marks(output_svg)
    issues = []
    if orig_marks is None:
        issues.append("missing_original_marks")
    if out_marks is None:
        issues.append("missing_output_marks")
    orig_bytes = orig_marks.encode("utf-8") if orig_marks is not None else b""
    out_bytes = out_marks.encode("utf-8") if out_marks is not None else b""
    if orig_marks is not None and out_marks is not None and orig_bytes != out_bytes:
        issues.append("marks_modified")
    return {
        "passed": not issues,
        "issues": issues,
        "original_sha256": hashlib.sha256(orig_bytes).hexdigest() if orig_marks is not None else None,
        "output_sha256": hashlib.sha256(out_bytes).hexdigest() if out_marks is not None else None,
        "original_bytes": len(orig_bytes),
        "output_bytes": len(out_bytes),
    }


def self_test():
    raw, mask, smooth, straight, sharp, redraw = fixture()
    assert audit(raw, raw, mask)["passed"]
    for image, reason in (
        (smooth, "smoothing"),
        (straight, "trace_displaced"),
        (sharp, "over_sharpening"),
        (redraw, "protected_region_changed"),
    ):
        result = audit(raw, image, mask)
        assert not result["passed"] and reason in result["issues"], result
        print(f"OK: negative control FAIL ({reason}), energy ratio {result['edit']['energy_retention']:.4f}")

    marks_block = (
        '<g id="your-marks" data-owner="user">'
        '<path d="M 12.5 18.2 L 19.8 14.1 L 27.3 21.9" fill="none" stroke="#111" stroke-width="2"/>'
        '<g data-layer="notes"><polyline points="30,40 34,37 39,42" fill="none" stroke="#222"/></g>'
        "</g>"
    )
    svg_orig = f'<svg xmlns="http://www.w3.org/2000/svg"><image href="data:image/png;base64,AAA"/>{marks_block}</svg>'
    svg_rebg = f'<svg xmlns="http://www.w3.org/2000/svg"><image href="data:image/png;base64,BBB"/>{marks_block}</svg>'
    assert audit_svg_marks(svg_orig, svg_rebg)["passed"]

    svg_smoothed = svg_rebg.replace("19.8 14.1", "20.0 18.0")
    svg_reordered = (
        '<svg xmlns="http://www.w3.org/2000/svg"><image href="data:image/png;base64,BBB"/>'
        '<g id="your-marks" data-owner="user">'
        '<g data-layer="notes"><polyline points="30,40 34,37 39,42" fill="none" stroke="#222"/></g>'
        '<path d="M 12.5 18.2 L 19.8 14.1 L 27.3 21.9" fill="none" stroke="#111" stroke-width="2"/>'
        "</g></svg>"
    )
    svg_dropped = '<svg xmlns="http://www.w3.org/2000/svg"><image href="data:image/png;base64,BBB"/></svg>'
    for tampered, reason in (
        (svg_smoothed, "marks_modified"),
        (svg_reordered, "marks_modified"),
        (svg_dropped, "missing_output_marks"),
    ):
        res = audit_svg_marks(svg_orig, tampered)
        assert not res["passed"] and reason in res["issues"], res
        print(f"OK: SVG marks negative control FAIL ({reason})")
    print("OK: raw trace & SVG marks PASS. No optional packages or network needed.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--self-test", action="store_true")
    for name in ("original", "edited", "mask"):
        parser.add_argument("--" + name, type=Path)
    parser.add_argument("--original-svg", type=Path, help="Original SVG containing <g id=\"your-marks\">.")
    parser.add_argument("--edited-svg", type=Path, help="Re-transferred SVG to audit for byte-identical marks.")
    for name, default in (
        ("ssim-min", 0.99),
        ("local-min", 0.85),
        ("energy-min", 0.75),
        ("energy-max", 1.25),
        ("alignment-min", 0.90),
    ):
        parser.add_argument("--" + name, type=float, default=default)
    parser.add_argument(
        "--lpips", action="store_true", help="Require offline LPIPS with locally cached AlexNet weights."
    )
    parser.add_argument("--lpips-max", type=float, default=0.03)
    args = parser.parse_args()
    if args.self_test:
        self_test()
        return 0
    if args.original_svg or args.edited_svg:
        if not (args.original_svg and args.edited_svg):
            parser.error("--original-svg and --edited-svg must both be provided")
        result = audit_svg_marks(
            args.original_svg.read_text(encoding="utf-8"),
            args.edited_svg.read_text(encoding="utf-8"),
        )
        print(json.dumps(result, indent=2, allow_nan=False))
        return 0 if result["passed"] else 1
    if not all((args.original, args.edited, args.mask)):
        parser.error("--original, --edited and --mask are required")
    try:
        result = audit(
            read_image(args.original),
            read_image(args.edited),
            read_image(args.mask),
            ssim_min=args.ssim_min,
            local_min=args.local_min,
            energy_min=args.energy_min,
            energy_max=args.energy_max,
            alignment_min=args.alignment_min,
            lpips_max=args.lpips_max if args.lpips else None,
        )
    except (OSError, RuntimeError, ValueError, KeyError) as exc:
        parser.error(str(exc))
    print(json.dumps(result, indent=2, allow_nan=False))
    return 0 if result["passed"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
