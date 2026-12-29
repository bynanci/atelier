"""Render three silent studies from the local Studio with Playwright and FFmpeg."""

import argparse
import base64
import math
import subprocess
from pathlib import Path

from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
FPS = 50


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path, help="a new directory")
    parser.add_argument("--stills", action="store_true", help="just render the three posters")
    args = parser.parse_args()
    args.output.mkdir(parents=True)
    studio = ROOT / "dist/atelier.html"
    if not studio.exists():
        studio = ROOT / "atelier.html"
    with sync_playwright() as pw, pw.chromium.launch() as browser:
        page = browser.new_page(offline=True, locale="zh-TW", reduced_motion="reduce")
        page.goto(studio.as_uri())
        lengths = page.evaluate((HERE / "film.js").read_text(encoding="utf-8"))

        def frame(ms, scene):
            return base64.b64decode(page.evaluate("([ms, i]) => renderSheet(ms, i)", [ms, scene]))

        print("Brush clocks (ms)", lengths, flush=True)
        for i, length in enumerate(lengths):
            (args.output / f"paper-{i + 1}.png").write_bytes(frame(length + 500, i))
        if args.stills:
            return
        with subprocess.Popen([
            "ffmpeg", "-v", "error", "-nostdin", "-f", "image2pipe", "-framerate", str(FPS),
            "-vcodec", "png", "-i", "-", "-an", "-c:v", "libx264", "-threads", "3",
            "-pix_fmt", "yuv420p", "-preset", "fast", "-crf", "14", "-movflags", "+faststart",
            str(args.output / "paper.mp4"),
        ], stdin=subprocess.PIPE) as proc:
            with proc.stdin:
                for i, length in enumerate(lengths):
                    print("Rendering", i + 1, flush=True)
                    for j in range(math.ceil((length + 1900) * FPS / 1000)):
                        proc.stdin.write(frame(1000 * j / FPS, i))
            if proc.wait():
                raise SystemExit("Could not encode paper.mp4")


if __name__ == "__main__":
    main()
