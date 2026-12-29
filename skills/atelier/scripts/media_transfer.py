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
import random
import re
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

ANALYSIS_LONG_EDGE = 96
ANALYSIS_MAX_EDGE = 128
ANALYSIS_MIN_EDGE = 24
AUDIO_GRID_W = 64
AUDIO_GRID_H = 68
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

def _analysis_grid_size(width: int, height: int, max_edge: int = ANALYSIS_LONG_EDGE) -> tuple[int, int]:
    """Compute aspect-ratio-preserving analysis grid dimensions (long edge capped at max_edge <= 128)."""
    cap = max(ANALYSIS_MIN_EDGE, min(ANALYSIS_MAX_EDGE, int(max_edge)))
    if width >= height:
        cols = cap
        rows = max(16, min(cap, round(cap * height / max(1, width))))
    else:
        rows = cap
        cols = max(16, min(cap, round(cap * width / max(1, height))))
    return cols, rows


def _gaussian_kernel_1d(sigma: float = 2.0) -> list[float]:
    rad = max(1, int(math.ceil(2.5 * sigma)))
    inv2 = 1.0 / (2.0 * sigma * sigma)
    vals = [math.exp(-(d * d) * inv2) for d in range(-rad, rad + 1)]
    tot = sum(vals)
    return [v / tot for v in vals]


def _separable_gaussian_blur(arr: list[float], cols: int, rows: int, sigma: float = 2.0) -> list[float]:
    kernel = _gaussian_kernel_1d(sigma)
    rad = len(kernel) // 2
    tmp = [0.0] * (cols * rows)
    out = [0.0] * (cols * rows)
    for y in range(rows):
        row_off = y * cols
        for x in range(cols):
            acc = 0.0
            for k_i, w in enumerate(kernel):
                sx = x + k_i - rad
                if sx < 0:
                    sx = 0
                elif sx >= cols:
                    sx = cols - 1
                acc += arr[row_off + sx] * w
            tmp[row_off + x] = acc
    for y in range(rows):
        row_off = y * cols
        for x in range(cols):
            acc = 0.0
            for k_i, w in enumerate(kernel):
                sy = y + k_i - rad
                if sy < 0:
                    sy = 0
                elif sy >= rows:
                    sy = rows - 1
                acc += tmp[sy * cols + x] * w
            out[row_off + x] = acc
    return out


def _structure_tensor_field(luma: list[float], cols: int, rows: int, sigma: float = 2.0) -> dict[str, Any]:
    """Single-pass separable Gaussian-blurred structure tensor (E, F, G) with anisotropy confidence."""
    n = cols * rows
    mag = [0.0] * n
    e0 = [0.0] * n
    f0 = [0.0] * n
    g0 = [0.0] * n
    edge_sum = vert_sum = horiz_sum = fx = fy = fw = 0.0
    for y in range(rows):
        ym, yp = max(0, y - 1), min(rows - 1, y + 1)
        for x in range(cols):
            xm, xp = max(0, x - 1), min(cols - 1, x + 1)
            gx = (
                -luma[ym * cols + xm] + luma[ym * cols + xp]
                - 2.0 * luma[y * cols + xm] + 2.0 * luma[y * cols + xp]
                - luma[yp * cols + xm] + luma[yp * cols + xp]
            ) * 0.25
            gy = (
                -luma[ym * cols + xm] - 2.0 * luma[ym * cols + x] - luma[ym * cols + xp]
                + luma[yp * cols + xm] + 2.0 * luma[yp * cols + x] + luma[yp * cols + xp]
            ) * 0.25
            idx = y * cols + x
            e0[idx] = gx * gx
            f0[idx] = gx * gy
            g0[idx] = gy * gy
            m = min(1.0, math.hypot(gx, gy) * 2.0)
            mag[idx] = m
            edge_sum += m
            vert_sum += abs(gx)
            horiz_sum += abs(gy)
            w = m + 0.08 * (1.0 - luma[idx])
            fx += (x / max(1, cols - 1)) * w
            fy += (y / max(1, rows - 1)) * w
            fw += w

    E = _separable_gaussian_blur(e0, cols, rows, sigma=sigma)
    F = _separable_gaussian_blur(f0, cols, rows, sigma=sigma)
    G = _separable_gaussian_blur(g0, cols, rows, sigma=sigma)

    theta = [0.0] * n
    aniso = [0.0] * n
    half_pi = math.pi * 0.5
    for idx in range(n):
        ev, fv, gv = E[idx], F[idx], G[idx]
        tr = ev + gv
        disc = math.hypot(ev - gv, 2.0 * fv)
        lam1 = 0.5 * (tr + disc)
        lam2 = 0.5 * max(0.0, tr - disc)
        aniso[idx] = _clamp((lam1 - lam2) / (lam1 + lam2 + 1e-6))
        # Tangent orientation orthogonal to dominant gradient eigenvector.
        theta[idx] = 0.5 * math.atan2(2.0 * fv, ev - gv) + half_pi

    return {
        "mag": mag,
        "theta": theta,
        "aniso": aniso,
        "edge_density": edge_sum / max(1, n),
        "verticality": vert_sum / max(1e-6, vert_sum + horiz_sum),
        "focus": [fx / fw, fy / fw] if fw > 1e-6 else [0.5, 0.5],
    }


def _sobel_field(luma: list[float], cols: int, rows: int) -> dict[str, Any]:
    """Backward-compatible alias to the smoothed structure-tensor flow field."""
    return _structure_tensor_field(luma, cols, rows, sigma=2.0)


def analyze_image_rgb(
    rgb: bytes,
    width: int,
    height: int,
    *,
    max_edge: int = ANALYSIS_LONG_EDGE,
    grid_size: tuple[int, int] | None = None,
) -> dict[str, Any]:
    if width < 1 or height < 1 or len(rgb) != width * height * 3:
        raise ValueError("Invalid RGB raster dimensions")
    cols, rows = grid_size if grid_size is not None else _analysis_grid_size(width, height, max_edge=max_edge)
    n = cols * rows
    luma, r_arr, g_arr, b_arr = [0.0] * n, [0.0] * n, [0.0] * n, [0.0] * n
    mean_l = dark_c = warm_s = sat_s = 0.0
    inv255 = 1.0 / 255.0
    max_sx = width - 1
    max_sy = height - 1
    for gy in range(rows):
        sy = _clamp((gy + 0.5) * height / rows - 0.5, 0.0, float(max_sy))
        y0 = int(sy)
        y1 = min(max_sy, y0 + 1)
        fy = sy - y0
        iy = 1.0 - fy
        off0 = y0 * width * 3
        off1 = y1 * width * 3
        row_idx = gy * cols
        for gx in range(cols):
            sx = _clamp((gx + 0.5) * width / cols - 0.5, 0.0, float(max_sx))
            x0 = int(sx)
            x1 = min(max_sx, x0 + 1)
            fx = sx - x0
            ix = 1.0 - fx
            w00, w10, w01, w11 = ix * iy, fx * iy, ix * fy, fx * fy
            p00, p10 = off0 + x0 * 3, off0 + x1 * 3
            p01, p11 = off1 + x0 * 3, off1 + x1 * 3
            rn = (rgb[p00] * w00 + rgb[p10] * w10 + rgb[p01] * w01 + rgb[p11] * w11) * inv255
            gn = (rgb[p00 + 1] * w00 + rgb[p10 + 1] * w10 + rgb[p01 + 1] * w01 + rgb[p11 + 1] * w11) * inv255
            bn = (rgb[p00 + 2] * w00 + rgb[p10 + 2] * w10 + rgb[p01 + 2] * w01 + rgb[p11 + 2] * w11) * inv255
            lum = 0.299 * rn + 0.587 * gn + 0.114 * bn
            idx = row_idx + gx
            r_arr[idx], g_arr[idx], b_arr[idx], luma[idx] = rn, gn, bn, lum
            mean_l += lum
            dark_c += 1.0 if lum < 0.34 else 0.0
            warm_s += rn - bn
            sat_s += max(rn, gn, bn) - min(rn, gn, bn)
    edges = _structure_tensor_field(luma, cols, rows, sigma=2.0)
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
        "aniso": edges["aniso"],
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
        "meta": {"width": width, "height": height, "aspect_ratio": round(width / max(1, height), 4)},
    }


