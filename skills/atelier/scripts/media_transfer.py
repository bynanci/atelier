#!/usr/bin/env python3
"""Zero-dependency offline multimodal transfer engine for bynanci/atelier.

Transfers local images (PNG/PPM/PGM, or JPEG/WebP when Pillow is optionally installed),
video frame sequences (directory of frames or JSON descriptor), and PCM WAV audio
through Atelier's 48 public-domain masters, 11 brushwork grammars, and 9 physical media.

Uses Python 3.10+ standard library only. Never modifies user-supplied marks or uploads files.
"""

from __future__ import annotations

import argparse
import base64
import hashlib
import json
import math
import struct
import sys
import wave
import zlib
from html import escape
from pathlib import Path
from typing import Any

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))
import tactile_paint as tp  # noqa: E402

GRID_W = 48
GRID_H = 52
AUDIO_WINDOWS = 32

GRAMMARS: dict[str, dict[str, Any]] = {
    "monumental_raindrop": dict(
        density=0.92, stroke_len=0.65, stroke_w=0.72, swirl=0.08, contour=0.45,
        glaze=0.56, ma_reserve=0.28, hatch=0.58, relief=0.14,
        label_zh="巨碑雨點皴", label_en="Monumental raindrop strokes",
    ),
    "splash_calligraphic": dict(
        density=0.52, stroke_len=1.38, stroke_w=1.05, swirl=0.22, contour=0.34,
        glaze=0.48, ma_reserve=0.56, hatch=0.18, relief=0.05,
        label_zh="潑墨飛白寫意", label_en="Splashed calligraphic ink & feibai",
    ),
    "rinpa_tarashikomi": dict(
        density=0.58, stroke_len=0.95, stroke_w=1.35, swirl=0.18, contour=0.26,
        glaze=0.72, ma_reserve=0.46, hatch=0.05, relief=0.12,
        label_zh="銀箔垂込滴色", label_en="Silver-foil tarashikomi pooling",
    ),
    "ukiyoe_bokashi": dict(
        density=0.76, stroke_len=1.24, stroke_w=0.92, swirl=0.12, contour=0.96,
        glaze=0.38, ma_reserve=0.30, hatch=0.12, relief=0.08,
        label_zh="木版暈染與刻線", label_en="Woodblock bokashi & carved keylines",
    ),
    "fresco_geometry": dict(
        density=0.68, stroke_len=0.88, stroke_w=1.15, swirl=0.04, contour=0.62,
        glaze=0.32, ma_reserve=0.34, hatch=0.10, relief=0.16,
        label_zh="濕壁粉質色面", label_en="Matte fresco mineral planes",
    ),
    "chiaroscuro_impasto": dict(
        density=0.82, stroke_len=0.92, stroke_w=1.22, swirl=0.16, contour=0.42,
        glaze=0.84, ma_reserve=0.18, hatch=0.24, relief=0.78,
        label_zh="明暗罩染厚塗", label_en="Chiaroscuro glaze & lit impasto",
    ),
    "swirling_impasto": dict(
        density=0.95, stroke_len=1.48, stroke_w=1.12, swirl=0.92, contour=0.52,
        glaze=0.66, ma_reserve=0.14, hatch=0.15, relief=0.88,
        label_zh="流向旋動厚塗", label_en="Directional swirling impasto",
    ),
    "broken_taches": dict(
        density=0.88, stroke_len=0.78, stroke_w=1.06, swirl=0.38, contour=0.28,
        glaze=0.74, ma_reserve=0.24, hatch=0.22, relief=0.62,
        label_zh="碎色並置筆塊", label_en="Broken chromatic taches",
    ),
    "north_window_matte": dict(
        density=0.66, stroke_len=0.84, stroke_w=0.95, swirl=0.06, contour=0.32,
        glaze=0.52, ma_reserve=0.38, hatch=0.16, relief=0.24,
        label_zh="北窗柔光啞面", label_en="Hushed north-window matte",
    ),
    "charcoal_lithograph": dict(
        density=0.84, stroke_len=1.05, stroke_w=0.85, swirl=0.14, contour=0.82,
        glaze=0.28, ma_reserve=0.36, hatch=0.95, relief=0.22,
        label_zh="石版炭筆排線", label_en="Lithograph charcoal & hatching",
    ),
    "raking_bas_relief": dict(
        density=0.78, stroke_len=0.72, stroke_w=1.08, swirl=0.05, contour=0.72,
        glaze=0.16, ma_reserve=0.22, hatch=0.38, relief=0.98,
        label_zh="斜光淺浮雕", label_en="Raking-light bas-relief",
    ),
}


def _clamp(v: float, lo: float = 0.0, hi: float = 1.0) -> float:
    return lo if v < lo else (hi if v > hi else v)


def _hex_rgb(hx: str) -> tuple[int, int, int]:
    h = hx.lstrip("#")
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16))


def _luma_hex(hx: str) -> float:
    r, g, b = _hex_rgb(hx)
    return (0.299 * r + 0.587 * g + 0.114 * b) / 255.0


def _chroma_hex(hx: str) -> float:
    r, g, b = _hex_rgb(hx)
    return (max(r, g, b) - min(r, g, b)) / 255.0


def grammar_for_work(work: dict[str, Any]) -> str:
    aid = work.get("id", "")
    preset = work.get("physical_medium", {}).get("medium_preset", "")
    if preset == "plaster_bas_relief" or aid.startswith("huang-tu-shui-"):
        return "raking_bas_relief"
    if preset == "lithograph_laid_paper" or aid.startswith("kathe-kollwitz-"):
        return "charcoal_lithograph"
    if preset == "silver_foil_tarashikomi" or aid.startswith("sakai-hoitsu-"):
        return "rinpa_tarashikomi"
    if preset == "woodblock_bokashi" or aid.startswith(("hokusai-", "hiroshige-")):
        return "ukiyoe_bokashi"
    if preset == "buon_fresco_plaster" or aid.startswith("fra-angelico-"):
        return "fresco_geometry"
    if aid.startswith(("fan-kuan-", "guo-xi-", "li-tang-", "jeong-seon-")):
        return "monumental_raindrop"
    if aid.startswith(("rembrandt-", "caravaggio-", "georges-de-la-tour-", "chardin-", "millet-")):
        return "chiaroscuro_impasto"
    if aid.startswith(("van-gogh-", "munch-", "chen-cheng-po-", "turner-")):
        return "swirling_impasto"
    if aid.startswith(("monet-", "berthe-morisot-", "mary-cassatt-", "cezanne-", "corot-", "bruegel-", "friedrich-")):
        return "broken_taches"
    if aid.startswith(("vermeer-", "uemura-shoen-", "hishida-shunso-")) or preset == "chalk_matte_oil":
        return "north_window_matte"
    return "splash_calligraphic"


