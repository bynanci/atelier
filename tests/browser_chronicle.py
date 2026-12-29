"""Exercise the local file, its collection route and both protected pen layers."""
from __future__ import annotations

import argparse
import json
import re
import shutil
from pathlib import Path
from tempfile import TemporaryDirectory

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
STUDIO = (ROOT / "dist/atelier.html").as_uri()


def open_file(context):
    page = context.new_page()
    page.set_default_timeout(20000)
    page.goto(STUDIO)
    return page


def draw(page, selector):
    canvas = page.locator(selector).first
    canvas.scroll_into_view_if_needed()
    box = canvas.bounding_box()
    for i, (x, y) in enumerate([(0.91, 0.14), (0.98, 0.48), (0.91, 0.48), (0.96, 0.93)]):
        page.mouse.move(box["x"] + box["width"] * x, box["y"] + box["height"] * y)
        if not i:
            page.mouse.down()
    page.mouse.up()


def file_roundtrip(page, path, hand_only):
    with page.expect_download() as info:
        page.locator(".ar-io button").first.click()
    info.value.save_as(path)
    data = path.read_bytes()
    assert b"words" not in data and b"startMs" not in data
    lines = [json.loads(line) for line in data.splitlines()]
    assert lines[0]["track"] == ("studio" if hand_only else "east_asian")
    assert lines[-1]["count"] == (2 if hand_only else 20)
    assert lines[-2]["origin"] == "human_marks"
    assert all(line["origin"] == "simulated_study" for line in lines[1:1 if hand_only else 20])
    file = page.locator(".ar-io input")
    snapshot = page.locator(".ar-paper").evaluate("c=>c.toDataURL()")
    file.set_input_files({"name": "bad.jsonl", "mimeType": "application/x-ndjson",
                          "buffer": data.replace(b'"count":', b'"count":9')})
    expect(page.locator(".ar-error")).to_be_visible()
    assert page.locator(".ar-paper").evaluate("c=>c.toDataURL()") == snapshot
    file.set_input_files(path)
    expect(page.locator(".ar-description")).to_be_visible()
    after = page.locator(".ar-paper").evaluate("c=>c.toDataURL()")
    # The private base image is deliberately absent from a portable hand log.
    assert (after == snapshot) is not hand_only
    with page.expect_download() as info:
        page.locator(".ar-io button").first.click()
    info.value.save_as(path)
    assert path.read_bytes() == data


def check_capture_path(page, path):
    """Exercise the same coalesced PointerEvent callbacks as a resized Studio."""
    page.click("#pen")
    page.click("#undo")
    page.click("#undo")
    assert page.locator("#undo").is_disabled()
    page.locator("#marks").evaluate("""canvas=>{
      // Use actual canvas dimensions and deterministic browser CSS bounds.
      canvas.getBoundingClientRect=()=>({width:521,height:562.68,left:0,top:0});
      canvas.setPointerCapture=()=>{};
      try {
        for(let k=0;k<50;k++){
          const rows=Array.from({length:200},(_,i)=>({
            pointerId:7, button:0, preventDefault(){},
            clientX:Math.round(12+i*2.2+k/2),
            clientY:Math.round(130+k+70*Math.sin((i+k)/32)),
            timeStamp:k*1600+6*i+Math.floor(i/8),
            pressure:Math.round(530+200*Math.cos(i/17))/1024,
            tiltX:Math.floor(i/6)-16,tiltY:k-25,
          }));
          canvas.onpointerdown(rows[0]);
          canvas.onpointermove({pointerId:7,getCoalescedEvents:()=>rows.slice(1,-1)});
          canvas.onpointerup({...rows.at(-1),type:"pointerup"});
        }
      }finally{
        delete canvas.getBoundingClientRect;
        delete canvas.setPointerCapture;
      }
    }""")
    page.click("#done")
    page.click("#chronicle")
    with page.expect_download() as info:
        page.locator(".ar-io button").first.click()
    info.value.save_as(path)
    data = path.read_bytes()
    assert len(data) < 80_000
    assert page.evaluate("""async raw=>{
      const {header,strokes}=await AtelierChronicle.deserialize(raw);
      return strokes.length===50 && strokes.every((s,k)=>s.samples.length===200 &&
        s.samples.every(([x,y,ms,p,tx,ty],i)=>
          x===Math.round(12+i*2.2+k/2)*header.width/521 &&
          y===Math.round(130+k+70*Math.sin((i+k)/32))*header.height/562.68 &&
          ms===6*i+Math.floor(i/8) && p===Math.round(530+200*Math.cos(i/17)) &&
          tx===Math.floor(i/6)-16 && ty===k-25));
    }""", data.decode("ascii"))
    print(f"PASS 10,000 coalesced samples through the Studio pen, {len(data)} JSONL bytes")
    page.keyboard.press("Escape")


def check_zero_duration_keys(page):
    page.evaluate("""()=>{
      const base=Object.assign(document.createElement('canvas'),{width:160,height:80});
      const marks=[10,20,30].map((x,i)=>({
        colour:"#331111",startMs:i*50,samples:[[x,40,0,400,0,0]]
      }));
      AtelierReplay.open({zh:false,work:ATELIER_CANON[0],base,marks});
    }""")
    page.locator(".ar-options select").last.select_option("0")
    slider = page.locator(".ar-seek")
    for key, i in [("Home",1), ("ArrowLeft",1), ("ArrowRight",2), ("End",3), ("ArrowRight",3),
                   ("PageDown",1), ("PageUp",3)]:
        slider.press(key)
        label = slider.get_attribute("aria-valuetext")
        assert f"Stroke {i} of 3" in label and "Pause" in label
    page.keyboard.press("Escape")


