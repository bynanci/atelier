"""Confirm the four paper studies work offline, including embedded collection mode."""

from pathlib import Path
import re
import shutil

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


if __name__ == "__main__":
    with sync_playwright() as pw:
        with pw.chromium.launch(executable_path=shutil.which("google-chrome")) as chrome:
            exercise(chrome, False)
            exercise(chrome, True)
    print(
        "PASS paired studies · deterministic seek · sources on click only · 320px collection · editor intact"
    )