def style_profile(work: dict[str, Any]) -> dict[str, Any]:
    grammar = grammar_for_work(work)
    spec = GRAMMARS[grammar]
    preset_id = work["physical_medium"]["medium_preset"]
    raw_hexes = [sw["hex"].upper() for sw in work["palette"]]
    swatches = sorted(raw_hexes, key=_luma_hex)
    ink, light = swatches[0], swatches[-1]
    mid = swatches[1] if len(swatches) > 2 else ink
    accent = max(swatches, key=_chroma_hex)
    max_chroma = max(_chroma_hex(h) for h in swatches)
    is_mono = (
        preset_id in ("lithograph_laid_paper", "plaster_bas_relief")
        or (max_chroma < 0.22 and preset_id in ("raw_xuan_ink", "sized_silk_ink"))
    )
    if preset_id == "plaster_bas_relief":
        ground = "#E6DDC9"
    elif preset_id == "lithograph_laid_paper":
        ground = "#EDE6D9"
    elif _luma_hex(light) < 0.45:
        ground = ink
    else:
        ground = light
    return {
        "id": work["id"],
        "artist": work["artist"],
        "title": work["title"],
        "year": work["year"],
        "preset": preset_id,
        "grammar": grammar,
        "stroke_style": spec,
        "palette": {
            "ground": ground,
            "light": light,
            "mid": mid,
            "accent": accent,
            "ink": ink,
            "swatches": swatches,
            "is_monochrome": is_mono,
            "mean_luma": round(sum(_luma_hex(h) for h in swatches) / len(swatches), 4),
            "color_span": round(_luma_hex(light) - _luma_hex(ink), 4),
        },
        "seed": tp._seed_from_id(work["id"]),
    }


# ---------------------------------------------------------------------------
# Pure-Stdlib Image (PNG / PPM / PGM) & WAV Decoders + PNG Encoder
# ---------------------------------------------------------------------------

def _paeth(a: int, b: int, c: int) -> int:
    p = a + b - c
    pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
    if pa <= pb and pa <= pc:
        return a
    return b if pb <= pc else c


def decode_png_bytes(data: bytes) -> tuple[bytes, int, int]:
    """Decode non-interlaced 8-bit PNG (RGB, RGBA, Gray, Gray+Alpha, Indexed) to RGB bytes."""
    if data[:8] != b"\x89PNG\r\n\x1a\n":
        raise ValueError("Not a valid PNG file")
    pos = 8
    width = height = bit_depth = color_type = interlace = 0
    plte = b""
    trns = b""
    idat = bytearray()
    while pos + 8 <= len(data):
        length = struct.unpack(">I", data[pos : pos + 4])[0]
        ctype = data[pos + 4 : pos + 8]
        chunk = data[pos + 8 : pos + 8 + length]
        pos += 12 + length
        if ctype == b"IHDR":
            width, height, bit_depth, color_type, _, _, interlace = struct.unpack(">2I5B", chunk)
            if bit_depth != 8 or interlace != 0:
                raise ValueError("Only 8-bit non-interlaced PNG supported in pure stdlib")
        elif ctype == b"PLTE":
            plte = chunk
        elif ctype == b"tRNS":
            trns = chunk
        elif ctype == b"IDAT":
            idat.extend(chunk)
        elif ctype == b"IEND":
            break
    if width < 1 or height < 1 or not idat:
        raise ValueError("Malformed PNG data")
    channels = {0: 1, 2: 3, 3: 1, 4: 2, 6: 4}.get(color_type)
    if channels is None:
        raise ValueError(f"Unsupported PNG color type {color_type}")
    stride = width * channels
    raw = zlib.decompress(bytes(idat))
    if len(raw) < height * (stride + 1):
        raise ValueError("Truncated PNG image payload")
    recon = bytearray(height * stride)
    for y in range(height):
        flt = raw[y * (stride + 1)]
        row_in = raw[y * (stride + 1) + 1 : (y + 1) * (stride + 1)]
        out_off = y * stride
        prev_off = (y - 1) * stride
        for i in range(stride):
            x = row_in[i]
            a = recon[out_off + i - channels] if i >= channels else 0
            b = recon[prev_off + i] if y > 0 else 0
            c = recon[prev_off + i - channels] if (y > 0 and i >= channels) else 0
            if flt == 0:
                v = x
            elif flt == 1:
                v = (x + a) & 0xFF
            elif flt == 2:
                v = (x + b) & 0xFF
            elif flt == 3:
                v = (x + ((a + b) >> 1)) & 0xFF
            elif flt == 4:
                v = (x + _paeth(a, b, c)) & 0xFF
            else:
                raise ValueError(f"Unsupported PNG filter {flt}")
            recon[out_off + i] = v
    rgb = bytearray(width * height * 3)
    for i in range(width * height):
        if color_type == 2:
            rgb[i * 3 : i * 3 + 3] = recon[i * 3 : i * 3 + 3]
        elif color_type == 6:
            r, g, b, a = recon[i * 4 : i * 4 + 4]
            af = a / 255.0
            rgb[i * 3] = round(r * af + 246 * (1 - af))
            rgb[i * 3 + 1] = round(g * af + 244 * (1 - af))
            rgb[i * 3 + 2] = round(b * af + 236 * (1 - af))
        elif color_type == 0:
            v = recon[i]
            rgb[i * 3 : i * 3 + 3] = bytes((v, v, v))
        elif color_type == 4:
            v, a = recon[i * 2], recon[i * 2 + 1]
            af = a / 255.0
            rgb[i * 3] = round(v * af + 246 * (1 - af))
            rgb[i * 3 + 1] = round(v * af + 244 * (1 - af))
            rgb[i * 3 + 2] = round(v * af + 236 * (1 - af))
        elif color_type == 3:
            idx = recon[i]
            r, g, b = plte[idx * 3 : idx * 3 + 3]
            a = trns[idx] if idx < len(trns) else 255
            af = a / 255.0
            rgb[i * 3] = round(r * af + 246 * (1 - af))
            rgb[i * 3 + 1] = round(g * af + 244 * (1 - af))
            rgb[i * 3 + 2] = round(b * af + 236 * (1 - af))
    return bytes(rgb), width, height


def encode_rgb_png(rgb: bytes | bytearray, width: int, height: int) -> bytes:
    """Encode an 8-bit RGB raster into a valid PNG byte string using stdlib only."""
    if len(rgb) != width * height * 3:
        raise ValueError("RGB buffer size mismatch")

    def chunk(kind: bytes, payload: bytes) -> bytes:
        return struct.pack(">I", len(payload)) + kind + payload + struct.pack(">I", zlib.crc32(kind + payload) & 0xFFFFFFFF)

    rows = b"".join(b"\0" + bytes(rgb[y * width * 3 : (y + 1) * width * 3]) for y in range(height))
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", struct.pack(">2I5B", width, height, 8, 2, 0, 0, 0))
        + chunk(b"IDAT", zlib.compress(rows, level=6))
        + chunk(b"IEND", b"")
    )