def analyze_video_sequence(frames: list[tuple[bytes, int, int]]) -> dict[str, Any]:
    if len(frames) < 2:
        raise ValueError("Video sequence requires at least 2 frames")
    cols, rows = _analysis_grid_size(frames[0][1], frames[0][2], max_edge=ANALYSIS_LONG_EDGE)
    parsed = [analyze_image_rgb(rgb, w, h, grid_size=(cols, rows)) for rgb, w, h in frames]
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
    edges = _structure_tensor_field(luma, cols, rows, sigma=2.0)
    max_m = max(motion) or 1.0
    motion_norm = [_clamp(m / max_m) for m in motion]
    cands = []
    step_c = max(2, min(cols, rows) // 24)
    for y in range(1, rows - 1, step_c):
        for x in range(1, cols - 1, step_c):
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
        "aniso": edges["aniso"],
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
        "meta": {"frame_count": fc, "width": frames[0][1], "height": frames[0][2]},
    }


def _goertzel_band(samples: list[float], start: int, length: int, sr: int, freqs: tuple[float, ...]) -> float:
    total = 0.0
    valid = 0
    # Only decimate by 2 on long windows when every target frequency stays strictly below decimated Nyquist.
    step = 2 if (length > 512 and freqs and max(freqs) < (sr * 0.5) * 0.48) else 1
    eff_sr = sr / step
    for f in freqs:
        if f >= eff_sr * 0.48:
            continue
        w = 2.0 * math.pi * f / eff_sr
        coeff = 2.0 * math.cos(w)
        s1 = s2 = 0.0
        cnt = 0
        for i in range(0, length, step):
            s0 = samples[start + i] + coeff * s1 - s2
            s2, s1 = s1, s0
            cnt += 1
        pwr = max(0.0, s1 * s1 + s2 * s2 - coeff * s1 * s2) / max(1, cnt * cnt)
        total += math.sqrt(pwr)
        valid += 1
    return total / max(1, valid)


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

    cols, rows = AUDIO_GRID_W, AUDIO_GRID_H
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
    edges = _structure_tensor_field(luma, cols, rows, sigma=2.0)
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
        "aniso": edges["aniso"],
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

def _make_pigment_mapper(st: dict[str, Any]):
    """Build a fast cached Kubelka-Munk pigment mapper with soft IDW swatch interpolation."""
    p = st["palette"]
    is_mono = p["is_monochrome"]
    swatches = p["swatches"]
    sw_rgb = [tuple(c / 255.0 for c in _hex_rgb(h)) for h in swatches]
    cache: dict[tuple[int, int, int, int, int], tuple[int, int, int]] = {}
    base_cache: dict[int, str] = {}
    pair_cache: dict[tuple[int, int, int], str] = {}

    def map_rgb(lum: float, cr: float, cg: float, cb: float) -> tuple[int, int, int]:
        lum_q = int(_clamp(lum) * 63.0 + 0.5)
        if is_mono:
            key = (lum_q, 0, 0, 0, 0)
            hit = cache.get(key)
            if hit is not None:
                return hit
            t = _clamp(1.0 - lum_q / 63.0)
            hx = (
                tp.kubelka_munk_mix(p["ground"], p["mid"], t / 0.42)
                if t < 0.42
                else tp.kubelka_munk_mix(p["mid"], p["ink"], (t - 0.42) / 0.58)
            )
            res = _hex_rgb(hx)
            cache[key] = res
            return res

        sat = max(cr, cg, cb) - min(cr, cg, cb)
        # Smoothstep ramp from sat=0.06 to sat=0.44 eliminates hard discontinuity at sat=0.14.
        sr = _clamp((sat - 0.06) / 0.38)
        w_sat = (sr * sr * (3.0 - 2.0 * sr)) * 0.56
        sat_q = int(w_sat * 31.0 + 0.5) if len(swatches) >= 3 else 0

        i0 = i1 = ratio_q = 0
        if sat_q > 0:
            # Soft inverse-distance weights across top-2 nearest swatches prevent Voronoi color jumps.
            w0 = w1 = -1.0
            for idx, (sr_c, sg_c, sb_c) in enumerate(sw_rgb):
                d2 = (sr_c - cr) ** 2 + (sg_c - cg) ** 2 + (sb_c - cb) ** 2
                w = 1.0 / (d2 + 0.035)
                if w > w0:
                    w1, i1 = w0, i0
                    w0, i0 = w, idx
                elif w > w1:
                    w1, i1 = w, idx
            if i0 > i1:
                i0, i1, w0, w1 = i1, i0, w1, w0
            alpha_12 = w1 / max(1e-9, w0 + w1)
            ratio_q = int(alpha_12 * 15.0 + 0.5)

        key = (lum_q, sat_q, i0, i1, ratio_q)
        hit = cache.get(key)
        if hit is not None:
            return hit

        base = base_cache.get(lum_q)
        if base is None:
            t = _clamp(1.0 - lum_q / 63.0)
            if t < 0.35:
                base = tp.kubelka_munk_mix(p["ground"], p["mid"], t / 0.35)
            elif t < 0.72:
                base = tp.kubelka_munk_mix(p["mid"], p["accent"], (t - 0.35) / 0.37)
            else:
                base = tp.kubelka_munk_mix(p["accent"], p["ink"], (t - 0.72) / 0.28)
            base_cache[lum_q] = base

        if sat_q > 0:
            pkey = (i0, i1, ratio_q)
            sw_blend = pair_cache.get(pkey)
            if sw_blend is None:
                sw_blend = tp.kubelka_munk_mix(swatches[i0], swatches[i1], ratio_q / 15.0)
                pair_cache[pkey] = sw_blend
            hx = tp.kubelka_munk_mix(base, sw_blend, sat_q / 31.0)
        else:
            hx = base
        res = _hex_rgb(hx)
        cache[key] = res
        return res

    return map_rgb


