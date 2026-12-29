"""Inspect the longest held tip in the 60 fps Ma Yuan control against actual PNGs."""

import argparse
import csv
import json
import re
import shutil
import subprocess
import zipfile
from base64 import b64encode
from pathlib import Path

from playwright.sync_api import sync_playwright
from video_probe import ENCODE, ROOT, WORKS, crop, measure

HERE = Path(__file__).resolve().parent
FPS, WORK = 60, WORKS[1]
PATTERN = "frame-%06d.png"


def export_frames(out):
    errors = []
    with (
        sync_playwright() as pw,
        pw.chromium.launch(executable_path=shutil.which("google-chrome")) as browser,
    ):
        page = browser.new_page(offline=True)
        page.route(re.compile("^https?://"), lambda r: (errors.append(r.request.url), r.abort()))
        page.on("pageerror", lambda e: errors.append(str(e)))
        studio = ROOT / "dist/atelier.html"
        page.goto((studio if studio.exists() else ROOT / "atelier.html").as_uri())
        with page.expect_download(timeout=240000) as d:
            ref = page.evaluate(ENCODE, [WORK, FPS, "zip", 1])
        if errors:
            raise RuntimeError(errors)
        with zipfile.ZipFile(d.value.path()) as z:
            rows = ref["rows"]
            names = [PATTERN % (i + 1) for i in range(len(rows))]
            if z.namelist() != names:
                raise ValueError("Incomplete PNG sequence")
            for name in names:
                (out / name).write_bytes(z.read(name))
        return rows, browser.version


def audit(directory, rows, chromium):
    with (directory / "video.csv").open(encoding="utf-8", newline="") as f:
        records = [
            r for r in csv.DictReader(f) if (r["work"], r["fps"], r["scale"]) == (WORK, str(FPS), "1")
        ]
    pairs, scores = {}, {}
    for fmt, codec in (("mp4", "h264"), ("webm", "vp9")):
        (record,) = [r for r in records if r["container"] == fmt]
        path = directory / f"{WORK}-{FPS}-1x.{fmt}"
        tips = {}

        def save(i, before, after, target=tips):
            target[i] = before, after

        result = measure(path, FPS, rows, save)
        if (
            result["codec"] != codec
            or chromium != record["chromium"]
            or any(str(v) != record[k] for k, v in result.items())
        ):
            raise ValueError(f"{fmt} does not match the recorded run, decoder or browser")
        scores[fmt] = result
        pairs[fmt] = tips
    # Tie break by earliest run. Each comparison uses the current tip for both frames.
    run, longest = [], []
    for i, row in enumerate(rows):
        if row["change"] and pairs["mp4"][i][0] == pairs["mp4"][i][1]:
            run.append(i)
            if len(run) > len(longest):
                longest = run.copy()
        else:
            run = []
    if not longest or round(len(longest) * 1000 / FPS, 2) != scores["mp4"]["longest_ms"]:
        raise ValueError("No matching freeze in this recording")
    return pairs, scores, longest


def lossless(out, rows, indices):
    # Keep the RGB triplets. A lossless encode after conversion to YUV 4:2:0
    # cannot test whether the original colours survived.
    run = ["ffmpeg", "-v", "error", "-xerror", "-nostdin", "-threads", "2"]
    sequence = ["-framerate", str(FPS), "-start_number", "1", "-i", str(out / PATTERN)]
    movie = out / "ma-yuan-rgb.mkv"
    subprocess.run(
        run
        + sequence
        + [
            "-c:v",
            "libx264rgb",
            "-crf",
            "0",
            "-preset",
            "veryfast",
            "-pix_fmt",
            "rgb24",
            "-threads",
            "2",
            "-n",
            str(movie),
        ],
        check=True,
    )
    info = json.loads(
        subprocess.check_output(
            [
                "ffprobe",
                "-v",
                "error",
                "-show_entries",
                "frame=best_effort_timestamp_time",
                "-of",
                "json",
                str(movie),
            ]
        )
    )
    if len(info["frames"]) != len(rows) or any(
        abs(float(f["best_effort_timestamp_time"]) - i / FPS) > 0.00101
        for i, f in enumerate(info["frames"])
    ):
        raise ValueError("Lossless timestamps drifted")

    def rgb_frames(source):
        return subprocess.Popen(
            run
            + source
            + ["-fps_mode", "passthrough", "-pix_fmt", "rgb24", "-threads", "2", "-f", "rawvideo", "-"],
            stdout=subprocess.PIPE,
        )

    def luminance(rgb, x, y):
        channels = [crop(rgb[k::3], x, y) for k in range(3)]
        return bytes((77 * r + 150 * g + 29 * b + 128) >> 8 for r, g, b in zip(*channels, strict=True))

    pairs, prev = {}, None
    size = 640 * 288 * 3
    with rgb_frames(sequence) as source, rgb_frames(["-i", str(movie)]) as check:
        for i, row in enumerate(rows):
            frame = source.stdout.read(size)
            if len(frame) != size or frame != check.stdout.read(size):
                raise ValueError(f"RGB mismatch in frame {i + 1}")
            if i in indices:
                a, b = (luminance(rgb, row["x"], row["y"]) for rgb in (prev, frame))
                if sum(abs(x - y) for x, y in zip(a, b, strict=True)) != row["change"]:
                    raise ValueError("PNG crop does not match the canvas")
                pairs[i] = a, b
            prev = frame
        for proc in (source, check):
            if proc.stdout.read(1) or proc.wait():
                raise ValueError("Unexpected RGB decoder output")
    return pairs


def build(directory, out, rows, chromium):
    pairs, scores, indices = audit(directory, rows, chromium)
    pairs["png"] = lossless(out, rows, indices)
    data = {"fps": FPS, "scores": scores, "steps": []}
    for i in indices:
        fields = {k: [b64encode(v).decode("ascii") for v in p[i]] for k, p in pairs.items()}
        data["steps"].append(dict(i=i, x=rows[i]["x"], y=rows[i]["y"], **fields))
    template = (HERE / "lens.html").read_text(encoding="utf-8")
    marker = '<script type="application/json" id="study">'
    if template.count(marker) != 1:
        raise ValueError("Missing data placeholder")
    before, _, tail = template.partition(marker)
    payload = json.dumps(data, separators=(",", ":"), allow_nan=False).replace("<", "\\u003c")
    page = before + marker + payload + "</script>" + tail.split("</script>", 1)[1]
    (out / "lens.html").write_text(page, encoding="utf-8")
    print(
        f"{len(rows)} matching RGB frames, {len(indices)} held tip transitions at {indices[0]}–{indices[-1]}"
    )


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("videos", type=Path, help="full video_probe.py output from this browser")
    ap.add_argument("output", type=Path, help="new directory for PNGs, RGB clip and offline page")
    args = ap.parse_args()
    args.output.mkdir(parents=True)
    build(args.videos, args.output, *export_frames(args.output))
