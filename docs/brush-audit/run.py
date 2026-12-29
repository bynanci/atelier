"""Repeat the published brush study using only local public assets. Requires tests/requirements-browser.txt."""

import argparse
import csv
import hashlib
import json
from pathlib import Path

from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
STUDIO_SHA = "456b831ac6cca2c178cc9ba4b33fcd1140c8745c3ecd16f5a457d406b7b4b160"
DOUBLE = {"fan-kuan-travelers-1000", "ma-yuan-angler-1195", "xu-wei-miscellaneous-flowers-1575"}


def table(path, rows):
    with path.open("x", encoding="utf-8", newline="") as fp:
        writer = csv.DictWriter(fp, fieldnames=list(rows[0]), lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)


def export(page, work, out):
    page.evaluate("""id => AtelierReplay.open({
        zh: true, work: ATELIER_CANON.find(w => w.id === id)
    })""", work)
    page.locator(".ar-export summary").click()
    controls = page.locator(".ar-export select")
    if [s.input_value() for s in controls.all()] != ["mp4", "0", "0", "30"]:
        raise RuntimeError("Expected the canvas movie preset with native video encoding")
    for fps in ([30, 60] if work in DOUBLE else [30]):
        controls.last.select_option(str(fps))
        ref = page.evaluate("""([id, fps]) => AtelierExperiment.reference(
            ATELIER_CANON.find(w => w.id === id), fps)""", [work, fps])
        for ext in ("mp4", "webm"):
            folder = out / ext
            folder.mkdir(exist_ok=True)
            controls.first.select_option(ext)
            with page.expect_download(timeout=180000) as d:
                page.locator(".ar-export button").first.click()
            d.value.save_as(folder / f"{work}-{fps}.{ext}")
            (folder / f"{work}-{fps}.json").write_text(json.dumps(ref), encoding="utf-8")
    page.keyboard.press("Escape")
    page.locator(".ar-replay").wait_for(state="detached")


def main():
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument("studio", type=Path, help="atelier.html from the public v3.0.0 full kit")
    args.add_argument("out", type=Path, help="new output folder, e.g. dist/audit")
    args.add_argument("--movies", action="store_true", help="also export MP4 and WebM via the browser UI")
    args.add_argument("--only", help="one work id for a quick check")
    args = args.parse_args()
    if hashlib.sha256(args.studio.read_bytes()).hexdigest() != STUDIO_SHA:
        raise SystemExit("Expected the exact v3.0.0 release HTML. See README.md for the download.")
    args.out.mkdir(parents=True, exist_ok=False)
    with sync_playwright() as pw, pw.chromium.launch() as browser:
        page = browser.new_page(offline=True, reduced_motion="reduce", viewport={"width": 1300, "height": 960})
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("request", lambda r: errors.append(r.url) if r.url.startswith(("http:", "https:")) else None)
        page.goto(args.studio.resolve().as_uri())
        for script in ("contact.js", "measure.js"):
            page.add_script_tag(path=HERE / script)
        prompts = (HERE / "phrases.txt").read_text(encoding="utf-8").splitlines()
        controls = page.evaluate("s => AtelierExperiment.language(s)", prompts)
        table(args.out / "language.csv", controls)
        works = page.evaluate("ATELIER_CANON.map(w => w.id)")
        if len(set(works)) != 48 or len(works) != 48 or (args.only and args.only not in works):
            raise ValueError("Unexpected canon or unknown work")
        print("Chromium", browser.version, flush=True)
        rows = []
        for work in ([args.only] if args.only else works):
            print(work, flush=True)
            rows.extend(page.evaluate("""id => AtelierExperiment.measure(
                ATELIER_CANON.find(w => w.id === id))""", work))
            if args.movies:
                export(page, work, args.out)
            if errors:
                raise RuntimeError(errors)
        table(args.out / "strokes.csv", rows)


if __name__ == "__main__":
    main()