def _map_pigment(lum: float, cr: float, cg: float, cb: float, st: dict[str, Any]) -> tuple[int, int, int]:
    return _make_pigment_mapper(st)(lum, cr, cg, cb)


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


def _stamp_soft_disc(
    buf: bytearray,
    w: int,
    h: int,
    cx: float,
    cy: float,
    radius: float,
    col: tuple[int, int, int],
    alpha: float,
    *,
    dry: float = 0.0,
    seed: int = 1,
    multiply: bool = False,
) -> None:
    if alpha <= 0.0:
        return
    r = 0.65 if radius < 0.65 else radius
    bound = int(r) + 1
    x0 = max(0, int(cx) - bound)
    x1 = min(w, int(cx) + bound + 1)
    y0 = max(0, int(cy) - bound)
    y1 = min(h, int(cy) + bound + 1)
    inv_r2 = 1.0 / (r * r)
    cr0, cg0, cb0 = col
    hash01 = tp._hash01
    dry_scale = dry * 0.36
    for y in range(y0, y1):
        dy = y - cy
        dy2 = dy * dy
        row_off = y * w * 3
        for x in range(x0, x1):
            dx = x - cx
            d2 = (dx * dx + dy2) * inv_r2
            if d2 >= 1.0:
                continue
            fall = (1.0 - d2) ** 0.78
            if dry_scale > 0.0 and hash01(x, y, seed) < dry_scale * (1.0 - 0.45 * fall):
                continue
            a = alpha * fall
            if a > 1.0:
                a = 1.0
            i = row_off + x * 3
            br, bg, bb = buf[i], buf[i + 1], buf[i + 2]
            if multiply:
                cr = (br * cr0) // 255
                cg = (bg * cg0) // 255
                cb = (bb * cb0) // 255
            else:
                cr, cg, cb = cr0, cg0, cb0
            buf[i] = int(br + (cr - br) * a + 0.5)
            buf[i + 1] = int(bg + (cg - bg) * a + 0.5)
            buf[i + 2] = int(bb + (cb - bb) * a + 0.5)


def _sample_bezier_quad(
    p0: tuple[float, float],
    p1: tuple[float, float],
    p2: tuple[float, float],
    steps: int,
) -> list[tuple[float, float]]:
    n = max(2, steps)
    pts: list[tuple[float, float]] = []
    for i in range(n + 1):
        t = i / n
        mt = 1.0 - t
        x = mt * mt * p0[0] + 2.0 * mt * t * p1[0] + t * t * p2[0]
        y = mt * mt * p0[1] + 2.0 * mt * t * p1[1] + t * t * p2[1]
        pts.append((x, y))
    return pts


def _draw_curved_stroke(
    buf: bytearray,
    w: int,
    h: int,
    pts: list[tuple[float, float]],
    radius: float,
    col: tuple[int, int, int],
    alpha: float,
    *,
    dry: float = 0.0,
    seed: int = 1,
    multiply: bool = False,
    taper: bool = True,
) -> None:
    """Render a continuous polyline / quadratic Bézier stroke with tapered ends and organic spacing."""
    if len(pts) < 2 or alpha <= 0.0:
        return
    if len(pts) == 3:
        chord = math.hypot(pts[2][0] - pts[0][0], pts[2][1] - pts[0][1])
        pts = _sample_bezier_quad(pts[0], pts[1], pts[2], max(4, int(chord / max(0.85, radius * 0.55))))

    seg_lens = [math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]) for i in range(len(pts) - 1)]
    total_len = sum(seg_lens)
    if total_len < 0.25:
        _stamp_soft_disc(buf, w, h, pts[0][0], pts[0][1], radius, col, alpha, dry=dry, seed=seed, multiply=multiply)
        return

    step_dist = max(0.85, radius * 0.68)
    n_stamps = max(2, int(total_len / step_dist))
    stamp_alpha = min(0.88, alpha * (0.48 if radius > 2.2 else 0.64))

    seg_idx = 0
    acc_len = 0.0
    for k in range(n_stamps + 1):
        s = k / n_stamps
        target_d = s * total_len
        while seg_idx < len(seg_lens) - 1 and acc_len + seg_lens[seg_idx] < target_d:
            acc_len += seg_lens[seg_idx]
            seg_idx += 1
        sl = seg_lens[seg_idx]
        local_t = 0.0 if sl < 1e-6 else _clamp((target_d - acc_len) / sl)
        x0, y0 = pts[seg_idx]
        x1, y1 = pts[seg_idx + 1]
        px = x0 + (x1 - x0) * local_t
        py = y0 + (y1 - y0) * local_t
        if taper:
            cone = min(1.0, min(s * 4.5 + 0.28, (1.0 - s) * 4.5 + 0.22))
        else:
            cone = 1.0
        _stamp_soft_disc(
            buf,
            w,
            h,
            px,
            py,
            max(0.55, radius * cone),
            col,
            stamp_alpha * (0.55 + 0.45 * cone),
            dry=dry,
            seed=seed + k * 7,
            multiply=multiply,
        )


def _draw_dab(
    buf: bytearray,
    w: int,
    h: int,
    cx: float,
    cy: float,
    rx: float,
    ry: float,
    angle: float,
    col: tuple[int, int, int],
    alpha: float,
    *,
    dry: float = 0.0,
    seed: int = 1,
    multiply: bool = False,
    camber: float = 0.14,
) -> None:
    """Organic curved brush dab (quadratic Bézier arc) replacing rigid axis-aligned ellipses."""
    ca, sa = math.cos(angle), math.sin(angle)
    half_len = max(0.8, rx)
    p0 = (cx - ca * half_len, cy - sa * half_len)
    p2 = (cx + ca * half_len, cy + sa * half_len)
    bend = (tp._hash01(int(cx * 3), int(cy * 3), seed + 13) - 0.5) * 2.0 * camber * half_len
    p1 = (cx - sa * bend, cy + ca * bend)
    _draw_curved_stroke(buf, w, h, [p0, p1, p2], max(0.7, ry), col, alpha, dry=dry, seed=seed, multiply=multiply)


def _draw_seg(
    buf: bytearray,
    w: int,
    h: int,
    x0: float,
    y0: float,
    x1: float,
    y1: float,
    col: tuple[int, int, int],
    alpha: float,
    thickness: float = 1.0,
) -> None:
    mx = (x0 + x1) * 0.5
    my = (y0 + y1) * 0.5
    _draw_curved_stroke(buf, w, h, [(x0, y0), (mx, my), (x1, y1)], max(0.55, thickness * 0.55), col, alpha)


