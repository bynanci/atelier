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


def check_motion(page):
    """An active edge must move between events, while a pause leaves the paper alone."""
    assert page.evaluate("""() => {
      const C=AtelierChronicle, R=AtelierReplay;
      const sheet=(width,height)=>Object.assign(document.createElement('canvas'),{width,height}).getContext('2d');
      const marks=[{colour:"#171717",startMs:50,samples:[
        [10,20,0,0,0,0],[110,20,500,505,-12,36],[110,20,650,100,0,0],[110,80,720,0,-10,4]
      ]},{colour:"#171717",startMs:1500,samples:[[135,50,0,0,0,0]]}];
      const log=C.appendMarks(C.studio(160,100),marks), original=JSON.stringify(log);
      const clock=C.timeline(AtelierMotion.view(log)), pen=R.renderer(log), ctx=sheet(160,100);
      const dark=(x,y)=>ctx.getImageData(x,y,1,1).data[0]<50;
      pen(ctx,clock.at(250));
      if(!dark(55,20)||dark(66,20)||dark(110,26)) return false;
      pen(ctx,clock.at(550));
      if(!dark(110,20)||dark(110,25)) return false;
      pen(ctx,clock.at(685));
      if(!dark(110,47)||dark(110,55)) return false;
      pen(ctx,clock.at(1230));
      if(!dark(110,80)||dark(135,50)) return false;
      pen(ctx,clock.at(clock.duration));
      if(!dark(135,50)) return false;
      const final=ctx.canvas.toDataURL();
      pen(ctx,clock.at(250));
      if(dark(135,50)||dark(110,20)) return false;
      pen(ctx,clock.at(clock.duration));
      return original===JSON.stringify(log) && final===ctx.canvas.toDataURL();
    }""")
    result = page.evaluate("""() => {
      const results=[];
      for (const work of ATELIER_CANON.filter(w=>/fan-kuan|vermeer|tohaku/.test(w.id))) {
        const p=AtelierStudies[work.id],raw=AtelierChronicle.study(work,p);
        const view=AtelierMotion.view(raw,p), clock=AtelierChronicle.timeline(view);
        const ctx=Object.assign(document.createElement('canvas'),{width:640,height:288}).getContext('2d');
        const paint=AtelierReplay.renderer(view);
        const frame=t=>{paint(ctx,clock.at(t));return ctx.canvas.toDataURL()};
        for (const item of clock.items) {
          const after=frame(item.end);
          const next=clock.items[item.index+1];
          if(next && (frame(item.end+1)!==after || frame(next.start)!==after))
            results.push([work.id,item.stage,"jump between layers"]);
          const mid=item.start+.47*(item.end-item.start);
          const first=frame(mid);
          if(first===after || first===frame(mid+42) || frame(mid)!==first || frame(item.end)!==after)
            results.push([work.id,item.stage,"active edge or reverse seek"]);
        }
      }
      return results;
    }""")
    assert not result, result
    # For a long studio trace, compare the incremental checkpoint with a
    # fresh, independent render of the original recorded edges at each seek.
    assert page.evaluate("""() => {
      const rows=Array.from({length:650},(_,i)=>[15+(i%150)*1.05,55+35*Math.sin(i*.12),i*12,512,0,0]);
      const log=AtelierChronicle.appendMarks(AtelierChronicle.studio(200,100),[
        {colour:'#382035',startMs:0,samples:rows},
        {colour:'#A12300',startMs:8900,samples:rows.slice(0,20)}]);
      const sheet=()=>Object.assign(document.createElement('canvas'),{width:200,height:100}).getContext('2d');
      const paint=AtelierReplay.renderer(log), clock=AtelierChronicle.timeline(log), ctx=sheet();
      const target=sheet(), hand=sheet();
      return [15,130,900,6062,7800,9000,6102,1139,1919,9100,clock.duration].every(t=>{
        const m=clock.at(t);
        paint(ctx,m);
        hand.clearRect(0,0,200,100);
        if(m.index) AtelierReplay.drawHand(hand,log.strokes[0],rows.length,true);
        AtelierReplay.drawHand(hand,m.stroke,m.visible,true,m.blend?AtelierMotion.tip(m):null);
        target.fillStyle=log.header.paper;
        target.fillRect(0,0,200,100);
        target.drawImage(hand.canvas,0,0);
        return target.canvas.toDataURL()===ctx.canvas.toDataURL();
      });
    }""")


def check_zero_duration_keys(page):
    page.evaluate("""()=>{
      const base=Object.assign(document.createElement('canvas'),{width:160,height:80});
      const marks=[10,20,30].map((x,i)=>({
        colour:"#331111",startMs:i*50,samples:[[x,40,0,400,0,0]]
      }));
      AtelierReplay.open({zh:false,work:ATELIER_CANON[0],base,marks});
    }""")
    page.locator(".ar-options select").last.select_option("0")
    slider = page.get_by_label("Drawing time")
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
    assert "留給你的那一筆" in label and "第 5 段" in label and "停頓" in label
    expect(page.locator(".ar-motion")).to_have_value("natural")
    page.locator(".ar-motion").select_option("records")
    label = page.locator(".ar-seek").get_attribute("aria-valuetext")
    assert "留給你的那一筆" in label and "第 19 筆" in label and "停頓" in label
    page.keyboard.press("Escape")
    assert original == page.locator("#marks").evaluate("c=>c.toDataURL()")
    check_capture_path(page, directory / "coalesced.jsonl")
    check_zero_duration_keys(page)
    check_motion(page)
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
        AtelierBrush.compose(b.getContext('2d'),AtelierBrush.layers(p),4);
        return [log,AtelierMotion.view(log,p)].some(view=>{
          const clock=AtelierChronicle.timeline(view);
          AtelierReplay.renderer(view)(a.getContext('2d'),clock.at(clock.duration));
          return a.toDataURL()!==b.toDataURL();
        });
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
