"""Optional offline comparison of the demo and a fresh official renderer at the selected time."""

import argparse
import hashlib
import re
import tempfile
import zipfile
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

from pack_demo import HERE, build

COMPARE = """() => {
  const pick = id => document.getElementById(id);
  const w = ATELIER_CANON.find(v => v.id === pick('work').value), p = AtelierStudies[w.id];
  const raw = AtelierChronicle.study(w,p), view = AtelierMotion.view(raw,p);
  const clock = AtelierChronicle.timeline(view,Number(pick('ma').value));
  const m = clock.at(Number(pick('seek').value));
  const c = document.createElement('canvas');
  c.width = 640; c.height = 288;
  // WebKit may round a channel differently on its accelerated canvas. Match the
  // demo's readback mode and require an exact comparison within the same engine.
  AtelierReplay.renderer(view)(c.getContext('2d',{willReadFrequently:true}),m);
  return [w.id, c.toDataURL() === pick('art').toDataURL(), m.stage,
    pick('pixels').textContent, pick('time').textContent];
}"""


def check(page, path, all_works):
    page.goto(path.resolve().as_uri())
    expect(page.locator("#experiment")).to_be_visible(timeout=15000)
    ids = page.locator("#work option").evaluate_all("nodes => nodes.map(n=>n.value)")
    assert len(set(ids)) == len(ids) == 48
    assert len(page.locator("#work").input_value()) > 0
    assert page.evaluate(COMPARE)[1:3] == [True, 2]
    assert page.locator("#seek").input_value() == "4656"
    for button in page.locator(".examples button").all():
        button.click()
        assert page.evaluate(COMPARE)[1]
    for name in ("open", "turn", "lift", "end"):
        page.locator("#" + name).click()
        assert page.evaluate(COMPARE)[1]
    page.select_option("#ma", "0")
    page.select_option("#which", "1")
    page.locator("#end").click()
    assert "試筆" in page.inner_text("#phase")
    page.locator("#seek").press("ArrowRight")
    assert "主筆" in page.inner_text("#phase")
    page.locator("#seek").press("ArrowLeft")
    assert "試筆" in page.inner_text("#phase")
    page.select_option("#ma", "1")
    page.select_option("#work", "fan-kuan-travelers-1000")
    page.select_option("#speed", "0.25")
    page.click("#single")
    expect(page.locator("#seek")).not_to_have_value("1220")
    page.locator("#play").press("Space")
    expect(page.locator("#play")).to_have_text("播放")
    assert 1220 < int(page.locator("#seek").input_value()) < 2274
    page.select_option("#speed", "1")
    page.locator("#play").press("Space")
    expect(page.locator("#play")).to_have_text("播放", timeout=10000)
    assert page.locator("#seek").input_value() == "2274"
    assert "試筆" in page.inner_text("#phase")
    assert page.evaluate(COMPARE)[1]
    page.click("#home")
    assert page.locator("#back").is_disabled()
    page.click("#play")
    expect(page.locator("#play")).to_have_text("暫停")
    page.click("#play")
    page.set_viewport_size({"width": 360, "height": 780})
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    page.select_option("#which", "2")
    if all_works:
        for work in ids:
            page.select_option("#work", work)
            result = page.evaluate(COMPARE)
            assert result[:3] == [work, True, 2], result
    page.set_viewport_size({"width": 1280, "height": 960})


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--engine", choices=("chromium", "firefox", "webkit"), default="chromium")
    parser.add_argument("--all", action="store_true", help="compare all 48 main turns")
    args = parser.parse_args()
    with sync_playwright() as pw, tempfile.TemporaryDirectory() as tmp:
        engine = getattr(pw, args.engine)
        packed = Path(tmp) / "standalone.html"
        current = Path(tmp) / "current.html"
        current.write_text(build(), encoding="utf-8")
        with zipfile.ZipFile(HERE / "atelier-brush-demo-v3.0.0.zip") as snapshot:
            assert snapshot.namelist() == ["demo.html"]
            contents = snapshot.read("demo.html")
            assert hashlib.sha256(contents).hexdigest() == (
                "fdd6d4c15cce353b48ed05eef1e32e3963ad70ab277385a6ef66066b16331b42"
            ), "The v3.0.0 renderer is a frozen control, independent of current gallery scripts"
            packed.write_bytes(contents)
        with engine.launch(**({"executable_path": engine.executable_path} if args.engine == "webkit" else {})) as b:
            # Playwright WebKit's offline switch also blocks file: navigation.
            page = b.new_page(offline=args.engine != "webkit", reduced_motion="reduce")
            page.route(re.compile(r"^https?://"), lambda route: route.abort())
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
            page.on("request", lambda r: errors.append(r.url) if r.url.startswith(("http:", "https:")) else None)
            check(page, HERE / "demo.html", args.all)
            check(page, current, False)
            check(page, packed, False)
            assert not errors, errors
            print("PASS", args.engine, b.version, "source and standalone, playback, Ma, keyboard, narrow layout, offline")