def _decode_pnm(data: bytes) -> tuple[bytes, int, int]:
    idx = 0
    tokens: list[bytes] = []
    while len(tokens) < 4:
        while idx < len(data) and data[idx : idx + 1] in b" \t\r\n":
            idx += 1
        if data[idx : idx + 1] == b"#":
            while idx < len(data) and data[idx : idx + 1] != b"\n":
                idx += 1
            continue
        start = idx
        while idx < len(data) and data[idx : idx + 1] not in b" \t\r\n#":
            idx += 1
        tokens.append(data[start:idx])
    magic, w, h, maxval = tokens[0], int(tokens[1]), int(tokens[2]), int(tokens[3])
    idx += 1  # single whitespace byte before binary payload
    if magic == b"P6" and maxval == 255:
        return data[idx : idx + w * h * 3], w, h
    if magic == b"P5" and maxval == 255:
        gray = data[idx : idx + w * h]
        return bytes(c for v in gray for c in (v, v, v)), w, h
    raise ValueError(f"Unsupported PNM format {magic!r}")


def decode_image(path: Path) -> tuple[bytes, int, int]:
    raw = path.read_bytes()
    if raw[:8] == b"\x89PNG\r\n\x1a\n":
        return decode_png_bytes(raw)
    if raw[:2] in (b"P5", b"P6"):
        return _decode_pnm(raw)
    try:
        from PIL import Image
        import io
    except ImportError as exc:
        raise ValueError("Unsupported image format without optional Pillow (use PNG or PPM/PGM)") from exc
    with Image.open(io.BytesIO(raw)) as img:
        conv = img.convert("RGB")
        return conv.tobytes(), conv.width, conv.height


def decode_wav(path: Path) -> tuple[list[float], int]:
    with wave.open(str(path), "rb") as wf:
        ch = wf.getnchannels()
        sw = wf.getsampwidth()
        sr = wf.getframerate()
        nframes = wf.getnframes()
        raw = wf.readframes(nframes)
    if nframes < 1 or sr < 1:
        raise ValueError("Empty WAV file")
    samples: list[float] = []
    step = ch * sw
    for off in range(0, len(raw) - step + 1, step):
        acc = 0.0
        for c in range(ch):
            s = raw[off + c * sw : off + (c + 1) * sw]
            if sw == 1:
                acc += (s[0] - 128) / 128.0
            elif sw == 2:
                acc += struct.unpack("<h", s)[0] / 32768.0
            elif sw == 3:
                val = int.from_bytes(s, "little", signed=True)
                acc += val / 8388608.0
            elif sw == 4:
                acc += struct.unpack("<i", s)[0] / 2147483648.0
            else:
                raise ValueError(f"Unsupported WAV sample width {sw}")
        samples.append(acc / ch)
    return samples, sr


def decode_video_frames(path: Path) -> list[tuple[bytes, int, int]]:
    if path.is_dir():
        files = sorted(p for p in path.iterdir() if p.suffix.lower() in (".png", ".ppm", ".pgm"))
        if len(files) < 2:
            raise ValueError("Video frame directory must contain at least 2 images")
        return [decode_image(f) for f in files[:12]]
    if path.suffix.lower() == ".json":
        desc = json.loads(path.read_text(encoding="utf-8"))
        entries = desc.get("frames", [])
        if len(entries) < 2:
            raise ValueError("Video descriptor JSON must list at least 2 frames")
        return [decode_image(path.parent / rel) for rel in entries[:12]]
    raise ValueError("Provide a directory of frames or a JSON descriptor for --video-frames")


# ---------------------------------------------------------------------------
# Multimodal Feature Analyzers
# ---------------------------------------------------------------------------

def _sobel_field(luma: list[float], cols: int, rows: int) -> dict[str, Any]:
    mag = [0.0] * (cols * rows)
    theta = [0.0] * (cols * rows)
    edge_sum = vert_sum = horiz_sum = fx = fy = fw = 0.0
    for y in range(rows):
        ym, yp = max(0, y - 1), min(rows - 1, y + 1)
        for x in range(cols):
            xm, xp = max(0, x - 1), min(cols - 1, x + 1)
            gx = (
                -luma[ym * cols + xm] + luma[ym * cols + xp]
                - 2 * luma[y * cols + xm] + 2 * luma[y * cols + xp]
                - luma[yp * cols + xm] + luma[yp * cols + xp]
            )
            gy = (
                -luma[ym * cols + xm] - 2 * luma[ym * cols + x] - luma[ym * cols + xp]
                + luma[yp * cols + xm] + 2 * luma[yp * cols + x] + luma[yp * cols + xp]
            )
            m = min(1.0, math.hypot(gx, gy) * 0.5)
            idx = y * cols + x
            mag[idx] = m
            theta[idx] = math.atan2(gx, -gy)
            edge_sum += m
            vert_sum += abs(gx)
            horiz_sum += abs(gy)
            w = m + 0.08 * (1.0 - luma[idx])
            fx += (x / max(1, cols - 1)) * w
            fy += (y / max(1, rows - 1)) * w
            fw += w
    return {
        "mag": mag,
        "theta": theta,
        "edge_density": edge_sum / (cols * rows),
        "verticality": vert_sum / max(1e-6, vert_sum + horiz_sum),
        "focus": [fx / fw, fy / fw] if fw > 1e-6 else [0.5, 0.5],
    }


