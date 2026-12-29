"""Exercise file:// viewing, accessibility, hand integrity and real WebGL 2 draw calls.

Use --benchmark for timing and --require-hardware on the target integrated GPU.
Software measurements are reported separately and cannot satisfy a hardware gate.
"""

from __future__ import annotations

import argparse
import json
import re
import shutil
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
APP = (ROOT / "dist/atelier.html").as_uri()
BENCHMARK = ROOT / "dist/spacetime-check.html"

# Require actual element instancing and record the active draw count without
# changing the geometry or rendering code.
OBSERVE = """() => {
  const gl=WebGL2RenderingContext.prototype,draw=gl.drawElementsInstanced;
  window.draws=[];
  gl.drawElementsInstanced=function(...args) {
    if (this.canvas.classList.contains('st-ribbons'))window.draws.push([args[1],args[4]]);
    return draw.apply(this,args);
  };
}"""
PROBE = """() => {
  const work=ATELIER_CANON[0];
  const p=AtelierStudies[work.id],log=AtelierMotion.view(AtelierChronicle.study(work,p),p),S=AtelierSpacetime;
  const canvas=document.querySelector('.st-ribbons'),ratio=canvas.width/canvas.clientWidth;
  const view=S.camera(canvas.width,canvas.height,640/288,-0.48,0.55);
  const g=S.mesh(log),i=Math.floor(g.count/2)*16;
  const [x,y]=view.project(g.data[i],g.data[i+1],(g.data[i+2]+g.data[i+11])/g.axis.length(1));
  return {x:x/ratio,y:y/ratio};
}"""
PEN = """bends => {
  const samples=Array.from({length:7001},(_,i)=>[20+i/20,100+(bends?25*(i%2):Math.sin(i/180)*30),i,512,0,0]);
  const paper=Object.assign(document.createElement("canvas"),{width:400,height:200});
  window.rawTestMarks=[{colour:"#701133",startMs:5,samples}];
  AtelierReplay.open({zh:false,work:ATELIER_CANON[0],marks:rawTestMarks,base:paper});
  return JSON.stringify(rawTestMarks).length;
}"""


def mode(page, name):
    page.locator(f'[data-mode="{name}"]').click()


def check_shared_clock(page):
    """The ink, lifted sheets and WebGL slice all follow the same scrubber."""
    slider = page.locator(".ar-seek")
    select = page.locator(".ar-motion")
    earlier, later = page.evaluate("""() => {
      const w=ATELIER_CANON[0], p=AtelierStudies[w.id];
      const main=AtelierChronicle.timeline(AtelierMotion.view(AtelierChronicle.study(w,p),p)).items[2];
      return [.31,.56].map(u=>Math.round(main.start+(main.end-main.start)*u));
    }""")

    def seek(t):
        slider.evaluate("(el,t)=>{el.value=t;el.dispatchEvent(new Event('input'))}", t)

    def snapshot(selector):
        return page.locator(selector).evaluate("c=>c.toDataURL()")

    seek(earlier)
    first = snapshot(".ar-paper")
    seek(later)
    second = snapshot(".ar-paper")
    assert first != second
    mode(page, "strata")
    sheets = page.locator(".st-sheet")
    at_later = snapshot(".st-focus canvas")
    assert int(slider.input_value()) == later
    assert sheets.nth(2).evaluate("s=>s.classList.contains('st-focus')")
    # In the midst of the main brush, the later layers are still blank.
    assert all(s.locator("canvas").evaluate(
        "c=>!c.getContext('2d').getImageData(0,0,c.width,c.height).data.some(Boolean)"
    ) for s in sheets.all()[3:])
    seek(earlier)
    assert snapshot(".st-focus canvas") != at_later
    seek(later)
    assert snapshot(".st-focus canvas") == at_later
    select.select_option("records")
    select.select_option("natural")
    assert int(slider.input_value()) == later and snapshot(".st-focus canvas") == at_later
    mode(page, "orbit")
    info = page.locator(".st-info")
    expect(info).to_have_attribute("data-stroke", "3")
    capture = snapshot(".st-hud")
    seek(earlier)
    page.wait_for_function("url=>document.querySelector('.st-hud').toDataURL()!==url", arg=capture)
    select.select_option("records")
    expect(info).to_have_attribute("data-stroke", re.compile("^(?:[5-9]|1[0-3])$"))
    select.select_option("natural")
    expect(info).to_have_attribute("data-stroke", "3")
    assert int(slider.input_value()) == earlier
    mode(page, "flat")
    assert snapshot(".ar-paper") == first
    slider.press("End")