def run(browser, directory):
    # Playwright's WebKit offline switch also rejects local file: URLs.
    # Explicitly deny every HTTP(S) request on all engines and fail on attempts.
    ctx = browser.new_context(offline=browser.browser_type.name != "webkit", viewport={"width": 1300, "height": 900})
    ctx.route(re.compile(r"^https?://"), lambda route: route.abort())
    errors = []
    ctx.on("request", lambda r: errors.append(r.url) if r.url.startswith(("http:", "https:")) else None)
    ctx.on("page", lambda p: p.on("pageerror", lambda e: errors.append(str(e))))
    page = open_file(ctx)
    page.fill("#words", "我只記得停下來時，那隻手在右上角。")
    page.press("#words", "Control+Enter")
    page.click("#pen")
    draw(page, "#marks")
    page.locator(".swatch").nth(1).click()
    draw(page, "#marks")
    page.click("#undo")
    page.click("#redo")
    page.click("#done")
    original = page.locator("#marks").evaluate("c=>c.toDataURL()")
    page.click("#chronicle")
    assert page.evaluate("""() => {
      const top=document.querySelector("#marks"), c=top.cloneNode(), ctx=c.getContext("2d");
      ctx.drawImage(document.querySelector("#print"),0,0);
      ctx.drawImage(top,0,0);
      return c.toDataURL()===document.querySelector(".ar-paper").toDataURL();
    }""")
    file_roundtrip(page, directory / "mine.jsonl", True)
    page.locator(".ar-sources button").nth(1).click()
    expect(page.locator(".ar-layer")).to_have_count(6)
    page.locator(".ar-layer").last.click()
    expect(page.locator(".ar-note")).to_contain_text("留白")
    page.locator(".ar-seek").press("End")
    label = page.locator(".ar-seek").get_attribute("aria-valuetext")
    assert "留給你的那一筆" in label and "第 19 筆" in label and "停頓" in label
    page.keyboard.press("Escape")
    assert original == page.locator("#marks").evaluate("c=>c.toDataURL()")
    check_capture_path(page, directory / "coalesced.jsonl")
    check_zero_duration_keys(page)
    tab = ctx.new_page()
    tab.set_viewport_size({"width": 365, "height": 810})
    tab.goto(page.evaluate("window.ATELIER_COLLECTION"))
    tab.locator(".tactile-study-btn").first.click()
    tab.locator(".brush-steps button").last.click()
    clean = tab.locator(".brush-study canvas").evaluate("c=>c.toDataURL()")
    tab.locator(".brush-actions button").first.click()
    draw(tab, ".brush-study canvas")
    final = tab.locator(".brush-study canvas").evaluate("c=>c.toDataURL()")
    assert final != clean
    tab.click(".watch-study")
    assert tab.evaluate("document.querySelector('.ar-replay').scrollWidth<=document.querySelector('.ar-replay').clientWidth")
    # The initial sweep lasts 540ms. Change the scale halfway through
    # its 680ms pause. The underlying log must remain untouched.
    tab.locator(".ar-seek").evaluate("el=>{el.value=880;el.dispatchEvent(new Event('input'))}")
    tab.locator(".ar-options select").last.select_option("2")
    assert tab.locator(".ar-seek").input_value() == "1220"
    tab.locator(".ar-options select").last.select_option("0")
    shots = []
    for layer in tab.locator(".ar-layer").all():
        layer.click()
        expect(layer).to_have_attribute("aria-pressed", "true")
        shots.append(tab.locator(".ar-paper").evaluate("c=>c.toDataURL()"))
    assert len(set(shots)) == 6
    assert clean == shots[4] and final == shots[5]
    slider = tab.locator(".ar-seek")
    slider.press("Home")
    slider.press("ArrowRight")
    slider.press("PageUp")
    assert 0 < int(slider.input_value()) < int(slider.get_attribute("max"))
    assert "停頓" in slider.get_attribute("aria-valuetext")
    slider.press("End")
    tab.click(".ar-play")
    expect(tab.locator(".ar-play")).to_have_text("暫停")
    tab.click(".ar-play")
    slider.press("End")
    file_roundtrip(tab, directory / "both.jsonl", False)
    tab.keyboard.press("Escape")
    assert tab.locator(".brush-study canvas").evaluate("c=>c.toDataURL()") == final
    # All 48 fifth stops reproduce their actual public study, including max
    # coverage, pigment mixing, reserved edge, multiply and smudged deposits.
    assert tab.evaluate("""() => {
      const make=()=>Object.assign(document.createElement('canvas'),{width:640,height:288});
      const a=make(),b=make();
      return ATELIER_CANON.filter(work=>{
        const p=AtelierStudies[work.id], log=AtelierChronicle.study(work,p);
        const clock=AtelierChronicle.timeline(log);
        AtelierReplay.renderer(log)(a.getContext('2d'),clock.at(clock.duration));
        AtelierBrush.compose(b.getContext('2d'),AtelierBrush.layers(p),4);
        return a.toDataURL()!==b.toDataURL();
      }).map(w=>w.id)
    }""") == []
    assert not errors, errors
    ctx.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--engine", choices=("chromium", "firefox", "webkit"), default="chromium")
    args = parser.parse_args()
    with sync_playwright() as pw, TemporaryDirectory() as folder:
        engine = getattr(pw, args.engine)
        binary = (shutil.which("google-chrome") or shutil.which("chromium")
                  if args.engine == "chromium" else engine.executable_path)
        with engine.launch(executable_path=binary) as browser:
            run(browser, Path(folder))
    print("PASS", args.engine, "file:// + collection, 48 final frames, six layers, pen, JSONL, keyboard, 0 requests")
