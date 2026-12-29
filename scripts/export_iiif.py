#!/usr/bin/env python3
"""Make a local IIIF Presentation 3.0 folder. No network, publishing or inferred scans."""
from __future__ import annotations

import argparse
import json
import math
import re
import struct
import sys
import tempfile
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "skills/atelier/scripts"))
import chronicle  # noqa: E402

CONTEXT = "http://iiif.io/api/presentation/3/context.json"
MAX = 128 * 1024 * 1024
LAYERS = (("visible", "可見光", "Visible"), ("irr", "紅外線反射影像", "Infrared reflectography"),
          ("ma-xrf", "巨觀 X 射線螢光影像", "Macro X-ray fluorescence"))


def check(ok, name):
    if not ok:
        raise ValueError(f"Invalid IIIF {name}")


def base_url(value):
    """Identifiers only. No credentials, concealed fragments or external asset references."""
    check(isinstance(value, str) and len(value) <= 1024 and
          re.fullmatch(r"https?://[A-Za-z0-9.-]+(?::[0-9]+)?(?:/[A-Za-z0-9_.~-]+)*/?", value), "base URL")
    u = urlsplit(value)
    check(u.hostname and (u.scheme == "https" or u.hostname in ("localhost", "127.0.0.1"))
          and all(part not in (".", "..") for part in u.path.split("/")) and u.port != 0, "base URL")
    return value.rstrip("/")


def image_info(data):
    """Read raster dimensions only. Do not rescale scientific material or hand marks."""
    if data.startswith(b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR") and len(data) >= 33:
        w, h = struct.unpack_from(">II", data, 16)
        check(0 < w <= 65535 and 0 < h <= 65535 and b"IEND" in data[-12:], "PNG")
        return "png", "image/png", w, h
    if data.startswith(b"\xff\xd8\xff"):
        i = 2
        while i+8 < len(data) and data[i] == 255:
            while i < len(data) and data[i] == 255:
                i += 1
            check(i+8 <= len(data), "JPEG marker")
            tag = data[i]
            size = int.from_bytes(data[i+1:i+3], "big")
            check(size >= 2 and i+size+1 <= len(data), "JPEG segment")
            if tag in (192, 193, 194) and size >= 8:
                h, w = struct.unpack_from(">HH", data, i+4)
                check(w and h, "JPEG dimensions")
                return "jpg", "image/jpeg", w, h
            if tag in (0xda, 0xd9):
                break
            i += size+1
    raise ValueError("Use oriented, co-registered PNG or JPEG files")


def marks_svg(log, size):
    """Build inert SVG solely from validated numeric vertices and v1 hex colours."""
    header, rows, _ = chronicle.deserialize(log)
    w, h = size
    check((header["width"], header["height"]) == size, "hand layer dimensions")
    parts = [f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}">',
             '<g id="your-marks" fill="none" stroke-linecap="round" stroke-linejoin="round">']
    for row in rows:
        if row["origin"] != "human_marks":
            continue
        ink, radius = row["pigment"]["a"], row["radius_100"] / 100
        points = [str(x)+","+str(y) for x, y, *_ in row["samples"]]
        x, y = row["samples"][0][:2]
        if header["track"] == "studio" or len(set(points)) == 1:
            parts.append(f'<circle cx="{x}" cy="{y}" r="{radius}" fill="{ink}"/>')
        if len(points) > 1:
            line = " ".join(points)
            parts.append(f'<polyline points="{line}" stroke="{ink}" stroke-width="{2*radius}"/>')
    check(len(parts) > 2, "no recorded human marks")
    return ("\n".join(parts) + "\n</g>\n</svg>\n").encode("ascii")


def label(tw, en):
    return {"zh-Hant": [tw], "en": [en]}


def value(text):
    check(isinstance(text, str) and 0 < len(text.strip()) <= 250 and not re.search(r"[<>\x00-\x1f]", text),
          "plain text")
    return text.strip()


def seconds(number):
    n = float(number)
    check(math.isfinite(n) and 0 <= n <= 86400 and round(n, 6) == n, "seconds")
    return n


