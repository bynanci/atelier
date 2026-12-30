"""Offline creator-study controls. Synthetic input only, never a human observation."""
import json
import shutil
import sys
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


ROOT = Path(__file__).resolve().parents[1]
STUDY = ROOT / "evals/meaning/trial.html"
PHRASES = [
    "紅色的月亮。不對，藍色。",
    "A red circle. No, blue.",
    "紅色方塊。不對，藍色。",
    "A red moon… maybe blue.",
    "紅色的圓，可能是藍色。",
    "A red square, perhaps blue.",
    "月亮又紅又藍。",
    "A circle that is both red and blue.",
    "方塊又紅又藍。",
]

# For the synthetic positive control only, identify the target from a fresh
# render of the same text. The participant sees no captions or answer key.
IDENTIFY = """raw => {
  const model = AtelierReading.compose(raw, ATELIER_CANON, ATELIER_NOTES);
  const ref = document.createElement("canvas");
  AtelierPrint.draw(ref, model, 0, 480);
  const buffers = [ref, ...document.querySelectorAll("#pair canvas")].map(c =>
    c.getContext("2d").getImageData(0, 0, c.width, c.height).data);
  const [r, a, b] = buffers;
  if (a.length !== r.length || b.length !== r.length) throw Error("missing exposure");
  const same = x => x.every((v,i) => v === r[i]);
  if (same(a) === same(b)) throw Error("identical or confounded pair");
  return same(a) ? "A" : "B";
}"""


def start(page, phrases):
    inputs = page.locator("textarea")
    assert inputs.count() == 9
    for index, phrase in enumerate(phrases):
        inputs.nth(index).fill(phrase)
    page.click("#prepare")
    expect(page.locator("#ready")).to_be_visible(timeout=60000)


def empty(page):
    assert page.evaluate("""() => !localStorage.length && !sessionStorage.length &&
      [...document.querySelectorAll('textarea')].every(el => !el.value) &&
      !document.querySelector('#words').textContent &&
      [...document.querySelectorAll('canvas')].every(el => el.width === 0)""")


def main():
    entry = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else STUDY
    errors, network, downloads = [], [], []
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=shutil.which("google-chrome"))
        page = browser.new_page(offline=True, viewport={"width": 360, "height": 780})
        page.on("pageerror", lambda err: errors.append(str(err)))
        page.on("download", lambda d: downloads.append(d.suggested_filename))
        page.on("request", lambda req: network.append(req.url) if not req.url.startswith("file:") else None)
        page.goto(entry.as_uri())
        page.click("#locale")
        assert not page.evaluate("document.documentElement.scrollWidth > innerWidth")
        start(page, ["Not a red moon. A blue one.", "A square. No, blue.", ""])
        expect(page.locator("#start")).to_be_disabled()
        expect(page.locator("#coverage")).to_contain_text("9 pending")
        page.click("#edit")
        # Equal output is not a trial. Restore the real renderer before exposing the pair.
        page.evaluate("() => { window.originalDraw = AtelierPrint.draw; AtelierPrint.draw = () => {}; }")
        start(page, ["紅色的月亮。不對，藍色。"])
        expect(page.locator("#start")).to_be_disabled()
        page.evaluate("() => { AtelierPrint.draw = window.originalDraw; delete window.originalDraw; }")
        page.click("#edit")
        start(page, ["紅色的月亮。不對，藍色。", "A red circle. No, blue. Rain."])
        expect(page.locator("#coverage")).to_contain_text("8 pending")
        page.click("#start")
        page.click("#show")
        expect(page.locator('[data-pick="neither"]')).to_be_enabled()
        assert not page.evaluate("document.documentElement.scrollWidth > innerWidth")
        page.click("#exit")
        expect(page.locator("#closed")).to_be_visible()
        empty(page)
        assert not downloads

        page.reload()
        page.set_viewport_size({"width": 1280, "height": 960})
        start(page, PHRASES)
        expect(page.locator("#coverage")).to_contain_text("另有 0 題待測")
        page.click("#start")
        orders, targets = [], {}
        for round_index in range(2):
            order = []
            if round_index:
                expect(page.locator("#rest")).to_be_visible()
                page.click("#locale")
                page.click("#resume")
            for _ in range(9):
                raw = page.locator("#words").text_content()
                assert raw in PHRASES
                order.append(raw)
                page.click("#show")
                expect(page.locator("#next")).to_be_disabled()
                expect(page.locator("#words")).to_be_empty()
                assert not any(word in page.locator("body").inner_text() for word in PHRASES)
                target = page.evaluate(IDENTIFY, raw)
                if round_index:
                    assert targets[raw] != target
                else:
                    targets[raw] = target
                page.click(f'[data-pick="{target}"]')
                page.click("#next")
            assert sorted(order) == sorted(PHRASES)
            orders.append(order)
        assert orders[0] != orders[1]
        expect(page.locator("#done")).to_be_visible()
        empty(page)
        assert not downloads
        with page.expect_download() as saved:
            page.click("#save")
        assert downloads == ["atelier-meaning-counts.json"]
        counters = dict(matched=3, reversed=0, bothA=0, bothB=0, both=0, neither=0, uncertain=0, pending=0)
        assert json.loads(saved.value.path().read_text()) == {
            "schema": "atelier/meaning-trial/v1",
            "counts": {name: counters for name in ("correction", "tentative", "coexistence")},
        }
        page.click("#exit")
        expect(page.locator("#save")).to_be_hidden()
        assert not network and not errors, (network, errors)
        browser.close()
    print("OK: offline creator study, 18 synthetic exposures, side reversal, exit, anonymous counts")


if __name__ == "__main__":
    main()
