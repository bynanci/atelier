"""Atelier v1 stroke log. See schemas/chronicle.schema.json and gallery/chronicle.js.

Canonical JSON Lines use only ASCII strings and integers. Sample tuples are
(x, y, elapsed_ms, pressure_1024, tilt_x_degrees, tilt_y_degrees). Off-grid
coordinates take a binary64 escape so an actual mark never gets snapped.
"""
from __future__ import annotations

import base64
import hashlib
import json
import math
import re
import struct
from pathlib import Path

SCHEMA = "atelier.chronicle/v1"
STAGES = ("ground", "underdrawing", "structure", "wash_glaze", "impasto_accent", "human_marks")
MAX_BYTES = 12 * 1024 * 1024
MAX_POINTS = 250_000
MAX_STROKES = 10_000
MAX_MS = 2_147_483_647
# One support, three searching strands, nine body strands, wash, five returns.
STUDY = ((0, 2),) + ((1, 16),) * 3 + ((2, 72),) * 9 + ((3, 2),) + ((4, 32),) * 5


def _check(ok: bool, field: str) -> None:
    if not ok:
        raise ValueError("Invalid chronicle " + field)


def _keys(obj, names: str) -> None:
    _check(type(obj) is dict and obj.keys() == set(names.split()), names)


def _int(n, low: int, high: int) -> bool:
    return type(n) is int and low <= n <= high


def _hex(s) -> bool:
    return isinstance(s, str) and re.fullmatch(r"#[0-9A-F]{6}", s) is not None


def _b64(data) -> str:
    return base64.b64encode(data).decode("ascii")


