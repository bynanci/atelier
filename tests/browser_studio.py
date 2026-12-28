"""Exercise the served studio and its standalone edition in a real browser.

Install tests/requirements-browser.txt and use installed Chrome or Chromium.
The test server binds to loopback on a random port and never serves user text.
"""

from __future__ import annotations

import base64
import shutil
import struct
import threading
from contextlib import contextmanager
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

from playwright.sync_api import Page, expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
WORDS = "星期三是濕的。樓梯往海底長。\n媽媽的聲音是一顆紅色方塊。"
COMMENT = "我想留住的是聲音停了以後，那短短的一秒。"


class QuietServer(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


@contextmanager
def serve():
    handler = partial(QuietServer, directory=str(ROOT / "gallery"))
    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            yield f"http://127.0.0.1:{server.server_port}/"
        finally:
            server.shutdown()
            thread.join()


def fits(page: Page) -> None:
    width, scroll = page.evaluate("[innerWidth, document.documentElement.scrollWidth]")
    assert scroll <= width, f"{scroll}px content exceeds {width}px viewport"


def nonempty(page: Page, selector: str) -> bool:
    return page.locator(selector).evaluate(
        "c => c.getContext('2d').getImageData(0,0,c.width,c.height).data.some(x => x !== 0)"
    )


def stamp(page: Page, selector: str) -> int:
    # Compare the pixels of two editions in this browser, independent of fonts.
    return page.locator(selector).evaluate("""c => {
      const a = c.getContext('2d').getImageData(0,0,c.width,c.height).data;
      let s = 0;
      for (let i=0; i<a.length; i+=13) s = (s*31 + a[i]) >>> 0;
      return s;
    }""")


def load_collection(context, page, selector, count):
    with context.expect_page() as new:
        page.click(selector)
    tab = new.value
    expect(tab.locator("article.work")).to_have_count(count)
    return tab


def studio(page: Page):
    expect(page.locator("html")).to_have_attribute("lang", "zh-Hant")
    ids = page.locator("[id]").evaluate_all("elements => elements.map(e => e.id)")
    assert len(ids) == len(set(ids)), "Duplicate ID may bind controls to the wrong element"
    assert nonempty(page, "#print")
    page.click("#sample")
    inserted = page.input_value("#words")
    assert "鯨" in inserted
    page.click("#next")
    expect(page.locator("#piece")).to_have_attribute("aria-busy", "false")
    assert page.input_value("#words") == inserted
    page.fill("#words", WORDS)
    page.locator("#words").press("Control+Enter")
    expect(page.locator("#reading")).to_be_visible()
    assert page.text_content("#original") == WORDS
    assert "四個角" in page.inner_text("#perspective")
    assert "細線" in page.inner_text("#decisions")
    assert "上村松園" in page.inner_text("#note")
    assert not any(q in page.inner_text("#reading") for q in ("？", "?"))
    before = stamp(page, "#print")
    page.click("#process")
    expect(page.locator("#excerpt")).to_have_text("星期三是濕的")
    stage_one = stamp(page, "#proof")
    page.keyboard.press("ArrowRight")
    expect(page.locator("#excerpt")).to_have_text("樓梯往海底長")
    assert stage_one != stamp(page, "#proof")
    page.click("#later")
    assert before == stamp(page, "#proof")
    page.keyboard.press("Escape")
    page.click("#rewrite")
    page.fill("#comment", COMMENT)
    page.click("#apply")
    page.click("#en")
    expect(page.locator("#perspective")).to_have_text(COMMENT)
    assert page.text_content("#original") == WORDS
    assert stamp(page, "#print") == before
    page.click("#zh")
    page.click("#pen")
    page.locator(".swatch").nth(1).click()
    box = page.locator("#marks").bounding_box()
    x, y = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x - 15, y + 33, steps=4)
    page.mouse.move(x + 46, y + 27, steps=7)
    page.mouse.up()
    assert nonempty(page, "#marks")
    hand = stamp(page, "#marks")
    original_hand = page.locator("#marks").evaluate_handle("""ink => {
        const copy = ink.cloneNode();
        copy.getContext("2d").drawImage(ink, 0, 0);
        return copy;
    }""")
    page.click("#undo")
    assert not nonempty(page, "#marks")
    page.click("#redo")
    page.click("#done")
    assert stamp(page, "#marks") == hand
    page.click("#edition")
    expect(page.locator("#piece")).to_have_attribute("aria-busy", "false")
    assert stamp(page, "#print") != before
    assert stamp(page, "#marks") == hand
    expect(page.locator("#perspective")).to_have_text(COMMENT)
    page.click("#enlarge")
    expect(page.locator("#zoom")).to_be_visible()
    assert stamp(page, "#zoomed") != stamp(page, "#print")
    page.keyboard.press("Escape")
    with page.expect_download() as dl:
        page.click("#download")
    image = dl.value.path().read_bytes()
    assert image[:8] == b"\x89PNG\r\n\x1a\n"
    assert struct.unpack(">II", image[16:24]) == (1500, 1620)
    assert WORDS.encode() not in image and COMMENT.encode() not in image
    comparison = page.evaluate(
        (ROOT / "tests/mark_fidelity.js").read_text(encoding="utf-8"),
        [original_hand, base64.b64encode(image).decode("ascii")],
    )
    original_hand.dispose()
    actual, blurred = comparison["exported"], comparison["blurredControl"]
    assert actual["inkPixels"] > 0 and actual["insideChanges"] == actual["outsideChanges"] == 0, actual
    assert abs(actual["ssim"] - 1) < 1e-8 and actual["residual"] == 0, actual
    assert blurred["insideChanges"] > 0 and blurred["ssim"] < 0.999 and blurred["residual"] > 0, blurred
    print("Verified PNG and detected the blurred control", comparison)
    with page.expect_download() as dl:
        page.click("#saveNote")
    note = dl.value.path().read_text(encoding="utf-8")
    assert (
        "逐句看畫" in note and WORDS in note and COMMENT in note and "上村松園" in note and "https://" in note
    )
    page.click("#copy")
    copied = page.evaluate("navigator.clipboard.readText()")
    assert WORDS in copied and COMMENT not in copied
    page.click("#revise")
    expect(page.locator("#prior")).to_be_visible()
    assert page.input_value("#words") == WORDS
    page.fill("#words", "改用木版畫。" + WORDS.replace("紅色", "藍色"))
    page.click("#make")
    expect(page.locator("#reading")).to_be_visible()
    expect(page.locator("#print")).to_have_attribute("data-medium", "woodblock_bokashi")
    assert stamp(page, "#marks") == hand
    assert "藍色" in page.text_content("#original")
    assert COMMENT == page.text_content("#perspective")
    page.click("#alternative summary")
    assert "藍色" in page.inner_text("#autoNote")
    page.click("#start")
    expect(page.locator("#words")).to_have_value("")
    raw = '<img src="https://example.invalid/tracker" onerror="alert(1)">\n…'
    page.fill("#words", raw)
    page.click("#make")
    expect(page.locator("#reading")).to_be_visible()
    assert raw == page.text_content("#original")
    assert page.locator("#reading img").count() == 0
    assert COMMENT not in page.text_content("#perspective")
    assert not nonempty(page, "#marks")
    assert not page.evaluate("localStorage.length || sessionStorage.length")
    assert not urlparse(page.url).query

    # A pigment correction is one subject. Check the actual canvas and
    # separate original passage, reading and pigment decisions in the download.
    page.click("#start")
    correction = "不是紅色的月亮，是藍色。"
    page.fill("#words", correction)
    page.click("#make")
    expect(page.locator("#reading")).to_be_visible()
    assert page.text_content("#original") == correction
    assert page.inner_text("#decisions").count("群青") == 1
    expect(page.locator("#process")).to_be_hidden()
    blue, red = page.locator("#print").evaluate("""canvas => {
        const {width, height} = canvas;
        const pixels = canvas.getContext("2d").getImageData(0, 0, width, height).data;
        let blue=0, red=0;
        for (let i=0; i<pixels.length; i+=4) {
          if (pixels[i+2] - pixels[i] > 60) blue++;
          if (pixels[i] - pixels[i+2] > 60) red++;
        }
        return [blue/(width*height),red/(width*height)];
    }""")
    assert blue > 0.025 and red < 0.001, (blue,red)
    with page.expect_download() as dl:
        page.click("#saveNote")
    note = dl.value.path().read_text(encoding="utf-8")
    assert correction in note and "前一句的位置" in note and note.count("群青") == 1
    print("PASS the corrected moon keeps only blue pigment and the note preserves both phrases")


