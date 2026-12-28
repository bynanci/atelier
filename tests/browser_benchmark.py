"""Collect the offline studio's Mode A responses from actual note downloads.

Uses the synthetic eval inputs only. No agent, API, scoring rules or response
fixtures are loaded in the page. Run after scripts/build_studio.py.
"""

from __future__ import annotations

import argparse
import json
import shutil
from pathlib import Path

from playwright.sync_api import Page, expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
SPECS = ROOT / "evals/spoken-prompts.jsonl"
BASELINE = ROOT / "evals/benchmarks/studio-v1.5.jsonl"


def export_examples(page: Page) -> None:
    """Download only the three built-in examples from a fresh, offline page."""
    page.set_content((ROOT / "dist/atelier.html").read_text(encoding="utf-8"))
    out = ROOT / "dist/examples"
    out.mkdir(parents=True, exist_ok=True)
    for name, advance, cue in (("whale", 0, "鯨"), ("wednesday", 1, "星期三"), ("shoes", 2, "拖鞋")):
        for _ in range(advance):
            page.click("#next")
            expect(page.locator("#piece")).to_have_attribute("aria-busy", "false")
        page.click("#sample")
        assert cue in page.input_value("#words")
        page.click("#make")
        expect(page.locator("#reading")).to_be_visible(timeout=15_000)
        for selector, suffix in (("#saveNote", "txt"), ("#download", "png")):
            with page.expect_download() as download:
                page.click(selector)
            download.value.save_as(out / f"{name}.{suffix}")
        page.click("#start")
    print(f"Saved three pairs of public examples in {out}")


def collect(examples=False, studio: Path = ROOT / "dist/atelier.html") -> str:
    rows = []
    errors = []
    requests = []
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            executable_path=shutil.which("google-chrome") or shutil.which("chromium")
        )
        page = browser.new_page(offline=True, reduced_motion="reduce")
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.on(
            "request",
            lambda req: requests.append(req.url) if req.url.startswith(("http:", "https:")) else None,
        )
        page.set_default_timeout(15_000)
        if examples:
            export_examples(page)
            # Reset all studio state before scoring.
            page.goto("about:blank")
        page.set_content(studio.read_text(encoding="utf-8"))
        assert not errors, errors
        for raw in SPECS.read_text(encoding="utf-8").splitlines():
            spec = json.loads(raw)
            if spec["mode"] != "A":
                continue
            if rows:
                page.click("#start")
            lang = "en" if spec["lang"] == "en" else "zh"
            page.click("#" + lang)
            # The single-passage studio sees only the last utterance in a dialogue.
            page.fill("#words", spec["prompt"])
            page.click("#make")
            expect(page.locator("#reading")).to_be_visible(timeout=15_000)
            assert page.text_content("#original") == spec["prompt"]
            with page.expect_download() as download:
                page.click("#saveNote")
            paragraphs = download.value.path().read_text(encoding="utf-8").strip().split("\n\n")
            # Exclude the unmodified input, document title and echoed replay captions.
            # Only the actual reading, paint decisions and optional artist credit count.
            body = paragraphs[2:4]
            assert page.inner_text("#perspective") in body[0]
            assert page.inner_text("#decisions") in body[1]
            if page.is_visible("#artist"):
                assert page.inner_text("#note") in paragraphs[-1]
                body.append(paragraphs[-1])
            rows.append({"id": spec["id"], "response": "\n\n".join(body)})
        browser.close()
    assert not errors and not requests, (errors, requests)
    return "".join(json.dumps(row, ensure_ascii=False) + "\n" for row in rows)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--write", action="store_true", help="Refresh the tracked studio output after review."
    )
    parser.add_argument("--examples", action="store_true", help="Also download public release examples.")
    parser.add_argument(
        "--studio", type=Path, help="Offline studio HTML from a verified toolkit, paired with --out."
    )
    parser.add_argument(
        "--out", type=Path, help="Capture the selected studio in a fresh JSONL file for blind review."
    )
    args = parser.parse_args()
    if args.studio or args.out:
        if not (args.studio and args.out) or args.examples or args.write:
            parser.error("Use --studio and --out together, without --examples or --write.")
        if args.out.exists():
            parser.error("Choose an unused output path to preserve previous evidence.")
        actual = collect(studio=args.studio)
        args.out.parent.mkdir(parents=True, exist_ok=True)
        with args.out.open("x", encoding="utf-8") as out:
            out.write(actual)
        print(f"Captured {len(actual.splitlines())} offline notes in {args.out}")
        return
    actual = collect(args.examples)
    if args.write:
        BASELINE.write_text(actual, encoding="utf-8")
    elif actual != BASELINE.read_text(encoding="utf-8"):
        raise SystemExit(
            "Studio output changed. Review with tests/browser_benchmark.py --write and git diff."
        )
    print(f"Verified {len(actual.splitlines())} offline Mode A note downloads.")


if __name__ == "__main__":
    main()
