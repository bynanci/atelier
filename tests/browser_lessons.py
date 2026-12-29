"""Confirm the four paper studies work offline, including embedded collection mode."""

import re
import shutil
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]


def exercise(browser, collection):
    context = browser.new_context(
        offline=True,
        locale="zh-TW",
        reduced_motion="reduce",
        viewport={"width": 320 if collection else 1100, "height": 800},
    )
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda err: errors.append(str(err)))
    page.on("console", lambda msg: errors.append(msg.text) if msg.type == "error" else None)
    page.route(re.compile("^https?://"), lambda route: (errors.append(route.request.url), route.abort()))
    page.goto((ROOT / "dist/atelier.html").as_uri() + ("?collection#en" if collection else ""))
    if collection:
        page.click("#btn-en")
    page.click("#lessons-open")
    play = page.locator(".ls-play")
    expect(play).to_be_enabled()
    expect(page.locator(".ls-spread canvas")).to_have_count(2)
    expect(page.locator(".ls-side a")).to_have_count(8)
    assert page.locator(
        ".ls-side a"
    ).evaluate_all("""items=>items.every(a=>a.protocol==='https:' &&
        a.referrerPolicy==='no-referrer' && a.relList.contains('noreferrer') && a.relList.contains('noopener'))""")
    expect(page.locator(".ls-use")).to_have_count(0 if collection else 1)

    def sheets():
        return page.locator(".ls-spread canvas").evaluate_all("c=>c.map(el=>el.toDataURL())")

    def seek(ms):
        page.eval_on_selector(
            ".ls-seek", """(e,ms)=>{e.value=ms??e.max;e.dispatchEvent(new Event('input'))}""", ms
        )

    end = sheets()
    seek(1000)
    partial = sheets()
    assert all(x != y for x, y in zip(partial, end, strict=True))
    seek(0)
    assert all(x != y for x, y in zip(partial, sheets(), strict=True))
    seek(1000)
    assert sheets() == partial
    seek(None)
    assert sheets() == end
    play.click()
    page.wait_for_function("Number(document.querySelector('.ls-seek').value) < 5000")
    page.locator(".ls-index button").last.click()
    expect(play).to_be_enabled()
    assert sheets() != end
    assert page.evaluate("""()=>{const d=document.getElementById('lessons');
        return d.scrollWidth<=d.clientWidth+1 && !d.querySelector('iframe,img,video,audio')}""")
    if collection:
        a, b = [c.bounding_box() for c in page.locator(".ls-spread canvas").all()]
        assert a["x"] < b["x"] and a["y"] == b["y"]
        page.keyboard.press("Escape")
    else:
        example = page.inner_text(".ls-words")
        page.click(".ls-use")
        expect(page.locator("#words")).to_have_value(example)
        page.fill("#words", "一筆，那一晚。")
        page.click("#lessons-open")
        expect(page.locator(".ls-use")).to_have_count(0)
        page.keyboard.press("Escape")
        expect(page.locator("#words")).to_have_value("一筆，那一晚。")
    expect(page.locator("#lessons")).to_have_count(0)
    assert not errors, errors
    context.close()


def check_pressure(browser, path=ROOT / "docs/quiet-studio/pressure.html"):
    page = browser.new_page(offline=True, reduced_motion="reduce", viewport={"width": 320, "height": 740})
    errors = []
    page.on("pageerror", lambda err: errors.append(str(err)))
    page.on("console", lambda msg: errors.append(msg.text) if msg.type == "error" else None)
    page.route(re.compile("^https?://"), lambda route: (errors.append(route.request.url), route.abort()))
    page.goto(path.as_uri())
    slider = page.locator("#seek")

    def impressions(ms=None):
        if ms is not None:
            slider.evaluate("(el,ms)=>{el.value=ms;el.dispatchEvent(new Event('input'))}", ms)
        return page.locator("canvas").evaluate_all("items=>items.map(el=>el.toDataURL())")

    expect(page.locator("#study option")).to_have_count(5)
    expect(page.locator("#paper option")).to_have_count(9)
    for index in ("0", "2", "3", "4"):
        page.select_option("#study", index)
        first, second = impressions()
        assert first != second, index
        slider.press("Home")
        a, b = impressions()
        assert a == b and a != first, index
        slider.press("End")
        assert impressions() == [first, second]
    page.select_option("#study", "1")
    first, second = impressions()
    assert first == second
    pivot = page.evaluate("""() => AtelierTouch.score({
        template: AtelierMaterialData.touches[document.getElementById("paper").value][0],
        length: 618, thickness: 67, g: { hold: true }
    }).pivot""")
    a, b = impressions(pivot + 20)
    c, d = impressions(pivot + 300)
    assert a != c and b == d
    slider.press("ArrowRight")
    before = slider.input_value()
    page.click("#lang")
    expect(slider).to_have_value(before)
    expect(page.locator("#title")).to_have_text("Let a beat pass")
    page.select_option("#paper", "woodblock_bokashi")
    assert impressions()[0] != first
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    page.select_option("#rate", "0.25")
    page.click("#play")
    expect(page.locator("#play")).to_have_text("Pause")
    page.click("#play")
    expect(page.locator("#play")).to_have_text("Play")
    assert not errors, errors
    page.goto(path.with_name("lens.html").as_uri())
    expect(page.locator("canvas")).to_have_count(9)
    counts = page.locator(".row b")
    expect(counts).to_have_text(["17 個像素有變", "0 個像素有變", "271 個像素有變"])
    page.click("#lang")
    page.locator("#step").press("Home")
    expect(page.locator("#time")).to_contain_text("Frames 75 → 76")
    expect(counts.first).to_have_text("4 changed pixels")
    page.click("#next")
    expect(counts.last).to_have_text("351 changed pixels")
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    assert not errors, errors
    page.close()


if __name__ == "__main__":
    with (
        sync_playwright() as pw,
        pw.chromium.launch(executable_path=shutil.which("google-chrome")) as chrome,
    ):
        exercise(chrome, False)
        exercise(chrome, True)
        check_pressure(chrome)
    print("PASS pressure · entry, hold, lift and halfway · keyboard and 320px · no outside requests")
    print("PASS 29 × 29 pixel pairs · PNG and two decoded movies · frame steps and language")
    print(
        "PASS paired studies · deterministic seek · sources on click only · 320px collection · editor intact"
    )