def analyze_image_rgb(rgb: bytes, width: int, height: int) -> dict[str, Any]:
    if width < 1 or height < 1 or len(rgb) != width * height * 3:
        raise ValueError("Invalid RGB raster dimensions")
    cols, rows = GRID_W, GRID_H
    n = cols * rows
    luma, r_arr, g_arr, b_arr = [0.0] * n, [0.0] * n, [0.0] * n, [0.0] * n
    mean_l = dark_c = warm_s = sat_s = 0.0
    for gy in range(rows):
        y0 = (gy * height) // rows
        y1 = max(y0 + 1, ((gy + 1) * height) // rows)
        for gx in range(cols):
            x0 = (gx * width) // cols
            x1 = max(x0 + 1, ((gx + 1) * width) // cols)
            sr = sg = sb = cnt = 0
            for y in range(y0, min(height, y1)):
                row_off = y * width * 3
                for x in range(x0, min(width, x1)):
                    p = row_off + x * 3
                    sr += rgb[p]
                    sg += rgb[p + 1]
                    sb += rgb[p + 2]
                    cnt += 1
            idx = gy * cols + gx
            rn, gn, bn = sr / (cnt * 255.0), sg / (cnt * 255.0), sb / (cnt * 255.0)
            lum = 0.299 * rn + 0.587 * gn + 0.114 * bn
            r_arr[idx], g_arr[idx], b_arr[idx], luma[idx] = rn, gn, bn, lum
            mean_l += lum
            dark_c += 1.0 if lum < 0.34 else 0.0
            warm_s += rn - bn
            sat_s += max(rn, gn, bn) - min(rn, gn, bn)
    edges = _sobel_field(luma, cols, rows)
    return {
        "kind": "image",
        "cols": cols,
        "rows": rows,
        "luma": luma,
        "r": r_arr,
        "g": g_arr,
        "b": b_arr,
        "mag": edges["mag"],
        "theta": edges["theta"],
        "motion": None,
        "motion_trails": [],
        "focus": edges["focus"],
        "stats": {
            "mean_luma": round(mean_l / n, 4),
            "dark_ratio": round(dark_c / n, 4),
            "warmth": round(warm_s / n, 4),
            "saturation": round(sat_s / n, 4),
            "edge_density": round(edges["edge_density"], 4),
            "verticality": round(edges["verticality"], 4),
            "motion_energy": 0.0,
            "ma_ratio": 0.0,
        },
        "meta": {"width": width, "height": height},
    }


def analyze_video_sequence(frames: list[tuple[bytes, int, int]]) -> dict[str, Any]:
    if len(frames) < 2:
        raise ValueError("Video sequence requires at least 2 frames")
    parsed = [analyze_image_rgb(rgb, w, h) for rgb, w, h in frames]
    cols, rows = GRID_W, GRID_H
    n = cols * rows
    luma, r_arr, g_arr, b_arr = [0.0] * n, [0.0] * n, [0.0] * n, [0.0] * n
    motion, vx, vy = [0.0] * n, [0.0] * n, [0.0] * n
    fc = len(parsed)
    for i, f in enumerate(parsed):
        for k in range(n):
            luma[k] += f["luma"][k] / fc
            r_arr[k] += f["r"][k] / fc
            g_arr[k] += f["g"][k] / fc
            b_arr[k] += f["b"][k] / fc
        if i > 0:
            prev = parsed[i - 1]
            for y in range(rows):
                for x in range(cols):
                    k = y * cols + x
                    d = abs(f["luma"][k] - prev["luma"][k])
                    motion[k] += d / (fc - 1)
                    if 0 < x < cols - 1 and 0 < y < rows - 1:
                        dt = f["luma"][k] - prev["luma"][k]
                        dx = (prev["luma"][k + 1] - prev["luma"][k - 1]) * 0.5
                        dy = (prev["luma"][k + cols] - prev["luma"][k - cols]) * 0.5
                        den = dx * dx + dy * dy + 0.015
                        vx[k] += _clamp((-dt * dx) / den, -1.0, 1.0) / (fc - 1)
                        vy[k] += _clamp((-dt * dy) / den, -1.0, 1.0) / (fc - 1)
    edges = _sobel_field(luma, cols, rows)
    max_m = max(motion) or 1.0
    motion_norm = [_clamp(m / max_m) for m in motion]
    cands = []
    for y in range(1, rows - 1, 2):
        for x in range(1, cols - 1, 2):
            k = y * cols + x
            m = motion_norm[k]
            if m < 0.16:
                continue
            ang = math.atan2(vy[k], vx[k]) if math.hypot(vx[k], vy[k]) > 0.03 else edges["theta"][k]
            cands.append({
                "x": x / (cols - 1),
                "y": y / (rows - 1),
                "dx": math.cos(ang) * (0.04 + 0.11 * m),
                "dy": math.sin(ang) * (0.04 + 0.11 * m),
                "energy": m,
            })
    cands.sort(key=lambda item: -item["energy"])
    return {
        "kind": "video",
        "cols": cols,
        "rows": rows,
        "luma": luma,
        "r": r_arr,
        "g": g_arr,
        "b": b_arr,
        "mag": edges["mag"],
        "theta": edges["theta"],
        "motion": motion_norm,
        "motion_trails": cands[:24],
        "frame_count": fc,
        "focus": edges["focus"],
        "stats": {
            "mean_luma": round(sum(luma) / n, 4),
            "dark_ratio": round(sum(1 for v in luma if v < 0.34) / n, 4),
            "warmth": round(sum(r_arr[i] - b_arr[i] for i in range(n)) / n, 4),
            "saturation": round(sum(max(r_arr[i], g_arr[i], b_arr[i]) - min(r_arr[i], g_arr[i], b_arr[i]) for i in range(n)) / n, 4),
            "edge_density": round(edges["edge_density"], 4),
            "verticality": round(edges["verticality"], 4),
            "motion_energy": round(_clamp((sum(motion) / n) * 5.0), 4),
            "ma_ratio": 0.0,
        },
        "meta": {"frame_count": fc},
    }


def _goertzel_band(samples: list[float], start: int, length: int, sr: int, freqs: tuple[float, ...]) -> float:
    total = 0.0
    step = 2 if length > 512 else 1
    for f in freqs:
        if f >= sr * 0.48:
            continue
        w = 2.0 * math.pi * f / sr
        coeff = 2.0 * math.cos(w)
        s1 = s2 = 0.0
        cnt = 0
        for i in range(0, length, step):
            s0 = samples[start + i] + coeff * s1 - s2
            s2, s1 = s1, s0
            cnt += 1
        pwr = max(0.0, s1 * s1 + s2 * s2 - coeff * s1 * s2) / max(1, cnt * cnt)
        total += math.sqrt(pwr)
    return total / len(freqs)


def analyze_audio_samples(samples: list[float], sample_rate: int) -> dict[str, Any]:
    if len(samples) < 32 or sample_rate <= 0:
        raise ValueError("Invalid PCM audio samples")
    W = AUDIO_WINDOWS
    win_len = max(1, len(samples) // W)
    low, mid, high, rms, onset = [0.0] * W, [0.0] * W, [0.0] * W, [0.0] * W, [0.0] * W
    silent = 0
    c_num = c_den = 0.0
    for i in range(W):
        st = i * win_len
        ln = len(samples) - st if i == W - 1 else win_len
        seg = samples[st : st + ln]
        r_val = math.sqrt(sum(v * v for v in seg) / ln)
        rms[i] = r_val
        if r_val < 0.015:
            silent += 1
        lo = _goertzel_band(samples, st, ln, sample_rate, (80.0, 130.0, 200.0))
        mi = _goertzel_band(samples, st, ln, sample_rate, (360.0, 620.0, 1050.0))
        hi = _goertzel_band(samples, st, ln, sample_rate, (1900.0, 2900.0, 4200.0))
        low[i], mid[i], high[i] = lo, mi, hi
        c_num += lo * 140.0 + mi * 680.0 + hi * 3000.0
        c_den += lo + mi + hi + 1e-9
    max_b = max(max(low), max(mid), max(high), 1e-6)
    max_r = max(max(rms), 1e-6)
    for i in range(W):
        low[i] = _clamp(low[i] / max_b)
        mid[i] = _clamp(mid[i] / max_b)
        high[i] = _clamp(high[i] / max_b)
        rms[i] = _clamp(rms[i] / max_r)
        onset[i] = rms[i] * 0.5 if i == 0 else max(0.0, rms[i] - rms[i - 1])
    max_o = max(max(onset), 1e-6)
    onset = [_clamp(o / max_o) for o in onset]
    ma_ratio = silent / W
    centroid = _clamp((c_num / c_den - 140.0) / 2860.0)

    cols, rows = GRID_W, GRID_H
    n = cols * rows
    luma, r_arr, g_arr, b_arr = [0.0] * n, [0.0] * n, [0.0] * n, [0.0] * n
    for y in range(rows):
        yn = y / (rows - 1)
        for x in range(cols):
            wi = min(W - 1, int((x / (cols - 1)) * W))
            lo_e = low[wi] * math.exp(-(((yn - 0.78) / 0.24) ** 2))
            mi_e = mid[wi] * math.exp(-(((yn - 0.48) / 0.26) ** 2))
            hi_e = high[wi] * math.exp(-(((yn - 0.20) / 0.20) ** 2))
            load = _clamp(lo_e * 0.95 + mi_e * 0.85 + hi_e * 0.72 + onset[wi] * 0.25)
            idx = y * cols + x
            luma[idx] = _clamp(0.95 - load * 0.85)
            r_arr[idx] = _clamp(0.88 - lo_e * 0.65 - mi_e * 0.35 + hi_e * 0.08)
            g_arr[idx] = _clamp(0.85 - lo_e * 0.58 - hi_e * 0.22)
            b_arr[idx] = _clamp(0.80 - mi_e * 0.42 + lo_e * 0.08 - hi_e * 0.55)
    edges = _sobel_field(luma, cols, rows)
    dur = len(samples) / sample_rate
    return {
        "kind": "audio",
        "duration": round(dur, 4),
        "windows": W,
        "bands": {"low": low, "mid": mid, "high": high, "rms": rms, "onset": onset},
        "ma_ratio": round(ma_ratio, 4),
        "centroid": round(centroid, 4),
        "cols": cols,
        "rows": rows,
        "luma": luma,
        "r": r_arr,
        "g": g_arr,
        "b": b_arr,
        "mag": edges["mag"],
        "theta": edges["theta"],
        "motion": None,
        "motion_trails": [],
        "focus": edges["focus"],
        "stats": {
            "mean_luma": round(_clamp(1.0 - (sum(rms) / W) * 0.55), 4),
            "dark_ratio": round(_clamp((sum(rms) / W) * 0.65), 4),
            "warmth": round(_clamp(0.3 - centroid * 0.6, -1.0, 1.0), 4),
            "saturation": round(_clamp(0.25 + centroid * 0.5), 4),
            "edge_density": round(edges["edge_density"], 4),
            "verticality": round(edges["verticality"], 4),
            "motion_energy": round(sum(rms) / W, 4),
            "ma_ratio": round(ma_ratio, 4),
        },
        "meta": {"duration": round(dur, 4), "sample_rate": sample_rate},
    }


def match_master_from_media(media: dict[str, Any], canon: list[dict[str, Any]]) -> dict[str, Any]:
    s = media["stats"]
    if media["kind"] == "audio":
        if s["ma_ratio"] > 0.35:
            tid = "ma-yuan-angler-1195"
        elif media["centroid"] > 0.58:
            tid = "monet-water-lilies-1906"
        elif media["centroid"] < 0.28:
            tid = "kathe-kollwitz-self-portrait-1915"
        else:
            tid = "van-gogh-almond-blossom-1890"
    elif media["kind"] == "video":
        if s["motion_energy"] > 0.48:
            tid = "turner-rain-steam-speed-1844"
        elif s["dark_ratio"] > 0.45:
            tid = "rembrandt-jewish-bride-1667"
        else:
            tid = "hokusai-great-wave-1831"
    else:
        if s["dark_ratio"] > 0.55:
            tid = "rembrandt-jewish-bride-1667"
        elif s["saturation"] > 0.36 and s["warmth"] < 0.05:
            tid = "hokusai-great-wave-1831"
        elif s["saturation"] > 0.32 and s["warmth"] >= 0.05:
            tid = "van-gogh-almond-blossom-1890"
        elif s["verticality"] > 0.62 and s["mean_luma"] < 0.58:
            tid = "fan-kuan-travelers-1000"
        elif s["edge_density"] > 0.32 and s["saturation"] < 0.14:
            tid = "kathe-kollwitz-self-portrait-1915"
        elif s["mean_luma"] > 0.72:
            tid = "ni-zan-rongxi-studio-1372"
        else:
            tid = "vermeer-milkmaid-1658"
    return next((w for w in canon if w["id"] == tid), canon[0])


# ---------------------------------------------------------------------------
# Pure-Stdlib Kubelka-Munk Painterly Transfer Renderer
# ---------------------------------------------------------------------------

def _map_pigment(lum: float, cr: float, cg: float, cb: float, st: dict[str, Any]) -> tuple[int, int, int]:
    p = st["palette"]
    t = _clamp(1.0 - lum)
    if p["is_monochrome"]:
        hx = tp.kubelka_munk_mix(p["ground"], p["mid"], t / 0.42) if t < 0.42 else tp.kubelka_munk_mix(p["mid"], p["ink"], (t - 0.42) / 0.58)
    else:
        if t < 0.35:
            base = tp.kubelka_munk_mix(p["ground"], p["mid"], t / 0.35)
        elif t < 0.72:
            base = tp.kubelka_munk_mix(p["mid"], p["accent"], (t - 0.35) / 0.37)
        else:
            base = tp.kubelka_munk_mix(p["accent"], p["ink"], (t - 0.72) / 0.28)
        sat = max(cr, cg, cb) - min(cr, cg, cb)
        if sat > 0.14 and len(p["swatches"]) >= 3:
            best = min(
                p["swatches"],
                key=lambda h: sum((c / 255.0 - v) ** 2 for c, v in zip(_hex_rgb(h), (cr, cg, cb))),
            )
            hx = tp.kubelka_munk_mix(base, best, _clamp(sat * 0.85, 0.12, 0.62))
        else:
            hx = base
    return _hex_rgb(hx)


def _blend_px(buf: bytearray, w: int, h: int, x: int, y: int, col: tuple[int, int, int], alpha: float, multiply: bool = False) -> None:
    if not (0 <= x < w and 0 <= y < h) or alpha <= 0.0:
        return
    a = 1.0 if alpha > 1.0 else alpha
    i = (y * w + x) * 3
    br, bg, bb = buf[i], buf[i + 1], buf[i + 2]
    cr, cg, cb = col
    if multiply:
        cr = (br * cr) // 255
        cg = (bg * cg) // 255
        cb = (bb * cb) // 255
    buf[i] = int(br + (cr - br) * a + 0.5)
    buf[i + 1] = int(bg + (cg - bg) * a + 0.5)
    buf[i + 2] = int(bb + (cb - bb) * a + 0.5)


def _draw_dab(
    buf: bytearray, w: int, h: int, cx: float, cy: float, rx: float, ry: float,
    angle: float, col: tuple[int, int, int], alpha: float, *, dry: float = 0.0, seed: int = 1, multiply: bool = False,
) -> None:
    ca, sa = math.cos(angle), math.sin(angle)
    bound = int(max(rx, ry)) + 2
    x0, x1 = max(0, int(cx) - bound), min(w, int(cx) + bound + 1)
    y0, y1 = max(0, int(cy) - bound), min(h, int(cy) + bound + 1)
    irx = 1.0 / max(0.6, rx)
    iry = 1.0 / max(0.6, ry)
    for y in range(y0, y1):
        dy = y - cy
        for x in range(x0, x1):
            dx = x - cx
            u = (dx * ca + dy * sa) * irx
            v = (-dx * sa + dy * ca) * iry
            d2 = u * u + v * v
            if d2 > 1.0:
                continue
            # Tapered entry/exit cone feel along stroke axis u.
            cone = max(0.0, 1.0 - abs(u) ** 1.8)
            fall = (1.0 - d2) ** 0.72 * (0.45 + 0.55 * cone)
            if dry > 0.0 and tp._hash01(x, y, seed) < dry * 0.42 * (1.0 - 0.5 * fall):
                continue
            _blend_px(buf, w, h, x, y, col, alpha * fall, multiply=multiply)


def _draw_seg(
    buf: bytearray, w: int, h: int, x0: float, y0: float, x1: float, y1: float,
    col: tuple[int, int, int], alpha: float, thickness: float = 1.0,
) -> None:
    steps = max(2, int(math.hypot(x1 - x0, y1 - y0) * 1.3))
    r = max(0.6, thickness * 0.5)
    for i in range(steps + 1):
        s = i / steps
        # Subtle entry/exit cone taper.
        taper = min(1.0, min(s * 6.0 + 0.25, (1.0 - s) * 6.0 + 0.15))
        x = x0 + (x1 - x0) * s
        y = y0 + (y1 - y0) * s
        _draw_dab(buf, w, h, x, y, r * taper + 0.4, r * taper + 0.4, 0.0, col, alpha * taper)


def transfer_to_artist(
    media: dict[str, Any],
    work: dict[str, Any],
    *,
    width: int = 240,
    height: int = 260,
    edition: int = 0,
) -> dict[str, Any]:
    """Render an image, video sequence, or audio signal through a canon master's grammar & medium."""
    st = style_profile(work)
    preset = tp.MEDIUM_PRESETS[st["preset"]]
    g = st["stroke_style"]
    gr = st["grammar"]
    pal = st["palette"]
    ground_rgb = _hex_rgb(pal["ground"])
    ink_rgb = _hex_rgb(pal["ink"])
    accent_rgb = _hex_rgb(pal["accent"])
    mid_rgb = _hex_rgb(pal["mid"])
    light_rgb = _hex_rgb(pal["light"])

    seed = st["seed"] + edition * 997
    buf = bytearray(width * height * 3)
    for i in range(0, len(buf), 3):
        buf[i], buf[i + 1], buf[i + 2] = ground_rgb

    cols, rows = media["cols"], media["rows"]
    cw, ch = width / cols, height / rows
    luma, r_arr, g_arr, b_arr = media["luma"], media["r"], media["g"], media["b"]
    mag, theta = media["mag"], media["theta"]
    dry_amt = float(preset["feibai_threshold"])
    smudge_amt = float(preset["charcoal_bloom"])
    rough_amt = float(preset["edge_roughness"])
    glaze_on = float(preset["layer_glaze"]) >= 0.52

    # Pass 1 — Broad underwash aligned to grammar and bare-ground Ma reserve.
    step_w = 4 if gr in ("splash_calligraphic", "rinpa_tarashikomi") else 3
    for gy in range(0, rows, step_w):
        for gx in range(0, cols, step_w):
            idx = gy * cols + gx
            lum = luma[idx]
            if lum > 0.92 - g["ma_reserve"] * 0.25 and mag[idx] < 0.14:
                continue
            col = _map_pigment(lum, r_arr[idx], g_arr[idx], b_arr[idx], st)
            cx = (gx + step_w * 0.5) * cw
            cy = (gy + step_w * 0.5) * ch
            _draw_dab(
                buf, width, height, cx, cy, cw * step_w * 0.85, ch * step_w * 0.72,
                theta[idx] * 0.35, col, (0.20 + (1.0 - lum) * 0.32) * (1.0 - g["ma_reserve"] * 0.35),
                dry=dry_amt * 0.35, seed=seed + idx, multiply=glaze_on,
            )

    # Pass 2 — Grammar-specific brushwork & material structures.
    if gr == "rinpa_tarashikomi":
        grid_col = _hex_rgb(tp.kubelka_munk_mix(pal["ground"], pal["ink"], 0.25))
        for x in range(width // 4, width, max(16, width // 4)):
            _draw_seg(buf, width, height, x, 0, x, height - 1, grid_col, 0.35, 1.0)
        for y in range(height // 4, height, max(16, height // 4)):
            _draw_seg(buf, width, height, 0, y, width - 1, y, grid_col, 0.35, 1.0)
    elif gr == "ukiyoe_bokashi":
        for b_idx in range(6):
            by = height * (0.04 + b_idx * 0.045)
            _draw_dab(buf, width, height, width * 0.5, by, width * 0.55, height * 0.04, 0.0, accent_rgb, max(0.05, 0.28 - b_idx * 0.04))
    elif gr == "fresco_geometry":
        seam = _hex_rgb(tp.kubelka_munk_mix(pal["ground"], pal["ink"], 0.22))
        _draw_seg(buf, width, height, width * 0.37, 0, width * 0.365, height - 1, seam, 0.32, 1.1)
        _draw_seg(buf, width, height, 0, height * 0.61, width - 1, height * 0.62, seam, 0.26, 1.0)

    if gr == "raking_bas_relief":
        lx = math.cos(math.radians(22.0)) * math.cos(math.radians(26.0))
        ly = math.cos(math.radians(22.0)) * math.sin(math.radians(26.0))
        lz = math.sin(math.radians(22.0))
        hi_s, lo_s = (244, 238, 224), (91, 81, 70)
        for gy in range(1, rows - 1):
            for gx in range(1, cols - 1):
                idx = gy * cols + gx
                hx = (luma[idx + 1] - luma[idx - 1]) * 4.5
                hy = (luma[idx + cols] - luma[idx - cols]) * 4.5
                norm = 1.0 / math.sqrt(hx * hx + hy * hy + 1.0)
                dot = _clamp((-hx * norm * lx - hy * norm * ly + norm * lz))
                shade = _clamp(dot * 1.15 - 0.15)
                col = tuple(
                    int(lo_s[k] + (hi_s[k] - lo_s[k]) * shade) for k in range(3)
                )
                _draw_dab(buf, width, height, (gx + 0.5) * cw, (gy + 0.5) * ch, cw * 0.92, ch * 0.78, theta[idx], col, 0.72)
    else:
        stride = 2 if gr in ("monumental_raindrop", "charcoal_lithograph", "swirling_impasto", "broken_taches", "chiaroscuro_impasto") else 3
        for gy in range(1, rows - 1, stride):
            for gx in range(1, cols - 1, stride):
                idx = gy * cols + gx
                lum, m, th = luma[idx], mag[idx], theta[idx]
                tone = 1.0 - lum
                if gr == "monumental_raindrop" and int(rows * 0.62) < gy < int(rows * 0.73):
                    if tp._hash01(gx, gy, seed) < 0.72:
                        continue
                if tone < g["ma_reserve"] * 0.45 and m < 0.16:
                    continue
                if tp._hash01(gx + 3, gy + 5, seed) > _clamp(g["density"] * (0.45 + tone * 0.7 + m * 0.6), 0.15, 1.0):
                    continue
                cx = (gx + 0.5 + (tp._hash01(gx, gy, seed + 1) - 0.5) * 0.6) * cw
                cy = (gy + 0.5 + (tp._hash01(gx, gy, seed + 2) - 0.5) * 0.6) * ch
                col = _map_pigment(lum, r_arr[idx], g_arr[idx], b_arr[idx], st)
                rx = cw * g["stroke_len"] * (0.9 + tone * 0.55)
                ry = ch * g["stroke_w"] * (0.42 + tone * 0.32)
                if gr == "monumental_raindrop":
                    _draw_seg(buf, width, height, cx, cy - rx * 0.6, cx + 0.6, cy + rx * 0.6, col, 0.42 + tone * 0.52, max(1.0, cw * 0.25))
                elif gr == "charcoal_lithograph":
                    _draw_dab(buf, width, height, cx, cy, rx, ry * 0.78, -0.58, ink_rgb, 0.30 + tone * 0.62, dry=dry_amt, seed=seed + idx)
                    if tone > 0.32:
                        _draw_seg(buf, width, height, cx - rx * 0.6, cy - rx * 0.45, cx + rx * 0.6, cy + rx * 0.45, ink_rgb, 0.34 + tone * 0.5, 1.1)
                elif gr == "swirling_impasto":
                    ang = th + g["swirl"] * 0.45 * math.sin(cx * 0.05 + cy * 0.04)
                    _draw_dab(buf, width, height, cx, cy, rx * 1.45, ry * 0.85, ang, col, 0.62 + tone * 0.34, seed=seed + idx)
                    if lum > 0.56:
                        hi = _hex_rgb(tp.kubelka_munk_mix(pal["accent"], pal["light"], 0.6))
                        _draw_dab(buf, width, height, cx + 1.0, cy - 1.0, rx * 0.95, ry * 0.4, ang + 0.08, hi, 0.58)
                elif gr == "chiaroscuro_impasto":
                    if lum < 0.44:
                        sh = tuple((ink_rgb[k] + col[k]) // 2 for k in range(3))
                        _draw_dab(buf, width, height, cx, cy, rx * 1.25, ry * 1.08, th * 0.5, sh, 0.52 + tone * 0.38, multiply=True)
                    else:
                        hi = _hex_rgb(tp.kubelka_munk_mix(pal["mid"], pal["light"], _clamp((lum - 0.44) * 1.5)))
                        _draw_dab(buf, width, height, cx, cy, rx * 0.95, ry * 0.85, th, hi, 0.68)
                elif gr == "ukiyoe_bokashi":
                    q_lum = round(lum * 4) / 4.0
                    q_col = _map_pigment(q_lum, r_arr[idx], g_arr[idx], b_arr[idx], st)
                    _draw_dab(buf, width, height, cx, cy, rx * 1.2, ry * 0.95, 0.0, q_col, 0.78)
                elif gr == "broken_taches":
                    alt = accent_rgb if (gx + gy) % 3 == 0 else col
                    _draw_dab(buf, width, height, cx, cy, rx * 0.9, ry * 0.75, th + 0.25, alt, 0.52 + tone * 0.36, multiply=glaze_on)
                else:
                    _draw_dab(buf, width, height, cx, cy, rx * 1.25, ry * 0.88, th * 0.5, col, 0.32 + tone * 0.52, dry=dry_amt * 0.7, seed=seed + idx, multiply=glaze_on)

    # Pass 3 — Keylines for woodblock/lithograph/relief grammars.
    if g["contour"] > 0.55:
        th_cut = 0.16 if gr == "ukiyoe_bokashi" else 0.22
        for gy in range(1, rows - 1):
            for gx in range(1, cols - 1):
                idx = gy * cols + gx
                if mag[idx] < th_cut:
                    continue
                cx, cy = (gx + 0.5) * cw, (gy + 0.5) * ch
                ln = cw * 1.1
                ang = theta[idx]
                _draw_seg(
                    buf, width, height,
                    cx - math.cos(ang) * ln * 0.5, cy - math.sin(ang) * ln * 0.5,
                    cx + math.cos(ang) * ln * 0.5, cy + math.sin(ang) * ln * 0.5,
                    ink_rgb, _clamp(mag[idx] * 1.35, 0.28, 0.88), 1.3 if gr == "ukiyoe_bokashi" else 1.0,
                )

    # Pass 4 — Video kinetic trails & audio synesthetic bands.
    if media["kind"] == "video":
        for tr in media.get("motion_trails", []):
            sx, sy = tr["x"] * width, tr["y"] * height
            ex, ey = sx + tr["dx"] * width * 1.4, sy + tr["dy"] * height * 1.4
            _draw_seg(buf, width, height, sx, sy, ex, ey, accent_rgb, 0.42 + tr["energy"] * 0.45, 1.4 + tr["energy"] * 1.8)
    elif media["kind"] == "audio":
        bands = media["bands"]
        win_n = media["windows"]
        for i in range(win_n):
            if bands["rms"][i] < 0.08:
                continue
            x = width * (0.08 + 0.84 * i / max(1, win_n - 1))
            if bands["low"][i] > 0.14:
                _draw_dab(buf, width, height, x, height * 0.78, cw * 2.2, ch * 2.4, 0.0, ink_rgb, 0.28 + bands["low"][i] * 0.36)
            if bands["mid"][i] > 0.12:
                y = height * (0.48 + 0.08 * math.sin(i * 0.42 + edition))
                _draw_dab(buf, width, height, x, y, cw * 2.6, ch * 1.1, 0.25, mid_rgb, 0.36 + bands["mid"][i] * 0.42, dry=dry_amt * 0.5, seed=seed + i)
            if bands["high"][i] > 0.15:
                _draw_seg(buf, width, height, x - 3, height * 0.2, x + 5, height * 0.14, accent_rgb, 0.48 + bands["high"][i] * 0.42, 1.1)

    # Pass 5 — Subtle paper tooth, charcoal dust, and matte surface grain.
    tooth_amp = (4.0 + 10.0 * rough_amt + 8.0 * smudge_amt)
    for y in range(height):
        for x in range(width):
            i = (y * width + x) * 3
            n_val = tp._hash01(x, y, seed + 91) - 0.5
            delta = int(n_val * tooth_amp)
            buf[i] = max(0, min(255, buf[i] + delta))
            buf[i + 1] = max(0, min(255, buf[i + 1] + delta))
            buf[i + 2] = max(0, min(255, buf[i + 2] + delta))

    png = encode_rgb_png(buf, width, height)
    sha = hashlib.sha256(png).hexdigest()
    return {
        "style": st,
        "width": width,
        "height": height,
        "edition": edition,
        "rgb": bytes(buf),
        "png": png,
        "sha256": sha,
        "media_kind": media["kind"],
        "media_stats": media["stats"],
    }


def format_transfer_svg(result: dict[str, Any], work: dict[str, Any]) -> str:
    w, h = result["width"], result["height"]
    st = result["style"]
    uri = "data:image/png;base64," + base64.b64encode(result["png"]).decode("ascii")
    title = escape(f"{work['artist']} — {work['title']} ({work['year']}) · {result['media_kind']} transfer")
    return "\n".join([
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="{w}" height="{h}" role="img">',
        f"<title>{title}</title>",
        f'<g id="transferred-art"><image width="{w}" height="{h}" href="{uri}"/></g>',
        '<g id="your-marks"/>',
        "</svg>",
    ])


def format_transfer_markdown(result: dict[str, Any], work: dict[str, Any], lang: str = "both") -> str:
    st = result["style"]
    p = tp.MEDIUM_PRESETS[st["preset"]]
    lines = [
        f"### Multimodal Art Transfer — {work['artist']} ({work['artist_years']}), {work['title']} ({work['year']})",
        f"- **Input Modality**: `{result['media_kind']}` · **Brushwork Grammar**: `{st['grammar']}` ({st['stroke_style']['label_zh']} / {st['stroke_style']['label_en']})",
        f"- **Physical Medium**: `{st['preset']}` — drying_rate=`{p['drying_rate']}`, seepage_rate=`{p['seepage_rate']}`, charcoal_bloom=`{p['charcoal_bloom']}`, edge_roughness=`{p['edge_roughness']}`",
        f"- **Palette Swatches**: {', '.join(f'`{h}`' for h in st['palette']['swatches'])}",
    ]
    if lang in ("zh", "both"):
        lines.append(f"- **物理原則 (zh-TW)**: {p['anti_photo_rule_zh']}")
    if lang in ("en", "both"):
        lines.append(f"- **Tactile Rule (en)**: {p['anti_photo_rule_en']}")
    lines.append(f"- **Credit Line**: {work['artist']} ({work['artist_years']}), {work['title']} ({work['year']}). {work['collection']}. {work['rights']['status']}.")
    return "\n".join(lines)


def _synthetic_media() -> tuple[dict[str, Any], dict[str, Any], dict[str, Any]]:
    w, h = 64, 68
    frames = []
    for f in range(4):
        rgb = bytearray(w * h * 3)
        sx = 18 + f * 9
        for y in range(h):
            for x in range(w):
                i = (y * w + x) * 3
                if (x - sx) ** 2 + (y - 18) ** 2 < 49:
                    r, g, b = 212, 92, 58
                elif y < 26:
                    r, g, b = 228, 220, 204
                elif y < 44 + int(8 * math.sin(x * 0.14)):
                    r, g, b = 52, 66, 88
                else:
                    r, g, b = 34, 78, 122
                rgb[i], rgb[i + 1], rgb[i + 2] = r, g, b
        frames.append((bytes(rgb), w, h))
    img_media = analyze_image_rgb(*frames[0])
    vid_media = analyze_video_sequence(frames)
    sr = 8000
    samples = []
    for i in range(sr):
        t = i / sr
        if t < 0.35:
            samples.append(0.75 * math.sin(2 * math.pi * 120 * t))
        elif t < 0.55:
            samples.append(0.0)  # deliberate silence (Ma)
        else:
            samples.append(0.65 * math.sin(2 * math.pi * 2400 * t))
    aud_media = analyze_audio_samples(samples, sr)
    return img_media, vid_media, aud_media


def run_self_test() -> int:
    canon = tp.load_canon()
    img_m, vid_m, aud_m = _synthetic_media()
    by_id = {w["id"]: w for w in canon}
    chosen = [
        by_id["xu-wei-miscellaneous-flowers-1575"],
        by_id["van-gogh-almond-blossom-1890"],
        by_id["hokusai-great-wave-1831"],
        by_id["kathe-kollwitz-self-portrait-1915"],
        by_id["huang-tu-shui-water-buffalo-1930"],
    ]
    img_hashes = set()
    for w in chosen:
        res = transfer_to_artist(img_m, w, width=96, height=104)
        assert res["png"][:8] == b"\x89PNG\r\n\x1a\n"
        img_hashes.add(res["sha256"])
        svg = format_transfer_svg(res, w)
        assert '<g id="your-marks"/>' in svg
        md = format_transfer_markdown(res, w)
        for banned in ("8k", "masterpiece", "photorealistic", "hyperrealistic", "in the style of"):
            assert banned not in md.lower(), f"Banned slop token {banned!r} found"
    assert len(img_hashes) == len(chosen), "Masters must produce distinct transferred PNGs"
    r_i = transfer_to_artist(img_m, chosen[0], width=96, height=104)
    r_v = transfer_to_artist(vid_m, chosen[0], width=96, height=104)
    r_a = transfer_to_artist(aud_m, chosen[0], width=96, height=104)
    assert len({r_i["sha256"], r_v["sha256"], r_a["sha256"]}) == 3, "Image/video/audio must differ"
    assert aud_m["ma_ratio"] > 0.1 and vid_m["stats"]["motion_energy"] > 0.0
    print(f"OK: media_transfer.py self-test passed (5 distinct masters, 3 modalities, Ma={aud_m['ma_ratio']:.2f}, motion={vid_m['stats']['motion_energy']:.2f}).")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    src = parser.add_mutually_exclusive_group()
    src.add_argument("--image", type=Path, help="Local PNG/PPM/PGM (or JPEG/WebP with Pillow).")
    src.add_argument("--audio", type=Path, help="Local PCM WAV file.")
    src.add_argument("--video-frames", type=Path, help="Directory of ordered frames or JSON descriptor.")
    parser.add_argument("--artist", default="auto", help="Canon artwork ID or 'auto'.")
    parser.add_argument("--format", choices=("png", "svg", "json", "markdown"), default="json")
    parser.add_argument("--output", type=Path, help="Output file path (required for png).")
    parser.add_argument("--width", type=int, default=320)
    parser.add_argument("--height", type=int, default=346)
    parser.add_argument("--edition", type=int, default=0)
    parser.add_argument("--lang", choices=("zh", "en", "both"), default="both")
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args()
    if args.self_test:
        return run_self_test()
    if not (args.image or args.audio or args.video_frames):
        parser.error("Provide --image, --audio, --video-frames, or --self-test")
    if args.image:
        media = analyze_image_rgb(*decode_image(args.image))
    elif args.audio:
        media = analyze_audio_samples(*decode_wav(args.audio))
    else:
        media = analyze_video_sequence(decode_video_frames(args.video_frames))
    canon = tp.load_canon()
    work = match_master_from_media(media, canon) if args.artist == "auto" else next((w for w in canon if w["id"] == args.artist), None)
    if work is None:
        print(f"ERROR: Unknown artist ID {args.artist!r}", file=sys.stderr)
        return 1
    result = transfer_to_artist(media, work, width=args.width, height=args.height, edition=args.edition)
    if args.format == "png":
        if not args.output:
            parser.error("--output is required for --format png")
        args.output.write_bytes(result["png"])
        print(f"Wrote {args.output} ({len(result['png'])} bytes, sha256={result['sha256'][:16]}...)")
    elif args.format == "svg":
        out = format_transfer_svg(result, work)
        args.output.write_text(out, encoding="utf-8") if args.output else print(out)
    elif args.format == "markdown":
        out = format_transfer_markdown(result, work, args.lang)
        args.output.write_text(out, encoding="utf-8") if args.output else print(out)
    else:
        payload = {
            "id": work["id"],
            "artist": work["artist"],
            "title": work["title"],
            "media_kind": result["media_kind"],
            "grammar": result["style"]["grammar"],
            "preset": result["style"]["preset"],
            "sha256": result["sha256"],
            "stats": result["media_stats"],
            "palette": result["style"]["palette"],
        }
        out = json.dumps(payload, indent=2, ensure_ascii=False)
        args.output.write_text(out, encoding="utf-8") if args.output else print(out)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