def standalone(page: Page):
    page.set_content((ROOT / "dist/atelier.html").read_text(encoding="utf-8"))
    fits(page)
    page.click("#how")
    expect(page.locator("#info")).to_be_visible()
    page.keyboard.press("Escape")
    page.fill("#words", "mm … mm … k")
    page.click("#make")
    expect(page.locator("#reading")).to_be_visible()
    expect(page.locator("#artist")).to_be_hidden()
    assert "2 次" in page.inner_text("#perspective")
    page.click("#en")
    assert "“mm” appears 2 times" in page.inner_text("#perspective")
    fits(page)
    page.click("#process")
    fits(page)
    page.keyboard.press("Escape")
    page.click("#pen")
    page.locator("#marks").tap()
    assert nonempty(page, "#marks")
    page.click("#done")
    fits(page)
    tab = load_collection(page.context, page, "#collection", 3)
    expect(tab.locator("html")).to_have_attribute("lang", "en")
    tab.click("#quiet-toggle")
    expect(tab.locator("article.work")).to_have_count(48)
    tab.fill("#search-input", "歲寒圖")
    expect(tab.locator("article.work")).to_have_count(1)
    tab.click(".tactile-study-btn")
    expect(tab.locator(".tactile-canvas-slot canvas")).to_be_visible()
    tab.close()
    assert nonempty(page, "#marks")