def check_view(page):
    page.goto(APP + "?collection")
    page.evaluate(OBSERVE)
    page.locator(".tactile-study-btn").first.click()
    page.locator(".brush-steps button").last.click()
    pen = page.locator(".brush-actions button").first
    pen.click()
    paper = page.locator(".brush-study canvas")
    paper.scroll_into_view_if_needed()
    rect = paper.bounding_box()
    for i, (x, y) in enumerate([(0.92, 0.21), (0.97, 0.38), (0.91, 0.56)]):
        page.mouse.move(rect["x"] + rect["width"] * x, rect["y"] + rect["height"] * y)
        if i == 0:
            page.mouse.down()
    page.mouse.up()
    saved = paper.evaluate("c=>c.toDataURL()")
    page.click(".watch-study")
    panel = page.locator(".ar-content")
    expect(panel).to_have_attribute("data-view", "flat")
    assert not page.evaluate("draws.length")
    check_shared_clock(page)
    mode(page, "strata")
    expect(page.locator(".st-sheet")).to_have_count(6)
    expect(page.locator(".st-sheet.st-focus")).to_have_count(1)
    page.locator(".st-shift").press("Space")
    expect(page.locator(".st-shift")).to_have_attribute("aria-pressed", "true")
    assert len({round(b.bounding_box()["x"]) for b in page.locator(".st-sheet").all()}) == 3
    mode(page, "orbit")
    expect(panel).to_have_attribute("data-view", "orbit")
    page.wait_for_function("draws.length>0")
    assert all(n > 0 and instances > 0 for n, instances in page.evaluate("draws"))
    gl = page.locator(".st-ribbons")
    assert gl.evaluate("c=>c.getContext('webgl2').getError()") == 0
    assert int(gl.get_attribute("data-vertices")) > 2000
    for slider in panel.get_by_role("slider").all():
        assert slider.get_attribute("aria-label") and slider.get_attribute("aria-valuetext")
        for key in ("Home", "ArrowRight", "PageUp", "End", "PageDown", "ArrowLeft"):
            slider.press(key)
            assert slider.get_attribute("aria-valuetext")
    sliders = page.locator(".st-range input")
    sliders.first.press("Home")
    for _ in range(4):
        sliders.first.press("ArrowRight")
    sliders.last.press("End")
    page.locator(".ar-seek").press("End")
    expect(page.locator(".ar-seek")).to_have_attribute("aria-valuetext", re.compile(r"手繪.*段.*停頓.*秒"))
    before = gl.screenshot()
    gl.press("ArrowRight")
    gl.press("ArrowDown")
    after = gl.screenshot()
    assert before != after, "Keyboard must move the camera"
    page.click(".st-reset")
    gl.hover(position=page.evaluate(PROBE))
    expect(page.locator(".st-info")).to_have_attribute("data-hover", "true")
    # Amber vertical segment actually drawn between the hit and the paper.
    assert (
        page.locator(".st-hud").evaluate("""c=>{
      const a=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
      let best=0;
      for(let x=60;x<c.width;x++){
        let n=0;
        for(let i=x*4;i<a.length;i+=c.width*4)
          if(a[i]>228&&a[i+1]>142&&a[i+1]<205&&a[i+2]<160&&a[i+3]>50)n++;
        best=Math.max(best,n);
      }
      return best;
    }""")
        > 15
    )
    # A real tap should leave a projection after pointerup and pointerleave.
    gl.press("Home")
    expect(page.locator(".st-info")).to_have_attribute("data-hover", "false")
    gl.tap(position=page.evaluate(PROBE))
    expect(page.locator(".st-info")).to_have_attribute("data-hover", "true")
    sliders.last.press("Home")
    expect(sliders.last).to_have_attribute("aria-valuetext", "5%")
    assert gl.screenshot() != before
    page.click(".st-pigments")
    expect(page.locator(".st-pigments")).to_have_attribute("aria-pressed", "true")
    mode(page, "flat")
    assert saved == page.locator(".ar-paper").evaluate("c=>c.toDataURL()")
    mode(page, "orbit")
    gl.evaluate("c=>c.getContext('webgl2').getExtension('WEBGL_lose_context').loseContext()")
    expect(panel).to_have_attribute("data-view", "strata")
    expect(page.locator(".st-notice")).to_be_visible()
    page.keyboard.press("Escape")
    assert saved == paper.evaluate("c=>c.toDataURL()")