def _binary(text, limit) -> bytes:
    _check(isinstance(text, str) and 0 < len(text) <= 4 * ((limit + 2) // 3), "payload size")
    raw = base64.b64decode(text, validate=True)
    _check(_b64(raw) == text, "base64")
    return raw


def _point(row, last: int) -> None:
    _check(len(row) == 6 and all(type(v) in (float, int) and -32768 <= v <= 32768 for v in row[:2])
           and _int(row[2], last, MAX_MS) and _int(row[3], 0, 1024)
           and _int(row[4], -90, 90) and _int(row[5], -90, 90), "sample")


# 0xc3 cannot begin the plain codec. It sets both the delta and absolute
# bits for the same coordinate. See gallery/chronicle.js for the JS twin.
_ADAPTIVE = 0xC3
_MAX_INDEX = 1 << 24


def _coordinate_grid(samples, i):
    """Recover a repeated coordinate transform without recording screen geometry."""
    values = [row[i] for row in samples]
    wide = sum(not float(v * 256).is_integer() for v in values)
    if wide < 8 or wide * 2 < len(values):
        return None
    anchor, lo = min(values, key=abs), min(values)
    span = max(values) - lo
    if not span:
        return (anchor, 0.0)
    # A rough common divisor is enough. All predictions must be corrected
    # to the original binary64 value or fall back to an absolute literal.
    epsilon, divisor = max(1e-12, span * 1e-10), span
    for value in values:
        gap = value - lo
        if abs(gap - math.floor(gap / divisor + 0.5) * divisor) <= epsilon:
            continue
        while gap > epsilon:
            if gap < span / _MAX_INDEX - epsilon:
                return None
            divisor, gap = gap, abs(divisor - math.floor(divisor / gap + 0.5) * gap)
        divisor = span / math.floor(span / divisor + 0.5)
    count = math.floor(span / divisor + 0.5)
    return (anchor, span / count) if 1 <= count <= _MAX_INDEX else None


def _ordinal(value):
    return struct.unpack("<Q", struct.pack("<d", value))[0]


def _predict(grid, value):
    anchor, unit = grid
    index = math.floor((value - anchor) / unit + 0.5) if unit else 0
    residual = _ordinal(value) - _ordinal(anchor + index * unit)
    if abs(index) <= _MAX_INDEX and -4 <= residual <= 3:
        return 8 * index + residual
    return None


def _restore(grid, value):
    anchor, unit = grid
    index = (value + 4) // 8
    _check(abs(index) <= _MAX_INDEX, "coordinate index")
    bits = _ordinal(anchor + index * unit) + value - 8 * index
    _check(0 <= bits < 1 << 64, "coordinate residual")
    return struct.unpack("<d", struct.pack("<Q", bits))[0]


def encode_points(samples: list) -> str:
    """Six constant-velocity predictors. A smaller adaptive encoding wins strictly."""
    _check(1 <= len(samples) <= MAX_POINTS, "sample count")
    plain = _pack(samples, [None, None])
    if len(samples) >= 8:
        grids = [_coordinate_grid(samples, i) for i in (0, 1)]
        if any(grids):
            compact = _pack(samples, grids)
            if len(compact) < len(plain):
                return _b64(compact)
    return _b64(plain)


def _pack(samples, grids):
    pos, step, out = [0] * 6, [0] * 6, bytearray()
    if any(grids):
        out.extend((_ADAPTIVE, int(bool(grids[0])) + 2 * int(bool(grids[1]))))
        for grid in grids:
            if grid:
                out.extend(struct.pack("<dd", *grid))
    for row in samples:
        _point(row, pos[2])
        mask = len(out)
        out.append(0)
        for i, value in enumerate(row):
            if i < 2:
                if grids[i]:
                    value = _predict(grids[i], value)
                else:
                    value = int(value * 256) if value * 256 == int(value * 256) else None
                if value is None:
                    out[mask] |= 64 << i
                    out.extend(struct.pack("<d", row[i]))
                    pos[i] = step[i] = 0
                    continue
            diff = value - pos[i]
            error = diff - step[i]
            pos[i], step[i] = value, diff
            if error:
                out[mask] |= 1 << i
                n = 2 * error if error > 0 else -2 * error - 1
                while n >= 128:
                    out.append((n & 127) | 128)
                    n >>= 7
                out.append(n)
    return out


def decode_points(points: str, n: int) -> list:
    _check(_int(n, 1, MAX_POINTS), "sample count")
    data = _binary(points, n * 37)
    pos, step, rows, j = [0] * 6, [0] * 6, [], 0
    grids = [None, None]
    if data[0] == _ADAPTIVE:
        _check(n >= 8 and len(data) >= 2 and data[1] in (1, 2, 3), "coordinate grid")
        j = 2
        for i in (0, 1):
            if data[1] & (1 << i):
                _check(j + 16 <= len(data), "truncated grid")
                anchor, unit = struct.unpack_from("<dd", data, j)
                _check(abs(anchor) <= 32768 and 0 <= unit <= 65536, "coordinate grid")
                grids[i] = (anchor, unit)
                j += 16
    for _ in range(n):
        _check(j < len(data), "truncated sample")
        mask = data[j]
        j += 1
        row = []
        for i in range(6):
            if mask & (64 << i):
                _check(j + 8 <= len(data), "truncated coordinate")
                row.append(struct.unpack_from("<d", data, j)[0])
                j += 8
                pos[i] = step[i] = 0
                continue
            if mask & (1 << i):
                v = shift = 0
                while True:
                    _check(j < len(data) and shift <= 28, "delta")
                    byte = data[j]
                    j += 1
                    v |= (byte & 127) << shift
                    if byte < 128:
                        break
                    shift += 7
                step[i] += -(v // 2) - 1 if v & 1 else v // 2
            pos[i] += step[i]
            if i < 2 and grids[i]:
                row.append(_restore(grids[i], pos[i]))
            elif i < 2:
                row.append(pos[i] / 256 if pos[i] % 256 else pos[i] // 256)
            else:
                row.append(pos[i])
        _point(row, rows[-1][2] if rows else 0)
        rows.append(row)
    _check(j == len(data) and encode_points(rows) == points, "non-canonical samples")
    return rows


def _header(h: dict) -> None:
    _keys(h, "schema kind track work edition width height paper surface")
    _check(h["kind"] == "header" and h["schema"] == SCHEMA and _hex(h["paper"])
           and all(_int(h[k], 1, 4096) for k in ("width", "height"))
           and _int(h["edition"], 0, 9999), "header")
    s = h["surface"]
    if h["track"] == "studio":
        _check(s is None and h["work"] is None and h["edition"] == 0, "studio")
        return
    _check(h["track"] in ("western", "east_asian") and isinstance(h["work"], str)
           and re.fullmatch("[a-z0-9-]{1,96}", h["work"]) and (h["width"], h["height"]) == (640, 288),
           "study")
    _keys(s, "grain_milli dry smudge rough glaze seed wash wash_box")
    _check(all(_int(s[k], 0, 255) for k in ("dry", "smudge", "rough", "glaze"))
           and _int(s["grain_milli"], 0, 1000) and _int(s["seed"], 0, 10_999_999)
           and type(s["wash_box"]) is list and len(s["wash_box"]) == 4
           and all(_int(v, 1, 768) for v in s["wash_box"])
           and len(_binary(s["wash"], 1024)) == 1024, "surface")


def _stroke(s, index, end, study):
    _keys(s, "kind stage origin t_ms pause_before_ms pigment radius_100 samples")
    _check(s["kind"] == "stroke" and _int(s["t_ms"], end, MAX_MS)
           and _int(s["pause_before_ms"], 0, MAX_MS) and s["pause_before_ms"] == s["t_ms"] - end,
           "time")
    pg, rows = s["pigment"], s["samples"]
    _keys(pg, "a b ratio")
    _check(_hex(pg["a"]) and _hex(pg["b"]) and _int(pg["ratio"], 0, 1000)
           and _int(s["radius_100"], 1, 600) and rows and rows[0][2] == 0, "recipe")
    if study and index < len(STUDY):
        stage, count = STUDY[index]
        _check(s["origin"] == "simulated_study" and s["stage"] == STAGES[stage] and len(rows) == count
               and all(_int(p[0], -768, 768) and _int(p[1], -768, 768) and p[3] <= 255 for p in rows)
               and all(abs(p[k] - q[k]) <= 96 for p, q in zip(rows, rows[1:]) for k in (0, 1) if stage in (1, 2, 4)),
               "simulated study")
    else:
        _check(s["origin"] == s["stage"] == "human_marks" and pg == pigment(pg["a"])
               and s["radius_100"] == (150 if study else 300), "human marks")
    _check(s["t_ms"] + rows[-1][2] <= MAX_MS, "duration")
    return s["t_ms"] + rows[-1][2]


def _line(value) -> bytes:
    return (json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False) + "\n").encode("ascii")


def serialize(header: dict, strokes: list) -> bytes:
    _header(header)
    study = header["track"] != "studio"
    _check((len(STUDY) if study else 1) <= len(strokes) <= MAX_STROKES, "stroke count")
    end = count = 0
    lines = [_line(header)]
    for i, s in enumerate(strokes):
        rows = s["samples"]
        count += len(rows)
        _check(count <= MAX_POINTS, "point budget")
        blob = encode_points(rows)
        end = _stroke(s, i, end, study)
        record = dict(s, points=blob, n=len(rows))
        del record["samples"]
        lines.append(_line(record))
    if study:
        # All strands sharing one max-coverage plane have a common ink and
        # radius. Reject plausible-looking recipes the renderer cannot honor.
        body, tip = strokes[4]["radius_100"], strokes[14]["radius_100"]
        paper, ink, accent = header["paper"], strokes[1]["pigment"]["a"], strokes[14]["pigment"]["a"]
        colors = [pigment(paper), pigment(ink), pigment(ink), pigment(paper, accent, 720), pigment(accent)]
        radii = [100, max(85, (body + 1) // 2), body, 600, tip]
        for s, (stage, _) in zip(strokes, STUDY):
            _check(s["pigment"] == colors[stage] and s["radius_100"] == radii[stage], "study plane")
    digest = bytes(32)
    for line in lines:
        digest = hashlib.sha256(digest + line).digest()
    lines.append(_line({"kind": "seal", "count": len(strokes), "sha256": digest.hex()}))
    data = b"".join(lines)
    _check(len(data) <= MAX_BYTES, "byte budget")
    return data


def deserialize(data: bytes, expected_root: str | None = None) -> tuple[dict, list, str]:
    """Fail closed on edits, alternate encodings and missing or reordered records."""
    _check(type(data) is bytes and 0 < len(data) <= MAX_BYTES and data.endswith(b"\n")
           and 3 <= data.count(b"\n") <= MAX_STROKES + 2, "size")
    lines = data[:-1].split(b"\n")
    header = json.loads(lines[0].decode("ascii"))
    _header(header)
    strokes, count = [], 0
    for line in lines[1:-1]:
        s = json.loads(line.decode("ascii"))
        _keys(s, "kind stage origin t_ms pause_before_ms pigment radius_100 points n")
        n = s.pop("n")
        _check(_int(n, 1, MAX_POINTS - count), "point budget")
        count += n
        s["samples"] = decode_points(s.pop("points"), n)
        strokes.append(s)
    _check(serialize(header, strokes) == data, "chain or non-canonical JSONL")
    root = json.loads(lines[-1])["sha256"]
    _check(expected_root is None or root == expected_root, "external root")
    return header, strokes, root


def pigment(a: str, b: str | None = None, ratio: int = 0) -> dict:
    return {"a": a.upper(), "b": (b or a).upper(), "ratio": ratio}


def study(item: dict, packet: dict, edition: int = 0) -> tuple[dict, list]:
    """A pedagogical clock for the actual public bristles. No inferred human strokes."""
    p, strokes = packet, []
    paper, _, ink, accent = p["colors"]
    surface = {k: p[k] for k in ("dry", "smudge", "rough", "glaze", "seed")}
    surface.update(grain_milli=round(p["grain"] * 1000), wash=_b64(bytes(p["wash"])), wash_box=p["washBox"])
    header = dict(schema=SCHEMA, kind="header", track=item["region"], work=item["id"], edition=edition,
                  width=640, height=288, paper=paper.upper(), surface=surface)
    end = 0

    def add(stage, line, radius, recipe, pause):
        nonlocal end
        rows, elapsed = [], 0
        for i in range(0, len(line), 3):
            x, y, alpha = line[i:i+3]
            if i:
                # Wait longer at tight returns and at changes of load.
                turn = i >= 6 and ((x - line[i-3]) * (line[i-3] - line[i-6])
                                   + (y - line[i-2]) * (line[i-2] - line[i-5]) <= 0)
                elapsed += 540 if stage in (0, 3) else 8 + abs(alpha - line[i-1]) // 8 + (32 if turn else 0)
            rows.append([x, y, elapsed, alpha, 0, 0])
        end += pause
        strokes.append(dict(kind="stroke", stage=STAGES[stage], origin="simulated_study", t_ms=end,
                            pause_before_ms=pause, radius_100=radius, pigment=recipe, samples=rows))
        end += elapsed

    add(0, [0, 144, 255, 576, 144, 255], 100, pigment(paper), 0)
    r, tip = (round(v * 100) for v in p["radii"])
    for i, line in enumerate(p["ghost"]):
        add(1, line, max(85, (r + 1) // 2), pigment(ink), 680 if not i else 120)
    for i, line in enumerate(p["broad"]):
        add(2, line, r, pigment(ink), 920 if not i else 160)
    x, y, rx, _ = p["washBox"]
    add(3, [x-rx, y, 190, x+rx, y, 190], 600, pigment(paper, accent, 720), 1200)
    for i, line in enumerate(p["fine"]):
        add(4, line, tip, pigment(accent), 1150 if not i else 230)
    return header, strokes


def read_log(path: Path, expected_root: str | None = None) -> tuple[dict, list, str]:
    with path.open("rb") as stream:
        data = stream.read(MAX_BYTES + 1)
    try:
        return deserialize(data, expected_root)
    except (ValueError, RecursionError, OverflowError) as exc:
        raise ValueError("Chronicle verification failed. Check the schema, timing and SHA-256 chain.") from exc