def inspect_museum(browser, url):
    """Simulate museum responses locally. No test may contact a real collection."""
    context = browser.new_context(viewport={"width": 390, "height": 860})
    requests, errors = [], []
    page = context.new_page()
    page.on("pageerror", lambda error: errors.append(str(error)))
    png = (ROOT / "skills/atelier/assets/seal-512.png").read_bytes()

    def intercept(route):
        request = route.request
        if request.url.startswith(url):
            return route.continue_()
        requests.append((request.url, request.all_headers()))
        # A different allowed origin on the second image. It must not be retried without CORS.
        headers = {"Access-Control-Allow-Origin": "https://other.invalid" if len(requests) == 2 else "*"}
        route.fulfill(status=200, content_type="image/png", body=png, headers=headers)

    context.route("**/*", intercept)
    page.goto(url + "collection.html#en")
    page.click("#quiet-toggle")
    expect(page.locator("article.work")).to_have_count(48)
    expect(page.locator(".iiif-load-btn")).to_have_count(10)
    assert not requests
    tate = page.locator("article.work").filter(has=page.locator('.credit a[href*="tate.org.uk"]'))
    assert tate.count() and tate.locator(".iiif-load-btn").count() == 0
    assert "Museum record only" in tate.first.inner_text()
    page.fill("#search-input", "fan-kuan-travelers-1000")
    assert "1 MP" in page.inner_text(".iiif-box") and "CC BY 4.0" in page.inner_text(".iiif-box")
    assert not requests
    page.click(".iiif-load-btn")
    image = page.locator(".iiif-figure img")
    expect(image).to_be_visible()
    expect(image).to_have_attribute("referrerpolicy", "no-referrer")
    expect(image).to_have_attribute("crossorigin", "anonymous")
    assert "國立故宮博物院" in page.inner_text(".iiif-caption")
    assert len(requests) == 1 and requests[0][0].startswith("https://iiifod.npm.gov.tw/")
    headers = requests[0][1]
    assert "referer" not in headers and "cookie" not in headers and headers["origin"] == url.rstrip("/")
    zoom = page.locator(".iiif-figure input")
    zoom.press("End")
    expect(page.locator(".iiif-figure output")).to_have_text("400%")
    assert page.locator(".iiif-viewport").evaluate("v=>v.scrollWidth > 3*v.clientWidth")
    assert len(requests) == 1
    fits(page)
    page.click(".iiif-load-btn")
    expect(image).to_have_count(0)
    page.evaluate("Object.defineProperty(performance, 'now', {value: () => 4000})")
    page.fill("#search-input", "monet-water-lilies-1906")
    assert "60 requests/min" in page.inner_text(".iiif-box")
    page.click(".iiif-load-btn")
    expect(page.locator(".iiif-fallback a")).to_be_visible()
    expect(image).to_have_count(0)
    assert len(requests) == 2 and "referer" not in requests[1][1]
    # Keep repeated AIC loads within the documented budget.
    page.evaluate("() => { const b=document.querySelector('.iiif-load-btn'); b.click(); b.click(); }")
    expect(page.locator(".iiif-fallback")).to_contain_text("Please wait")
    assert len(requests) == 2
    context.set_offline(True)
    page.fill("#search-input", "vermeer-milkmaid-1658")
    page.click(".iiif-load-btn")
    expect(page.locator(".iiif-fallback a")).to_be_visible()
    assert len(requests) == 2 and not errors, (requests, errors)
    context.close()
    print("PASS 48 records, click-only anonymous CORS, local zoom, attribution, throttling and offline fallback")


