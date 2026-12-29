"""Optional FFmpeg check of real UI downloads. Keep the movies outside the repository."""

import argparse
import csv
import itertools
import json
import subprocess
from pathlib import Path


def decode(path, fps, count):
    probe = json.loads(subprocess.check_output([
        "ffprobe", "-v", "error", "-show_entries",
        "stream=codec_name,width,height:frame=best_effort_timestamp_time", "-of", "json", str(path),
    ]))
    stream, = probe["streams"]
    times = [float(r["best_effort_timestamp_time"]) for r in probe["frames"]]
    if len(times) != count or (stream["width"], stream["height"]) != (640, 288):
        raise ValueError(f"Unexpected video size or frame count in {path}")
    drift = max(abs(t * 1000 - i * 1000 / fps) for i, t in enumerate(times))
    if drift > 1.01:
        raise ValueError(f"Unexpected presentation timestamp in {path} (drift {drift} ms)")
    static = []
    with subprocess.Popen([
        "ffmpeg", "-v", "error", "-xerror", "-nostdin", "-threads", "2", "-i", str(path),
        "-fps_mode", "passthrough", "-pix_fmt", "gray", "-f", "rawvideo", "-",
    ], stdout=subprocess.PIPE) as ff:
        previous = None
        for _ in times:
            pixels = ff.stdout.read(640 * 288)
            if len(pixels) != 640 * 288:
                raise ValueError(f"Truncated frame in {path}")
            static.append(pixels == previous)
            previous = pixels
        if ff.stdout.read(1):
            raise ValueError(f"Extra frame in {path}")
    if ff.returncode:
        raise RuntimeError(f"FFmpeg failed for {path}")
    return stream["codec_name"], round(drift, 3), static


def summarize(root):
    seen = set()
    for meta in sorted(root.glob("*.json")):
        if meta.name.endswith(".decoded.json"):
            continue
        data = json.loads(meta.read_text(encoding="utf-8"))
        fps = data["fps"]
        movie, = [p for ext in (".mp4", ".webm") if (p := meta.with_suffix(ext)).is_file()]
        key = (data["id"], fps)
        if key in seen or len(data["stats"]) != data["count"]:
            raise ValueError(f"Duplicate or incomplete measurement in {meta}")
        seen.add(key)
        codec, drift, static = decode(movie, fps, data["count"])
        for stage, (start, end) in enumerate(data["stages"]):
            # Use original frame indices for both images. Never count the pause after a pass.
            ix = [i for i in range(1, len(static)) if start <= i * 1000 / fps < end]
            # Negative control. Exclude the first 100 ms of each wait and the final still.
            rest = [i for i, (s, t, *_) in enumerate(data["stats"]) if s == stage and t >= end + 100]
            if any(data["stats"][i][2] for i in rest):
                raise ValueError(f"Source changed during pause in {meta}")
            held = [static[i] for i in ix]
            longest = max((len(list(g)) for k, g in itertools.groupby(held) if k), default=0)
            yield dict(work=data["id"], fps=fps, codec=codec, stage=stage, intervals=len(ix),
                       source_still=sum(data["stats"][i][2] == 0 for i in ix),
                       decoded_still=sum(held), longest_run=longest,
                       newly_still=sum(static[i] and data["stats"][i][2] != 0 for i in ix),
                       rest_intervals=len(rest), rest_changed=sum(not static[i] for i in rest),
                       max_pts_error_ms=drift, file_bytes=movie.stat().st_size)
    if not seen:
        raise ValueError(f"No exported movie metadata under {root}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument("folders", type=Path, nargs="+")
    args = parser.parse_args()
    rows = sorted((r for d in args.folders for r in summarize(d)),
                  key=lambda r: (r["work"], r["fps"], r["codec"], r["stage"]))
    with args.output.open("x", newline="", encoding="utf-8") as fp:
        table = csv.DictWriter(fp, fieldnames=list(rows[0]), lineterminator="\n")
        table.writeheader()
        table.writerows(rows)
    print(f"{len(rows)} measured passes written to {args.output}")


if __name__ == "__main__":
    main()
