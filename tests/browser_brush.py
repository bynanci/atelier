"""Offline stage changes, protected handwriting and exported pixels in the real viewer."""

from __future__ import annotations

import base64
import json
import shutil
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
CASES = ROOT / "evals/gestures/prompts.jsonl"


def study(page, root):
    """The same pointer and stage checks run in both the opaque host frame and gallery."""
    viewer = root.locator(".brush-study").first
    canvas = viewer.locator("canvas")
    expect(canvas).to_be_visible()
    steps = viewer.locator(".brush-steps button")
    expect(steps).to_have_count(4)
    assert root.evaluate("document.documentElement.scrollWidth <= innerWidth")
    frames, captions = [], []
    for i in range(4):
        steps.nth(i).click()
        expect(steps.nth(i)).to_have_attribute("aria-pressed", "true")
        captions.append(viewer.locator(".brush-note").inner_text())
        frames.append(canvas.evaluate("c => c.toDataURL()"))
    assert len(set(captions)) == len(set(frames)) == 4 and all(captions)
    last = """c => {
      const strip = document.createElement('canvas');
      strip.width = 64; strip.height = 288;
      strip.getContext('2d').drawImage(c,-576,0);
      return strip.toDataURL();
    }"""
    untouched = canvas.evaluate(last)
    steps.first.click()
    assert untouched == canvas.evaluate(last)
    steps.last.click()

    actions = viewer.locator(".brush-actions button")
    actions.first.click()
    canvas.scroll_into_view_if_needed()
    box = canvas.bounding_box()
    for i, (x, y) in enumerate([(0.93, 0.18), (0.97, 0.46), (0.92, 0.61), (0.95, 0.78)]):
        page.mouse.move(box["x"] + x * box["width"], box["y"] + y * box["height"])
        if i == 0:
            page.mouse.down()
    page.mouse.up()
    with_ink = canvas.evaluate(last)
    assert with_ink != untouched
    steps.first.click()
    assert with_ink == canvas.evaluate(last)
    actions.nth(1).click()
    assert untouched == canvas.evaluate(last)
    actions.nth(2).click()
    steps.last.click()
    assert with_ink == canvas.evaluate(last)
    return canvas.evaluate("c=>c.toDataURL()")


# Rasterize only the two public synthetic polylines, never a participant's handwriting.
SOURCE = """async ([svg, scale]) => {
  const image = new Image();
  image.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = image.width * scale; canvas.height = image.height * scale;
  canvas.getContext("2d").drawImage(image,0,0,canvas.width,canvas.height);
  return canvas.toDataURL("image/png");
}"""

# Compute the expected result independently: the bare stage, then the decoded
# upload at 1:1. An intentionally blurred overlay must change actual pixels.
CHECK = """async (c,[source, exported, base]) => {
  const load=async src=>{const i=new Image();i.src=src;await i.decode();return i};
  const [a,b,under]=await Promise.all([load(source),load(exported),load(base)]);
  const w=c.width,h=c.height;
  if (w!==b.width||h!==b.height||a.width>w||a.height>h)throw Error("clipped original");
  const x=Math.floor((w-a.width)/2), y=Math.floor((h-a.height)/2);
  function render(bg,filter) {
    const work=document.createElement("canvas");work.width=w;work.height=h;
    const ctx=work.getContext("2d");
    ctx.drawImage(bg,0,0,w,h);
    if(filter){ctx.filter=filter;ctx.drawImage(a,x,y)}
    return ctx.getImageData(0,0,w,h).data;
  }
  const expected=render(under,"none"),actual=render(b),blur=render(under,"blur(2px)");
  let changed=0,control=0;
  for(let i=0;i<actual.length;i+=4){
    if (actual[i]!==expected[i] || actual[i+1]!==expected[i+1] || actual[i+2]!==expected[i+2]) changed++;
    if (blur[i]!==expected[i] || blur[i+1]!==expected[i+1] || blur[i+2]!==expected[i+2]) control++;
  }
  return {changed,control,width:w,height:h};
}"""


def handwriting(tab, case, scale):
    slot = tab.locator(".brush-study").first
    canvas = slot.locator("canvas")
    src = ROOT / "evals" / case["files"][0]
    source = tab.evaluate(SOURCE, [src.read_text(encoding="utf-8"), scale])
    upload = slot.locator('input[type="file"]')
    original = canvas.evaluate("c=>c.toDataURL()")
    upload.set_input_files(
        {"name": src.stem + ".png", "mimeType": "image/png", "buffer": base64.b64decode(source.split(",")[1])}
    )
    expect(slot.get_by_text("移除手稿")).to_be_visible()
    steps = slot.locator(".brush-steps button")
    steps.nth(1).click()
    steps.last.click()
    with tab.expect_download() as pending:
        slot.get_by_text("存為 PNG").click()
    png = pending.value.path().read_bytes()
    exported = "data:image/png;base64," + base64.b64encode(png).decode()
    metrics = canvas.evaluate(CHECK, [source, exported, original])
    assert metrics["changed"] == 0 and metrics["control"] > 100, metrics
    slot.get_by_text("移除手稿").click()
    assert canvas.evaluate("c=>c.toDataURL()") == original
    print("PASS", case["id"], "PNG round trip, changed pixels and blurred control", metrics)


def main():
    with sync_playwright() as driver:
        browser = driver.chromium.launch(
            executable_path=shutil.which("google-chrome") or shutil.which("chromium")
        )
        ctx = browser.new_context(offline=True, viewport={"width": 375, "height": 900})
        ctx.set_default_timeout(15000)
        events = []
        ctx.on("request", lambda r: events.append(r.url) if r.url.startswith(("http:", "https:")) else None)
        ctx.on("page", lambda p: p.on("pageerror", lambda err: events.append(str(err))))
        page = ctx.new_page()
        page.set_content((ROOT / "dist/atelier.html").read_text(encoding="utf-8"))
        tab = ctx.new_page()
        tab.goto(page.evaluate("window.ATELIER_COLLECTION"))
        tab.fill("#search-input", "歲寒圖")
        button = tab.locator(".tactile-study-btn").first
        button.click()
        snapshot = study(tab, tab)
        button.click()
        button.click()
        canvas = tab.locator(".brush-study canvas").first
        assert canvas.evaluate("c=>c.toDataURL()") == snapshot
        bad = tab.locator('.brush-study input[type="file"]').first
        bad.set_input_files({"name": "bad.png", "mimeType": "image/png", "buffer": b"<svg/>"})
        expect(tab.get_by_text("無法開啟手稿。", exact=False)).to_be_visible()
        assert canvas.evaluate("c=>c.toDataURL()") == snapshot
        texts = CASES.read_text(encoding="utf-8").splitlines()
        for line, scale in zip(texts[:2], (1, 6), strict=True):
            handwriting(tab, json.loads(line), scale)
        assert not events, events
        browser.close()
        print("PASS mobile studio, four steps, last tenth, undo and redo, reopen and 0 network requests")


if __name__ == "__main__":
    main()