def main():
    with serve() as url, sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            executable_path=shutil.which("google-chrome") or shutil.which("chromium"),
            headless=True,
        )
        for offline in (False, True):
            viewport = {"width": 360, "height": 800} if offline else {"width": 1366, "height": 850}
            context = browser.new_context(
                viewport=viewport,
                locale="zh-TW",
                has_touch=offline,
                offline=offline,
                permissions=[] if offline else ["clipboard-read", "clipboard-write"],
            )
            context.set_default_timeout(12_000)
            # Exercise both missing and denied WebGPU adapters, including a
            # complete no-GPU mobile run where WebGL 2 is unavailable as well.
            if offline:
                context.add_init_script("""Object.defineProperty(navigator, 'gpu', {configurable: true, value: undefined});
                    (() => {
                      const get = HTMLCanvasElement.prototype.getContext;
                      HTMLCanvasElement.prototype.getContext = function(type, ...rest) {
                        return type === 'webgl2' ? null : get.call(this, type, ...rest);
                      };
                    })();""")
            else:
                context.add_init_script("""Object.defineProperty(navigator, 'gpu', {
                  configurable: true, value: { requestAdapter: async () => { throw Error('denied'); } }
                });""")
            errors = []
            external = []

            def network(route):
                parsed = urlparse(route.request.url)
                if parsed.scheme in ("http", "https") and (offline or not route.request.url.startswith(url)):
                    external.append(route.request.url)
                    route.abort()
                else:
                    route.continue_()

            context.route("**/*", network)
            context.on("console", lambda msg: errors.append((msg.text, msg.location)) if msg.type == "error" else None)
            context.on("page", lambda p: p.on("pageerror", lambda error: errors.append(str(error))))
            page = context.new_page()
            if offline:
                standalone(page)
                expect(page.locator("#print")).to_have_attribute("data-renderer", "canvas2d")
            else:
                page.goto(url)
                fits(page)
                page.fill("#words", WORDS)
                page.click("#make")
                tab = load_collection(context, page, "#archive", 1)
                assert "母子" in tab.inner_text("article.work")
                tab.close()
                page.reload()
                context.set_offline(True)
                studio(page)
            assert not errors, errors
            assert not external, external
            print(
                "PASS",
                "standalone mobile" if offline else "served desktop",
                "no external requests or page errors",
            )
            context.close()
        inspect_museum(browser, url)
        browser.close()


if __name__ == "__main__":
    main()