def build(base, images, *, title="Atelier", hand=None, film=None, segments=()):
    """images map the explicit layer names to bytes. film is (bytes, w, h, duration)."""
    base = base_url(base)
    check(images.keys() <= {r[0] for r in LAYERS} and
          (not (images or hand is not None) or "visible" in images), "missing visible layer")
    manifest = {"@context": CONTEXT, "id": base+"/manifest.json", "type": "Manifest",
                "label": {"none": [value(title)]}, "items": []}
    files = {}

    def add_canvas(key, caption, w, h, body):
        cid = f"{base}/canvas/{key}"
        paint = dict(id=cid+"/paint", type="Annotation", motivation="painting", body=body, target=cid)
        canvas = dict(id=cid, type="Canvas", width=w, height=h, label=caption,
                      items=[dict(id=cid+"/page", type="AnnotationPage", items=[paint])])
        manifest["items"].append(canvas)
        return canvas

    if images:
        options, size = [], None
        for key, tw, en in LAYERS:
            if key not in images:
                continue
            ext, mime, w, h = image_info(images[key])
            check(size is None or (w, h) == size, "unaligned layers")
            size = (w, h)
            name = f"{key}.{ext}"
            files[name] = images[key]
            options.append(dict(id=f"{base}/{name}", type="Image", format=mime, width=w, height=h, label=label(tw,en)))
        if hand is not None:
            files["marks.svg"] = marks_svg(hand, size)
            options.append(dict(id=base+"/marks.svg", type="Image", format="image/svg+xml", width=size[0],
                                height=size[1], label=label("手繪層", "Hand marks only")))
        body = dict(type="Choice", items=options) if len(options) > 1 else options[0]
        add_canvas("sheet", label("畫面", "Sheet"), *size, body)

    check(film is not None or not segments, "time fragments require a film")
    if film is not None:
        data, w, h, length = film
        duration = seconds(length)
        check(duration and all(type(v) is int and 0 < v <= 16384 for v in (w, h)), "video dimensions or duration")
        ext = "webm" if data.startswith(b"\x1aE\xdf\xa3") else "mp4" if data[4:8] == b"ftyp" else None
        check(ext, "MP4 or WebM")
        files[f"film.{ext}"] = data
        movie = dict(id=f"{base}/film.{ext}", type="Video", format="video/"+ext, duration=duration, width=w, height=h)
        video = add_canvas("film", label("作畫歷程", "Process"), w, h, movie)
        video["duration"] = duration
        notes = []
        for i, (start, end, caption) in enumerate(segments or [(0,duration,"Atelier")]):
            lo, hi = seconds(start), seconds(end)
            check(lo < hi <= duration, "time range")
            stamp = lambda v: f"{v:.6f}".rstrip("0").rstrip(".")
            notes.append(dict(id=f"{base}/annotation/segment-{i+1}", type="Annotation", motivation="commenting",
                              body=dict(type="TextualBody", format="text/plain", value=value(caption)),
                              target=f"{video['id']}#t={stamp(lo)},{stamp(hi)}"))
        video["annotations"] = [dict(id=video["id"]+"/notes", type="AnnotationPage", items=notes)]
    check(manifest["items"], "no supplied image or film")
    files["manifest.json"] = (json.dumps(manifest, indent=2, ensure_ascii=False, allow_nan=False)+"\n").encode()
    return files


def read(path):
    check(path.is_file() and 0 < path.stat().st_size <= MAX, "local media, up to 128 MiB per file")
    return path.read_bytes()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path, help="new output directory")
    parser.add_argument("--base", required=True, help="absolute HTTPS identifier prefix, or loopback HTTP")
    parser.add_argument("--title", default="Atelier")
    for name, _, description in LAYERS:
        parser.add_argument("--"+name, type=Path, help=description + " local PNG or JPEG")
    parser.add_argument("--include-hand", type=Path, help="explicitly export hand coordinates from this v1 log")
    parser.add_argument("--video", nargs=4, metavar=("PATH","WIDTH","HEIGHT","SECONDS"),
                        help="local MP4 or WebM, actual dimensions and duration")
    parser.add_argument("--segment", action="append", nargs=3, default=[], metavar=("START","END","LABEL"))
    args = parser.parse_args()
    try:
        dest = args.directory
        check(not dest.exists() and not dest.is_symlink(), "destination already exists")
        images = {k: read(p) for k, p in (("visible",args.visible), ("irr",args.irr), ("ma-xrf",args.ma_xrf)) if p}
        film = None
        if args.video:
            path, w, h, duration = args.video
            film = (read(Path(path)), int(w), int(h), duration)
        result = build(args.base, images, title=args.title, hand=read(args.include_hand) if args.include_hand else None,
                       film=film, segments=args.segment)
        with tempfile.TemporaryDirectory(dir=dest.parent) as tmp:
            out = Path(tmp) / "output"
            out.mkdir()
            for name, data in result.items():
                (out / name).write_bytes(data)
            out.rename(dest)
        print(f"OK  {len(result)} local files. Media and metadata copied as supplied. No upload.")
    except (OSError, KeyError, TypeError, ValueError, OverflowError, RecursionError) as exc:
        parser.error(str(exc))


if __name__ == "__main__":
    main()
