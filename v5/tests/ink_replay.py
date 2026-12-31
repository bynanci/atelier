"""Embed four verified 60 fps films in a portable copy of the offline loupe.

The RGB movie is for viewing. The loupe still uses the measured luma planes,
not frames sought or resampled by the local browser.
"""
import argparse
import base64
import csv
import hashlib
import json
from pathlib import Path
import sys

from verify_ink_runs import REFERENCE, RUNS, filename

CLIPS = (
    ("auto", "vp9", "VP9 · Q0"),
    ("auto", "av1", "AV1 · Q14"),
    ("avc", "h264", "H.264 · 調整後"),
    ("detail", "h264", "H.264 · detail"),
)


def base64text(data):
    return base64.b64encode(data).decode("ascii")


def read_clip(root, study, folder, codec, label):
    table, _ = RUNS[folder]
    with (REFERENCE / (table + ".csv")).open(encoding="utf-8", newline="") as stream:
        rows = csv.DictReader(stream)
        (idx, row), = [(i, r) for i, r in enumerate(rows)
                       if r["work"] == study["id"] and r["fps"] == str(study["fps"])
                       and r["codec"] == codec and r["scale"] == "1"]
    path = root / folder / filename(row, idx)
    if path.stat().st_size != int(row["file_bytes"]):
        raise ValueError(f"Unexpected movie size in {path}")
    data = path.read_bytes()
    if hashlib.sha256(data).hexdigest() != row["sha256"]:
        raise ValueError(f"Unverified movie in {path}")
    return dict(label=label, media="video/" + row["container"], data=base64text(data),
                sha256=row["sha256"], frozen=int(row["frozen"]), active=int(row["active"]),
                longest=float(row["longest_ms"]), size=len(data))


def render(root):
    page = (REFERENCE / "lens.html").read_text(encoding="utf-8")
    study = json.loads(page.split('id="study">', 1)[1].split("</script>", 1)[0])
    clips = [read_clip(root, study, *entry) for entry in CLIPS]
    if [clips[i]["sha256"] for i in (3, 0, 2)] != study["sha256"]:
        raise ValueError("Movie sources differ from the loupe")
    start = study["points"][study["first"]]["pts"] / 1_000_000
    end = study["points"][study["last"]]
    area = {key: 100 * study[key] / (640 if key in ("left", "width") else 288)
            for key in ("left", "width", "top", "height")}
    model = dict(clips=clips, start=start, area=area, end=(end["pts"] + end["duration"]) / 1_000_000)
    payload = json.dumps(model, separators=(",", ":"), ensure_ascii=False, allow_nan=False)
    fragment = Path(__file__).with_suffix(".html.in").read_text(encoding="utf-8")
    fragment = fragment.replace("<!--movies-->", payload.replace("<", r"\u003c"))
    # Pin the additions without permitting arbitrary inline code or remote media.
    for tag in ("style", "script"):
        source = fragment.split("<" + tag + ">", 1)[1].split("</" + tag + ">", 1)[0]
        pin = base64text(hashlib.sha256(source.encode()).digest())
        directive = tag + "-src "
        page = page.replace(directive, f"{directive}'sha256-{pin}' ", 1)
    style, fragment = fragment.split("</style>", 1)
    page = page.replace("img-src data:;", "img-src data:; media-src blob:;", 1)
    page = page.replace("</style>", "</style>\n" + style + "</style>", 1)
    if page.count("</h1>") != 1 or "media-src blob:;" not in page:
        raise ValueError("Unexpected loupe template")
    return page.replace("</h1>", "</h1>" + fragment, 1).encode("utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("measurements", type=Path)
    parser.add_argument("--out", required=True, type=Path)
    args = parser.parse_args()
    try:
        html = render(args.measurements)
        with args.out.open("xb") as file:
            file.write(html)
        print("PASS 4 verified films and offline loupe", len(html), hashlib.sha256(html).hexdigest())
    except (OSError, ValueError, IndexError, KeyError, csv.Error) as error:
        sys.exit(f"FAIL {error}")
