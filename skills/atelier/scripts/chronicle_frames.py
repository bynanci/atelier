"""Lossless local frame export. Replay coordinates, never a user's source bitmap."""
from __future__ import annotations

import base64
import hashlib
import json
import math
import struct
import tempfile
import zlib
from pathlib import Path

import chronicle
import tactile_paint as tp


def _rgb(value):
    return bytes.fromhex(value[1:])


def _png(w: int, h: int, pixels: bytes) -> bytes:
    def chunk(name, data):
        return struct.pack(">I", len(data)) + name + data + struct.pack(">I", zlib.crc32(name + data))

    scanlines = b"".join(b"\0" + pixels[i:i+w*3] for i in range(0, len(pixels), w*3))
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">2I5B", w, h, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(scanlines, level=6)) + chunk(b"IEND", b""))


def _paper(h):
    color = _rgb(h["paper"])
    w, height = h["width"], h["height"]
    pixels = bytearray(color * (w * height))
    if h["surface"]:
        s = h["surface"]
        gain = s["grain_milli"] / 1000 * 145
        for i in range(w * height):
            grain = (tp._hash01(i % w, i // w, s["seed"]) - 0.5) * gain
            for j in range(3 * i, 3 * i + 3):
                pixels[j] = min(255, max(0, round(pixels[j] + grain)))
    return pixels


def _deposit(pixels, offset, rgb, alpha, multiply=False):
    for i, value in enumerate(rgb):
        base = pixels[offset + i]
        target = (value * base + 127) // 255 if multiply else value
        pixels[offset + i] = (alpha * target + (255 - alpha) * base + 127) // 255


def _wash(pixels, surface, recipe):
    alpha = base64.b64decode(surface["wash"])
    cx, cy, rx, ry = surface["wash_box"]
    color = _rgb(tp.kubelka_munk_mix(recipe["a"], recipe["b"], recipe["ratio"] / 1000))

    def texel(i, center, radius):
        u = min(31, max(0, 16 * (i + 0.5 - center) / radius + 15.5))
        return int(u), min(31, int(u) + 1), u - int(u)

    xx = [(x, *texel(x, cx, rx)) for x in range(max(0, cx-rx), min(576, cx+rx))]
    for y in range(max(0, cy-ry), min(288, cy+ry)):
        top, bottom, v = texel(y, cy, ry)
        for x, left, right, u in xx:
            a = alpha[32 * top + left] * (1-u) + alpha[32 * top + right] * u
            b = alpha[32 * bottom + left] * (1-u) + alpha[32 * bottom + right] * u
            weight = round(a * (1-v) + b * v)
            if weight:
                _deposit(pixels, 3 * (640 * y + x), color, weight)


def _study(paper, h, strokes, count):
    """Place the wash underneath the max-coverage masks, matching brush.js."""
    pixels, s = paper.copy(), h["surface"]
    if count > 13:
        _wash(pixels, s, strokes[13]["pigment"])
    if count == 1:
        return pixels

    def strands(start, stop):
        return [[v for x, y, _, coverage, *_ in row["samples"] for v in (x, y, coverage)]
                for row in strokes[start:min(stop, count)]]

    packet = dict(s, size=(640, 288), ghost=strands(1, 4), broad=strands(4, 13),
                  fine=strands(14, 19), radii=[strokes[i]["radius_100"]/100 for i in (4, 14)])
    for name, idx in (("broad", 1), ("fine", 14)):
        if name == "fine" and count <= idx:
            continue
        pigment = _rgb(strokes[idx]["pigment"]["a"])
        for i, alpha in enumerate(tp.study_mask(packet, name)):
            if alpha and i % 640 < 576:
                _deposit(pixels, 3 * i, pigment, alpha, name == "fine" and s["glaze"] >= 100)
    return pixels


def _hand(pixels, w, h, stroke):
    """Round caps on the recorded polyline. No spline fit or resampling.

    Scan a narrow band, even for a diagonal spanning the whole page. The
    fixed pen width matches the two original pens. Pressure is documentary.
    """
    color = _rgb(stroke["pigment"]["a"])
    radius = stroke["radius_100"] / 100
    rows = stroke["samples"]
    prev = rows[0]
    for row in rows:
        x0, y0 = prev[:2]
        x1, y1 = row[:2]
        prev = row
        steep = abs(y1-y0) > abs(x1-x0)
        if steep:
            x0, y0, x1, y1 = y0, x0, y1, x1
        dx, dy = x1-x0, y1-y0
        den = dx*dx + dy*dy
        width, height = (h, w) if steep else (w, h)
        for x in range(max(0, math.floor(min(x0, x1)-radius)), min(width, math.ceil(max(x0, x1)+radius))):
            center = y0 + dy * min(1, max(0, (x+0.5-x0)/dx)) if dx else y0
            for y in range(max(0, math.floor(center-2*radius)), min(height, math.ceil(center+2*radius))):
                u, v = x+0.5-x0, y+0.5-y0
                t = min(1, max(0, (u*dx+v*dy)/den)) if den else 0
                if (u-t*dx)**2 + (v-t*dy)**2 <= radius*radius:
                    offset = 3 * (x*w+y if steep else y*w+x)
                    pixels[offset:offset+3] = color


def frames(header: dict, strokes: list, every: int):
    """Yield (stroke count, PNG). Keep only the paper and current frame."""
    if type(every) is not int or not 1 <= every <= chronicle.MAX_STROKES:
        raise ValueError("Use --every 1..10000")
    w, h = header["width"], header["height"]
    if w*h*math.ceil(len(strokes)/every) > 500_000_000:
        raise ValueError("Frame budget exceeded. Increase --every or export a shorter log.")
    n = 0 if header["track"] == "studio" else len(chronicle.STUDY)
    span = sum(max(abs(a[0]-b[0]), abs(a[1]-b[1])) for s in strokes[n:]
               for a, b in zip(s["samples"], s["samples"][1:]))
    if span > 2_000_000:
        raise ValueError("Pen travel exceeds the local raster budget.")
    paper = _paper(header)
    current = None
    for start in range(0, len(strokes), every):
        stop = min(start+every, len(strokes))
        if current is None or start < n:
            current = _study(paper, header, strokes, min(stop, n)) if n else paper.copy()
        for stroke in strokes[max(n, start):stop]:
            _hand(current, w, h, stroke)
        yield stop, _png(w, h, current)


def final_png(header: dict, strokes: list) -> bytes:
    return next(frames(header, strokes, len(strokes)))[1]


def export(log, directory: Path, every=1) -> dict:
    """Verify before writing, and publish a complete new directory or nothing."""
    header, strokes, root = log
    if directory.exists() or directory.is_symlink():
        raise ValueError("Choose a new directory for the frame sequence")
    report = {"schema": "atelier.frames/v1", "chronicle_sha256": root, "every": every, "frames": []}
    with tempfile.TemporaryDirectory(dir=directory.parent, prefix=".atelier-") as tmp:
        folder = Path(tmp)
        for count, data in frames(header, strokes, every):
            path = folder / f"frame-{len(report['frames'])+1:06}.png"
            path.write_bytes(data)
            last = strokes[count-1]
            report["frames"].append({"file": path.name, "through_stroke": count,
                                     "end_ms": last["t_ms"] + last["samples"][-1][2],
                                     "sha256": hashlib.sha256(data).hexdigest()})
        (folder / "frames.json").write_bytes((json.dumps(report, indent=2, sort_keys=True) + "\n").encode())
        if directory.exists() or directory.is_symlink():
            raise ValueError("Destination exists")
        folder.rename(directory)
    return report