def _bridson_poisson_disk(
    width: int,
    height: int,
    radius: float,
    seed: int,
    k: int = 30,
) -> list[tuple[float, float]]:
    """Deterministic Bridson Poisson-disk blue-noise sampling (grid cell r/sqrt(2), k=30)."""
    r = max(1.5, float(radius))
    r2 = r * r
    cell = r / math.sqrt(2.0)
    gw = max(1, int(math.ceil(width / cell)))
    gh = max(1, int(math.ceil(height / cell)))
    grid = [-1] * (gw * gh)
    rng = random.Random(seed)
    points: list[tuple[float, float]] = []
    active: list[int] = []

    p0 = (rng.uniform(0.0, width), rng.uniform(0.0, height))
    points.append(p0)
    active.append(0)
    gx0 = min(gw - 1, int(p0[0] / cell))
    gy0 = min(gh - 1, int(p0[1] / cell))
    grid[gy0 * gw + gx0] = 0

    tau = 2.0 * math.pi
    while active:
        a_idx = rng.randrange(len(active))
        px, py = points[active[a_idx]]
        found = False
        for _ in range(k):
            ang = rng.uniform(0.0, tau)
            dist = r * math.sqrt(rng.uniform(1.0, 4.0))
            cx = px + math.cos(ang) * dist
            cy = py + math.sin(ang) * dist
            if not (0.0 <= cx < width and 0.0 <= cy < height):
                continue
            cgx = min(gw - 1, int(cx / cell))
            cgy = min(gh - 1, int(cy / cell))
            ok = True
            y_lo, y_hi = max(0, cgy - 2), min(gh - 1, cgy + 2)
            x_lo, x_hi = max(0, cgx - 2), min(gw - 1, cgx + 2)
            for ny in range(y_lo, y_hi + 1):
                row_off = ny * gw
                for nx in range(x_lo, x_hi + 1):
                    p_idx = grid[row_off + nx]
                    if p_idx >= 0:
                        ox, oy = points[p_idx]
                        if (cx - ox) ** 2 + (cy - oy) ** 2 < r2:
                            ok = False
                            break
                if not ok:
                    break
            if ok:
                new_idx = len(points)
                points.append((cx, cy))
                active.append(new_idx)
                grid[cgy * gw + cgx] = new_idx
                found = True
                break
        if not found:
            active[a_idx] = active[-1]
            active.pop()

    rng.shuffle(points)
    return points


def _sample_field_bilinear(arr: list[float], cols: int, rows: int, u: float, v: float) -> float:
    fx = _clamp(u) * (cols - 1)
    fy = _clamp(v) * (rows - 1)
    x0 = int(fx)
    y0 = int(fy)
    x1 = min(cols - 1, x0 + 1)
    y1 = min(rows - 1, y0 + 1)
    tx, ty = fx - x0, fy - y0
    ix, iy = 1.0 - tx, 1.0 - ty
    r0, r1 = y0 * cols, y1 * cols
    return (
        arr[r0 + x0] * ix * iy
        + arr[r0 + x1] * tx * iy
        + arr[r1 + x0] * ix * ty
        + arr[r1 + x1] * tx * ty
    )


def _sample_nematic_angle(cos2: list[float], sin2: list[float], cols: int, rows: int, u: float, v: float) -> float:
    """Bilinearly interpolate axial tangent angle via doubled-angle (cos 2θ, sin 2θ) to avoid ±π cancellation."""
    c = _sample_field_bilinear(cos2, cols, rows, u, v)
    s = _sample_field_bilinear(sin2, cols, rows, u, v)
    return 0.5 * math.atan2(s, c)


def _trace_flow_curve(
    sx: float,
    sy: float,
    width: int,
    height: int,
    cols: int,
    rows: int,
    cos2: list[float],
    sin2: list[float],
    target_buf: bytearray,
    total_len: float,
    step_len: float,
    *,
    swirl_amp: float = 0.0,
    angle_bias: float | None = None,
    bias_weight: float = 0.0,
    max_color_diff: float = 78.0,
) -> list[tuple[float, float]]:
    """Trace a smooth bidirectional polyline along the Gaussian structure-tensor tangent field."""
    iw = 1.0 / max(1, width - 1)
    ih = 1.0 / max(1, height - 1)
    ix0 = max(0, min(width - 1, int(sx)))
    iy0 = max(0, min(height - 1, int(sy)))
    ref_off = (iy0 * width + ix0) * 3
    ref_r, ref_g, ref_b = target_buf[ref_off], target_buf[ref_off + 1], target_buf[ref_off + 2]

    def dir_at(x: float, y: float) -> tuple[float, float]:
        ang = _sample_nematic_angle(cos2, sin2, cols, rows, x * iw, y * ih)
        if swirl_amp > 0.0:
            ang += swirl_amp * math.sin(x * 0.042 + y * 0.036)
        if angle_bias is not None and bias_weight > 0.0:
            # Blend smoothly toward grammar's characteristic direction (e.g., vertical raindrop or diagonal hatch).
            bx, by = math.cos(angle_bias), math.sin(angle_bias)
            tx, ty = math.cos(ang), math.sin(ang)
            if tx * bx + ty * by < 0.0:
                tx, ty = -tx, -ty
            dx = tx * (1.0 - bias_weight) + bx * bias_weight
            dy = ty * (1.0 - bias_weight) + by * bias_weight
            ln = math.hypot(dx, dy) or 1.0
            return dx / ln, dy / ln
        return math.cos(ang), math.sin(ang)

    half_steps = max(1, int((total_len * 0.5) / max(1.0, step_len)))
    d0x, d0y = dir_at(sx, sy)

    def march(sign: float) -> list[tuple[float, float]]:
        out: list[tuple[float, float]] = []
        cx, cy = sx, sy
        pdx, pdy = d0x * sign, d0y * sign
        for _ in range(half_steps):
            # RK2 midpoint step along flow field.
            mx = cx + pdx * step_len * 0.5
            my = cy + pdy * step_len * 0.5
            if not (0.0 <= mx < width and 0.0 <= my < height):
                break
            dx, dy = dir_at(mx, my)
            if dx * pdx + dy * pdy < 0.0:
                dx, dy = -dx, -dy
            nx = cx + dx * step_len
            ny = cy + dy * step_len
            if not (0.0 <= nx < width and 0.0 <= ny < height):
                break
            off = (int(ny) * width + int(nx)) * 3
            cdiff = math.sqrt(
                (target_buf[off] - ref_r) ** 2
                + (target_buf[off + 1] - ref_g) ** 2
                + (target_buf[off + 2] - ref_b) ** 2
            )
            if cdiff > max_color_diff:
                break
            out.append((nx, ny))
            cx, cy = nx, ny
            pdx, pdy = dx, dy
        return out

    back = march(-1.0)
    fwd = march(1.0)
    back.reverse()
    return back + [(sx, sy)] + fwd