def check_hover_contrast(page):
    """The Studio's normal hover colour must stay off dark replay controls."""
    for selector in ('.st-modes [aria-pressed="true"]', '.ar-layer[aria-pressed="true"]', ".ar-play"):
        control = page.locator(selector)
        control.hover()
        ratio = control.evaluate(r"""button => {
          const luminance = css => {
            const [r,g,b] = css.match(/\d+/g).map(n => {
              const c = Number(n)/255;
              return c <= 0.04045 ? c/12.92 : ((c+0.055)/1.055)**2.4;
            });
            return 0.2126*r + 0.7152*g + 0.0722*b;
          };
          const style = getComputedStyle(button);
          const a = luminance(style.color), b = luminance(style.backgroundColor);
          return (Math.max(a,b)+0.05)/(Math.min(a,b)+0.05);
        }""")
        assert ratio >= 4.5, (selector, ratio)


def check_fallback(page):
    page.goto(APP + "#en")
    page.evaluate("""() => {
      const ctx=HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext=function(mode,...args){
        return mode==='webgl2'?null:ctx.call(this,mode,...args);
      };
    }""")
    page.click("#chronicle")
    check_hover_contrast(page)
    mode(page, "orbit")
    expect(page.locator(".ar-content")).to_have_attribute("data-view", "strata")
    expect(page.locator(".st-notice")).to_contain_text("WebGL 2 unavailable")
    page.click(".st-shift")
    assert page.locator(".ar-replay").evaluate("d=>d.scrollWidth<=d.clientWidth")
    mode(page, "flat")
    page.keyboard.press("Escape")


def mobile_lod(page):
    page.goto(APP)
    for bends in (False, True):
        count = page.evaluate(PEN, bends)
        before = page.evaluate("JSON.stringify(rawTestMarks)")
        mode(page, "orbit")
        panel = page.locator(".ar-content")
        expect(panel).to_have_attribute("data-reduced", "true")
        expect(panel).to_have_attribute("data-view", "strata" if bends else "orbit")
        if bends:
            expect(page.locator(".st-notice")).to_contain_text("Vertex budget")
        else:
            expect(page.locator(".st-ribbons")).to_have_attribute("data-lod", "true")
            assert int(page.locator(".st-ribbons").get_attribute("data-vertices")) <= 24000
            assert not page.evaluate(
                "document.querySelector('.ar-replay').getAnimations({subtree:true}).length"
            )
        assert page.locator(".ar-replay").evaluate("d=>d.scrollWidth<=d.clientWidth")
        mode(page, "flat")
        assert len(before) == count and before == page.evaluate("JSON.stringify(rawTestMarks)")
        page.keyboard.press("Escape")


def performance(page, args):
    fixture = BENCHMARK if BENCHMARK.exists() else ROOT / "tests/benchmark_spacetime.html"
    page.goto(fixture.as_uri())
    report = page.evaluate("opts=>runSpacetimeBenchmark(opts)", {"frames": args.frames})
    assert report["vertices"] == 20000 and not report["error"], report
    print(json.dumps(report, ensure_ascii=False), flush=True)
    if args.require_hardware:
        assert not report["software_or_unknown"], (
            "A physical desktop integrated GPU is required for this gate"
        )
        assert report["fps"] >= 55, report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--benchmark", action="store_true")
    parser.add_argument(
        "--require-hardware",
        action="store_true",
        help="Run on a desktop integrated GPU with real display timing",
    )
    parser.add_argument("--frames", type=int, default=180)
    args = parser.parse_args()
    if not 30 <= args.frames <= 3600:
        parser.error("Use 30..3600 measured frames")
    with (
        sync_playwright() as p,
        p.chromium.launch(
            headless=not args.require_hardware,
            executable_path=shutil.which("google-chrome") or shutil.which("chromium"),
            args=[] if args.require_hardware else ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
        ) as browser,
    ):
        context = browser.new_context(offline=True, has_touch=True, viewport={"width": 1280, "height": 900})
        errors = []
        context.on(
            "request", lambda r: errors.append(r.url) if r.url.startswith(("http:", "https:")) else None
        )

        def watch(page):
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.on("console", lambda m: errors.append(m.text[:300]) if m.type == "error" else None)

        context.on("page", watch)
        page = context.new_page()
        if args.benchmark or args.require_hardware:
            performance(page, args)
        check_view(page)
        page.emulate_media(reduced_motion="reduce")
        page.set_viewport_size({"width": 375, "height": 812})
        check_fallback(page)
        mobile_lod(page)
        context.close()
        assert not errors, errors
        print(
            "PASS file:// WebGL2, CSS layers, keyboard, projection, Ma, reduced motion, LOD, context loss, raw ink"
        )


if __name__ == "__main__":
    main()