def _build_target_raster(
    media: dict[str, Any],
    st: dict[str, Any],
    width: int,
    height: int,
    map_rgb,
) -> bytearray:
    """Build the grammar-mapped target RGB reference raster for Hertzmann residual painting."""
    cols, rows = media["cols"], media["rows"]
    luma, r_arr, g_arr, b_arr = media["luma"], media["r"], media["g"], media["b"]
    gr = st["grammar"]
    pal = st["palette"]
    ink_rgb = _hex_rgb(pal["ink"])
    target = bytearray(width * height * 3)
    iw = 1.0 / max(1, width - 1)
    ih = 1.0 / max(1, height - 1)

    if gr == "raking_bas_relief":
        lx = math.cos(math.radians(22.0)) * math.cos(math.radians(26.0))
        ly = math.cos(math.radians(22.0)) * math.sin(math.radians(26.0))
        lz = math.sin(math.radians(22.0))
        hi_s, lo_s = (244, 238, 224), (91, 81, 70)
        # Precompute shaded relief per analysis cell then bilinearly upsample to target.
        rel_r = [0.0] * (cols * rows)
        rel_g = [0.0] * (cols * rows)
        rel_b = [0.0] * (cols * rows)
        for gy in range(rows):
            ym, yp = max(0, gy - 1), min(rows - 1, gy + 1)
            for gx in range(cols):
                xm, xp = max(0, gx - 1), min(cols - 1, gx + 1)
                idx = gy * cols + gx
                hx = (luma[gy * cols + xp] - luma[gy * cols + xm]) * 4.5
                hy = (luma[yp * cols + gx] - luma[ym * cols + gx]) * 4.5
                norm = 1.0 / math.sqrt(hx * hx + hy * hy + 1.0)
                dot = _clamp(-hx * norm * lx - hy * norm * ly + norm * lz)
                shade = _clamp(dot * 1.15 - 0.15)
                rel_r[idx] = lo_s[0] + (hi_s[0] - lo_s[0]) * shade
                rel_g[idx] = lo_s[1] + (hi_s[1] - lo_s[1]) * shade
                rel_b[idx] = lo_s[2] + (hi_s[2] - lo_s[2]) * shade
        for y in range(height):
            v = y * ih
            row_off = y * width * 3
            for x in range(width):
                u = x * iw
                p = row_off + x * 3
                target[p] = int(_clamp(_sample_field_bilinear(rel_r, cols, rows, u, v), 0.0, 255.0))
                target[p + 1] = int(_clamp(_sample_field_bilinear(rel_g, cols, rows, u, v), 0.0, 255.0))
                target[p + 2] = int(_clamp(_sample_field_bilinear(rel_b, cols, rows, u, v), 0.0, 255.0))
        return target

    # Precompute mapped RGB on analysis grid (<= 96x96) then bilinearly upsample to target raster.
    grid_r = [0.0] * (cols * rows)
    grid_g = [0.0] * (cols * rows)
    grid_b = [0.0] * (cols * rows)
    chiaro_hi_cache: dict[int, tuple[int, int, int]] = {}
    for idx in range(cols * rows):
        lum = luma[idx]
        if gr == "ukiyoe_bokashi":
            q_lum = round(lum * 4.0) / 4.0
            c = map_rgb(q_lum, r_arr[idx], g_arr[idx], b_arr[idx])
        elif gr == "chiaroscuro_impasto":
            base_c = map_rgb(lum, r_arr[idx], g_arr[idx], b_arr[idx])
            if lum < 0.44:
                c = ((ink_rgb[0] + base_c[0]) // 2, (ink_rgb[1] + base_c[1]) // 2, (ink_rgb[2] + base_c[2]) // 2)
            else:
                q = int(_clamp((lum - 0.44) * 1.5) * 15.0 + 0.5)
                if q not in chiaro_hi_cache:
                    chiaro_hi_cache[q] = _hex_rgb(tp.kubelka_munk_mix(pal["mid"], pal["light"], q / 15.0))
                c = chiaro_hi_cache[q]
        else:
            c = map_rgb(lum, r_arr[idx], g_arr[idx], b_arr[idx])
        grid_r[idx], grid_g[idx], grid_b[idx] = float(c[0]), float(c[1]), float(c[2])

    for y in range(height):
        v = y * ih
        row_off = y * width * 3
        for x in range(width):
            u = x * iw
            p = row_off + x * 3
            target[p] = int(_clamp(_sample_field_bilinear(grid_r, cols, rows, u, v), 0.0, 255.0))
            target[p + 1] = int(_clamp(_sample_field_bilinear(grid_g, cols, rows, u, v), 0.0, 255.0))
            target[p + 2] = int(_clamp(_sample_field_bilinear(grid_b, cols, rows, u, v), 0.0, 255.0))
    return target


def _resolve_output_size(media: dict[str, Any], width: int | None, height: int | None, default_long: int = 260) -> tuple[int, int]:
    cols, rows = media["cols"], media["rows"]
    if width is not None and height is not None:
        return max(16, int(width)), max(16, int(height))
    if width is not None:
        return max(16, int(width)), max(16, round(width * rows / max(1, cols)))
    if height is not None:
        return max(16, round(height * cols / max(1, rows))), max(16, int(height))
    if cols >= rows:
        return default_long, max(16, round(default_long * rows / max(1, cols)))
    return max(16, round(default_long * cols / max(1, rows))), default_long


def transfer_to_artist(
    media: dict[str, Any],
    work: dict[str, Any],
    *,
    width: int | None = None,
    height: int | None = None,
    edition: int = 0,
) -> dict[str, Any]:
    """Render an image, video sequence, or audio signal through a canon master's grammar & medium."""
    width, height = _resolve_output_size(media, width, height, default_long=260)
    st = style_profile(work)
    preset = tp.MEDIUM_PRESETS[st["preset"]]
    g = st["stroke_style"]
    gr = st["grammar"]
    pal = st["palette"]
    ground_rgb = _hex_rgb(pal["ground"])
    ink_rgb = _hex_rgb(pal["ink"])
    accent_rgb = _hex_rgb(pal["accent"])
    mid_rgb = _hex_rgb(pal["mid"])
    swirl_hi_rgb = _hex_rgb(tp.kubelka_munk_mix(pal["accent"], pal["light"], 0.6))

    seed = st["seed"] + edition * 997
    buf = bytearray(width * height * 3)
    for i in range(0, len(buf), 3):
        buf[i], buf[i + 1], buf[i + 2] = ground_rgb

    cols, rows = media["cols"], media["rows"]
    luma = media["luma"]
    mag = media["mag"]
    theta = media["theta"]
    aniso = media.get("aniso") or [0.5] * (cols * rows)
    cos2 = [math.cos(2.0 * a) for a in theta]
    sin2 = [math.sin(2.0 * a) for a in theta]
    iw = 1.0 / max(1, width - 1)
    ih = 1.0 / max(1, height - 1)
    min_dim = min(width, height)

    dry_amt = float(preset["feibai_threshold"])
    smudge_amt = float(preset["charcoal_bloom"])
    rough_amt = float(preset["edge_roughness"])
    glaze_on = float(preset["layer_glaze"]) >= 0.52

    map_rgb = _make_pigment_mapper(st)
    target_buf = _build_target_raster(media, st, width, height, map_rgb)

    # Pass 1 — Organic Bridson Poisson-disk underwash (shuffled Z-order, zero grid stride).
    wash_r = max(5.0, min_dim * (0.095 if gr in ("splash_calligraphic", "rinpa_tarashikomi") else 0.082))
    wash_pts = _bridson_poisson_disk(width, height, wash_r, seed + 11, k=30)
    for idx_w, (px, py) in enumerate(wash_pts):
        u, v = px * iw, py * ih
        lum = _sample_field_bilinear(luma, cols, rows, u, v)
        m = _sample_field_bilinear(mag, cols, rows, u, v)
        if lum > 0.92 - g["ma_reserve"] * 0.25 and m < 0.14:
            continue
        ang = _sample_nematic_angle(cos2, sin2, cols, rows, u, v)
        off = (min(height - 1, int(py)) * width + min(width - 1, int(px))) * 3
        col = (target_buf[off], target_buf[off + 1], target_buf[off + 2])
        _draw_dab(
            buf,
            width,
            height,
            px,
            py,
            wash_r * 0.95,
            wash_r * 0.68,
            ang * 0.4,
            col,
            (0.24 + (1.0 - lum) * 0.34) * (1.0 - g["ma_reserve"] * 0.32),
            dry=dry_amt * 0.28,
            seed=seed + idx_w * 13,
            multiply=glaze_on,
            camber=0.18,
        )

    # Medium-specific substrate markings (silver-foil seams, bokashi sky, giornata plaster seams).
    if gr == "rinpa_tarashikomi":
        grid_col = _hex_rgb(tp.kubelka_munk_mix(pal["ground"], pal["ink"], 0.25))
        for x in range(width // 4, width, max(16, width // 4)):
            _draw_seg(buf, width, height, x, 0, x, height - 1, grid_col, 0.32, 1.0)
        for y in range(height // 4, height, max(16, height // 4)):
            _draw_seg(buf, width, height, 0, y, width - 1, y, grid_col, 0.32, 1.0)
    elif gr == "ukiyoe_bokashi":
        for b_idx in range(6):
            by = height * (0.04 + b_idx * 0.045)
            _draw_dab(buf, width, height, width * 0.5, by, width * 0.55, height * 0.04, 0.0, accent_rgb, max(0.05, 0.26 - b_idx * 0.038), camber=0.02)
    elif gr == "fresco_geometry":
        seam = _hex_rgb(tp.kubelka_munk_mix(pal["ground"], pal["ink"], 0.22))
        _draw_seg(buf, width, height, width * 0.37, 0, width * 0.365, height - 1, seam, 0.30, 1.0)
        _draw_seg(buf, width, height, 0, height * 0.61, width - 1, height * 0.62, seam, 0.24, 1.0)

    # Pass 2 — 3-Layer Hertzmann Coarse-to-Fine Residual Painting with Bridson Poisson-disk + shuffled Z-order.
    inv_err_norm = 1.0 / (255.0 * math.sqrt(3.0))
    layers = (
        (max(3.8, min_dim * 0.058 * g["stroke_w"]), 1.42, 0.042),
        (max(2.2, min_dim * 0.032 * g["stroke_w"]), 1.42, 0.068),
        (max(1.2, min_dim * 0.017 * g["stroke_w"]), 1.48, 0.095),
    )

    for layer_idx, (base_rad, space_mult, err_thresh) in enumerate(layers):
        spacing = max(2.2, base_rad * space_mult)
        candidates = _bridson_poisson_disk(width, height, spacing, seed + 101 + layer_idx * 37, k=30)
        nr = max(2, int(spacing * 0.65))
        step_err = max(1, nr // 2)
        accepted: list[tuple[float, float, float]] = []

        for cx, cy in candidates:
            ix, iy = int(cx), int(cy)
            y0, y1 = max(0, iy - nr), min(height - 1, iy + nr)
            x0, x1 = max(0, ix - nr), min(width - 1, ix + nr)
            err_sum = 0.0
            cnt = 0
            max_d = -1.0
            best_x, best_y = ix, iy
            for yy in range(y0, y1 + 1, step_err):
                row_off = yy * width * 3
                for xx in range(x0, x1 + 1, step_err):
                    p = row_off + xx * 3
                    dr = target_buf[p] - buf[p]
                    dg = target_buf[p + 1] - buf[p + 1]
                    db = target_buf[p + 2] - buf[p + 2]
                    d = math.sqrt(dr * dr + dg * dg + db * db) * inv_err_norm
                    err_sum += d
                    cnt += 1
                    if d > max_d:
                        max_d = d
                        best_x, best_y = xx, yy
            area_err = err_sum / max(1, cnt)
            # Only the generated final pass should resolve small changes in light.
            # Use the source luminance field, independent of the chosen palette.
            if layer_idx == 2:
                edge = _sample_field_bilinear(mag, cols, rows, best_x * iw, best_y * ih)
                area_err *= 1.0 + 0.9 * edge
            if area_err > err_thresh:
                accepted.append((float(best_x) + 0.5, float(best_y) + 0.5, area_err))

        # Shuffle Z-order before painting this layer.
        rng_z = random.Random(seed + 503 + layer_idx * 71)
        rng_z.shuffle(accepted)

        for s_idx, (sx, sy, area_err) in enumerate(accepted):
            u, v = sx * iw, sy * ih
            lum = _sample_field_bilinear(luma, cols, rows, u, v)
            m = _sample_field_bilinear(mag, cols, rows, u, v)
            an = _sample_field_bilinear(aniso, cols, rows, u, v)
            tone = 1.0 - lum

            # Preserve Ma negative space on bright, low-edge regions for ink/rinpa/north-window grammars.
            if gr == "monumental_raindrop" and 0.62 < v < 0.73:
                if tp._hash01(int(sx), int(sy), seed + layer_idx) < 0.68:
                    continue
            if tone < g["ma_reserve"] * 0.42 and m < 0.14 and area_err < err_thresh * 1.8:
                continue
            if tp._hash01(int(sx) + 3, int(sy) + 5, seed + layer_idx * 19) > _clamp(g["density"] * (0.62 + tone * 0.55 + m * 0.55), 0.25, 1.0):
                continue

            off = (min(height - 1, int(sy)) * width + min(width - 1, int(sx))) * 3
            col = (target_buf[off], target_buf[off + 1], target_buf[off + 2])

            # Anisotropy confidence A = (λ1 - λ2)/(λ1 + λ2) governs stroke length & width:
            # flat regions (low A) -> wider, shorter relaxed brush; strong edges (high A) -> sleek curved flow strokes.
            stroke_rad = base_rad * (1.12 - 0.36 * an)
            stroke_len = base_rad * g["stroke_len"] * (1.85 + 2.65 * an) * (0.85 + 0.35 * tone)
            step_len = max(1.1, stroke_rad * 0.65)
            alpha = _clamp((0.46 + 0.36 * tone + 0.22 * area_err) * (0.78 if layer_idx == 0 else 0.92), 0.24, 0.92)

            if layer_idx == 2:
                # Stay on this side of a short edge (eye, lip, dark fold).
                # No face detection or edits to the underlying image.
                stroke_rad *= 1.0 - 0.28 * m
                stroke_len *= 1.0 - 0.36 * m
                step_len = max(1.1, stroke_rad * 0.65)
                alpha += (0.94 - alpha) * 0.74 * m

            if gr == "monumental_raindrop":
                pts = _trace_flow_curve(
                    sx, sy, width, height, cols, rows, cos2, sin2, target_buf,
                    stroke_len * 0.85, step_len, angle_bias=math.pi * 0.5, bias_weight=0.72,
                )
                _draw_curved_stroke(buf, width, height, pts, max(0.75, stroke_rad * 0.68), col, alpha, dry=dry_amt * 0.55, seed=seed + s_idx)
            elif gr == "charcoal_lithograph":
                pts = _trace_flow_curve(
                    sx, sy, width, height, cols, rows, cos2, sin2, target_buf,
                    stroke_len * 1.15, step_len, angle_bias=-0.58, bias_weight=0.58 - 0.32 * an,
                )
                c_col = ink_rgb if tone > 0.35 else col
                _draw_curved_stroke(buf, width, height, pts, max(0.75, stroke_rad * 0.72), c_col, alpha * 0.85, dry=dry_amt, seed=seed + s_idx)
                if tone > 0.42 and layer_idx >= 1:
                    cross_pts = _trace_flow_curve(
                        sx, sy, width, height, cols, rows, cos2, sin2, target_buf,
                        stroke_len * 0.8, step_len, angle_bias=0.68, bias_weight=0.68,
                    )
                    _draw_curved_stroke(buf, width, height, cross_pts, max(0.65, stroke_rad * 0.52), ink_rgb, alpha * 0.52, dry=dry_amt * 0.8, seed=seed + s_idx + 5)
            elif gr == "swirling_impasto":
                pts = _trace_flow_curve(
                    sx, sy, width, height, cols, rows, cos2, sin2, target_buf,
                    stroke_len * 1.28, step_len, swirl_amp=g["swirl"] * (0.48 - 0.22 * an),
                )
                _draw_curved_stroke(buf, width, height, pts, stroke_rad * 0.88, col, min(0.94, alpha * 1.08), seed=seed + s_idx)
                if lum > 0.56 and layer_idx >= 1 and len(pts) >= 2:
                    hi_pts = [(x + 0.8, y - 0.8) for x, y in pts]
                    _draw_curved_stroke(buf, width, height, hi_pts, max(0.65, stroke_rad * 0.42), swirl_hi_rgb, 0.52, seed=seed + s_idx + 9)
            elif gr == "chiaroscuro_impasto":
                pts = _trace_flow_curve(
                    sx, sy, width, height, cols, rows, cos2, sin2, target_buf,
                    stroke_len * (0.95 if lum < 0.44 else 1.12), step_len,
                )
                _draw_curved_stroke(buf, width, height, pts, stroke_rad * (1.05 if lum < 0.44 else 0.82), col, alpha, multiply=(lum < 0.44), seed=seed + s_idx)
            elif gr == "broken_taches":
                alt = accent_rgb if (s_idx % 4 == 0 and layer_idx >= 1) else col
                pts = _trace_flow_curve(
                    sx, sy, width, height, cols, rows, cos2, sin2, target_buf,
                    stroke_len * 0.85, step_len, swirl_amp=0.22,
                )
                _draw_curved_stroke(buf, width, height, pts, stroke_rad * 0.86, alt, alpha, multiply=glaze_on and layer_idx == 0, seed=seed + s_idx)
            elif gr == "raking_bas_relief":
                pts = _trace_flow_curve(
                    sx, sy, width, height, cols, rows, cos2, sin2, target_buf,
                    stroke_len * 0.95, step_len, angle_bias=-0.42, bias_weight=0.35 - 0.25 * an,
                )
                _draw_curved_stroke(buf, width, height, pts, stroke_rad * 0.88, col, min(0.92, alpha * 1.05), seed=seed + s_idx)
            else:
                pts = _trace_flow_curve(
                    sx, sy, width, height, cols, rows, cos2, sin2, target_buf,
                    stroke_len, step_len,
                )
                _draw_curved_stroke(
                    buf,
                    width,
                    height,
                    pts,
                    stroke_rad * 0.9,
                    col,
                    alpha,
                    dry=dry_amt * (0.55 if gr != "ukiyoe_bokashi" else 0.12),
                    seed=seed + s_idx,
                    multiply=(glaze_on and layer_idx == 0 and gr != "ukiyoe_bokashi"),
                )

    # Pass 3 — Continuous curved contour polylines for woodblock/lithograph/fresco/relief grammars.
    if g["contour"] > 0.55:
        th_cut = 0.18 if gr == "ukiyoe_bokashi" else 0.24
        ridge_seeds: list[tuple[float, int, int]] = []
        for gy in range(1, rows - 1):
            for gx in range(1, cols - 1):
                idx = gy * cols + gx
                if mag[idx] >= th_cut and aniso[idx] >= 0.30:
                    ridge_seeds.append((mag[idx], gx, gy))
        ridge_seeds.sort(key=lambda item: -item[0])
        visited = bytearray(cols * rows)
        cw, ch = width / cols, height / rows
        c_step = max(1.2, min(cw, ch) * 0.75)
        c_rad = 0.95 if gr == "ukiyoe_bokashi" else 0.75
        contours_drawn = 0
        max_contours = max(24, (cols + rows) // 2)
        for m_val, gx, gy in ridge_seeds:
            if contours_drawn >= max_contours:
                break
            if visited[gy * cols + gx]:
                continue
            sx, sy = (gx + 0.5) * cw, (gy + 0.5) * ch
            pts = _trace_flow_curve(
                sx,
                sy,
                width,
                height,
                cols,
                rows,
                cos2,
                sin2,
                target_buf,
                total_len=max(10.0, min_dim * 0.14),
                step_len=c_step,
                max_color_diff=140.0,
            )
            if len(pts) < 3:
                continue
            for px, py in pts:
                vgx = max(0, min(cols - 1, int(px / cw)))
                vgy = max(0, min(rows - 1, int(py / ch)))
                for dy in (-1, 0, 1):
                    ny = vgy + dy
                    if 0 <= ny < rows:
                        for dx in (-1, 0, 1):
                            nx = vgx + dx
                            if 0 <= nx < cols:
                                visited[ny * cols + nx] = 1
            _draw_curved_stroke(
                buf,
                width,
                height,
                pts,
                c_rad,
                ink_rgb,
                _clamp(m_val * 1.25, 0.30, 0.86),
                dry=dry_amt * 0.35,
                seed=seed + 901 + contours_drawn,
            )
            contours_drawn += 1

    # Pass 4 — Video kinetic trails & audio synesthetic bands.
    cw, ch = width / cols, height / rows
    if media["kind"] == "video":
        for idx_t, tr in enumerate(media.get("motion_trails", [])):
            sx, sy = tr["x"] * width, tr["y"] * height
            ex, ey = sx + tr["dx"] * width * 1.4, sy + tr["dy"] * height * 1.4
            mx = (sx + ex) * 0.5 - (ey - sy) * 0.14
            my = (sy + ey) * 0.5 + (ex - sx) * 0.14
            _draw_curved_stroke(
                buf,
                width,
                height,
                [(sx, sy), (mx, my), (ex, ey)],
                max(0.8, 0.7 + tr["energy"] * 1.1),
                accent_rgb,
                0.42 + tr["energy"] * 0.45,
                seed=seed + 1400 + idx_t,
            )
    elif media["kind"] == "audio":
        bands = media["bands"]
        win_n = media["windows"]
        for i in range(win_n):
            if bands["rms"][i] < 0.08:
                continue
            x = width * (0.08 + 0.84 * i / max(1, win_n - 1))
            if bands["low"][i] > 0.14:
                _draw_dab(buf, width, height, x, height * 0.78, cw * 2.2, ch * 2.0, 0.0, ink_rgb, 0.28 + bands["low"][i] * 0.36, seed=seed + i)
            if bands["mid"][i] > 0.12:
                y = height * (0.48 + 0.08 * math.sin(i * 0.42 + edition))
                _draw_dab(buf, width, height, x, y, cw * 2.6, ch * 1.1, 0.25, mid_rgb, 0.36 + bands["mid"][i] * 0.42, dry=dry_amt * 0.5, seed=seed + i)
            if bands["high"][i] > 0.15:
                _draw_seg(buf, width, height, x - 3, height * 0.2, x + 5, height * 0.14, accent_rgb, 0.48 + bands["high"][i] * 0.42, 1.1)

    # Pass 5 — Subtle paper tooth, charcoal dust, and matte surface grain.
    tooth_amp = 4.0 + 10.0 * rough_amt + 8.0 * smudge_amt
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


_MARKS_OPEN_RE = re.compile(r"""<g\b[^>]*\bid=(["'])your-marks\1[^>]*?(/)?>""", re.IGNORECASE | re.DOTALL)
_G_TAG_RE = re.compile(r"""<(/?)g\b[^>]*?(/)?>""", re.IGNORECASE | re.DOTALL)


def extract_your_marks_group(svg_text: str) -> str | None:
    """Return the exact raw `<g ... id="your-marks"...>...</g>` slice verbatim without XML re-serialization."""
    m = _MARKS_OPEN_RE.search(svg_text)
    if not m:
        return None
    if m.group(2) == "/":
        return svg_text[m.start() : m.end()]
    depth = 1
    pos = m.end()
    for tag in _G_TAG_RE.finditer(svg_text, pos):
        is_close = tag.group(1) == "/"
        is_self = tag.group(2) == "/"
        if is_close:
            depth -= 1
            if depth == 0:
                return svg_text[m.start() : tag.end()]
        elif not is_self:
            depth += 1
    raise ValueError('Unclosed <g id="your-marks"> group in existing_marks_svg')


def format_transfer_svg(
    result: dict[str, Any],
    work: dict[str, Any],
    *,
    existing_marks_svg: str | None = None,
) -> str:
    """Format transferred raster as SVG, preserving existing `<g id="your-marks">` children byte-identically."""
    w, h = result["width"], result["height"]
    uri = "data:image/png;base64," + base64.b64encode(result["png"]).decode("ascii")
    title = escape(f"{work['artist']} — {work['title']} ({work['year']}) · {result['media_kind']} transfer")
    if existing_marks_svg:
        extracted = extract_your_marks_group(existing_marks_svg)
        marks_layer = extracted if extracted is not None else f'<g id="your-marks">{existing_marks_svg}</g>'
    else:
        marks_layer = '<g id="your-marks"/>'
    return "\n".join([
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="{w}" height="{h}" role="img">',
        f"<title>{title}</title>",
        f'<g id="transferred-art"><image width="{w}" height="{h}" href="{uri}"/></g>',
        marks_layer,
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

    # Verify byte-identical <g id="your-marks"> preservation across background artist re-transfer.
    sample_marks = (
        '<g id="your-marks" data-owner="human">\n'
        '  <path d="M 11.3 24.7 L 19.8 22.1 L 28.4 26.9" fill="none" stroke="#182738" stroke-width="1.7"/>\n'
        '  <g id="sub-note"><polyline points="40,12 43,15 41,19" stroke="#b63b29"/></g>\n'
        "</g>"
    )
    svg_a = format_transfer_svg(r_i, chosen[0], existing_marks_svg=sample_marks)
    svg_b = format_transfer_svg(transfer_to_artist(img_m, chosen[1], width=96, height=104), chosen[1], existing_marks_svg=svg_a)
    assert extract_your_marks_group(svg_a) == sample_marks
    assert extract_your_marks_group(svg_b) == sample_marks

    # Verify adaptive aspect-ratio preservation for 3:2 and 2:3 inputs.
    for rw, rh in ((150, 100), (100, 150)):
        buf = bytes((180, 160, 140)) * (rw * rh)
        m = analyze_image_rgb(buf, rw, rh)
        assert abs((m["cols"] / m["rows"]) - (rw / rh)) < 0.03, (m["cols"], m["rows"], rw, rh)
        out = transfer_to_artist(m, chosen[1])
        assert abs((out["width"] / out["height"]) - (rw / rh)) < 0.03, (out["width"], out["height"], rw, rh)

    print(
        f"OK: media_transfer.py self-test passed (5 distinct masters, 3 modalities, "
        f"adaptive 3:2 & 2:3 aspect & SVG your-marks round-trip OK, Ma={aud_m['ma_ratio']:.2f}, motion={vid_m['stats']['motion_energy']:.2f})."
    )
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
    parser.add_argument("--preserve-marks", type=Path, help="Existing SVG whose <g id='your-marks'> layer is preserved byte-identically.")
    parser.add_argument("--width", type=int, default=None, help="Optional output width (preserves aspect ratio if omitted).")
    parser.add_argument("--height", type=int, default=None, help="Optional output height (preserves aspect ratio if omitted).")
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
        existing_svg = args.preserve_marks.read_text(encoding="utf-8") if args.preserve_marks else None
        out = format_transfer_svg(result, work, existing_marks_svg=existing_svg)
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
            "width": result["width"],
            "height": result["height"],
            "sha256": result["sha256"],
            "stats": result["media_stats"],
            "palette": result["style"]["palette"],
        }
        out = json.dumps(payload, indent=2, ensure_ascii=False)
        args.output.write_text(out, encoding="utf-8") if args.output else print(out)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
