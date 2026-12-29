"""Offline brush regression at real display times. No external origins are contacted."""
import argparse
import re
import shutil
import tempfile
import zipfile
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
STUDIO = ROOT / "dist/atelier.html"
PHRASE = "兩筆，第一筆重，第二筆很輕。第二筆停在一半，別補完。"

FINAL = """async variant => {
  const c=document.createElement("canvas"); c.width=640;c.height=288;
  const ctx=c.getContext("2d",{willReadFrequently:true});
  const out=[];
  for (const w of ATELIER_CANON) {
    const p=AtelierStudies[w.id],raw=AtelierChronicle.study(w,p);
    const s=AtelierMotion.view(raw,p,variant), clock=AtelierChronicle.timeline(s);
    const paint=AtelierReplay.renderer(s);
    paint(ctx,clock.at(clock.duration));
    const data=ctx.getImageData(0,0,640,288).data;
    const sha=await crypto.subtle.digest('SHA-256',data);
    out.push(Array.from(new Uint8Array(sha)));
  }
  return out;
}"""

GESTURE = """async () => {
  const compose = raw=>AtelierReading.compose(raw,ATELIER_CANON,ATELIER_NOTES);
  const render = m=>AtelierPrint.draw(document.createElement('canvas'),m,0,480);
  const raw = en=>'兩筆。'+en+'。';
  const read = c=>c.getContext('2d').getImageData(0,0,c.width,c.height).data;
  const positive = read(render(compose(raw('第二筆停在一半'))));
  const negative = read(render(compose(raw('第二筆不要停在一半'))));
  const normal = read(render(compose('兩筆。')));
  const leftHeavy = read(render(compose(raw('第一筆重，第二筆很輕'))));
  const rightHeavy = read(render(compose(raw('第一筆很輕，第二筆重'))));
  const totals = [0,0,0,0], report={totals, left:0, prefix:0, tail:0, negative:0};
  for(let k=0;k<normal.length;k+=4) {
    const half = (k/4)%480 < 240 ? 0 : 1;
    totals[half] += 255-leftHeavy[k];
    totals[2+half] += 255-rightHeavy[k];
    if(normal[k]!==negative[k]) report.negative++;
    if(positive[k]!==negative[k]) {
      if(!half) report.left++;
      else if(Math.floor(k/4/480)<230) report.prefix++;
      else report.tail++;
    }
  }
  const m=compose('遠山。兩筆，第一筆慢，第二筆往左。第二筆停一下，再繼續。雨。');
  const sheet=render(m), frame=document.createElement('canvas');
  frame.width=sheet.width;frame.height=sheet.height;
  const s=await AtelierGestureView.prepare({model:m,edition:0,sheet});
  const at=ms=>{s.draw(frame.getContext('2d',{willReadFrequently:true}),ms);return frame.toDataURL()};
  const mid=at(579);at(s.duration);at(108);
  report.seek=at(579)===mid;
  const {start,pass}=s.items[1];
  report.hold=pass.hold>0&&at(start+pass.pivot)===at(start+pass.pivot+pass.hold);
  report.end=at(s.duration)===sheet.toDataURL();
  const seq = new Set();
  for (let t=0;t<s.items[0].end;t+=33) seq.add(at(t));
  report.steps=seq.size;
  return report;
}"""

CHECK_SEAL = """async () => {
    const w=ATELIER_CANON[0];
    const log=AtelierChronicle.study(w,AtelierStudies[w.id]);
    const bytes=await AtelierChronicle.serialize(log);
    const {root}=await AtelierChronicle.deserialize(bytes);
    const rejects=async (bytes,expected=null)=>{
      try { await AtelierChronicle.deserialize(bytes,expected); return false; } catch {return true}
    };
    return [root,!!globalThis.crypto?.subtle,
      await rejects(bytes.replace(root,'0'.repeat(64))),
      await rejects(bytes.slice(0,bytes.lastIndexOf('{'))),await rejects(bytes,'0'.repeat(64))];
}"""


def check(page, tmp):
    frozen = ROOT / "docs/brush-audit/atelier-brush-demo-v3.0.0.zip"
    with zipfile.ZipFile(frozen) as z:
        control = tmp / "demo.html"
        control.write_bytes(z.read("demo.html"))
    page.goto(control.as_uri())
    reference = page.evaluate(FINAL, "natural")
    assert len(reference) == 48
    page.goto(STUDIO.as_uri())
    for variant in ("natural", "press", "phrase"):
        assert page.evaluate(FINAL, variant) == reference, variant
    print("PASS 48 × 3 terminal frames match the frozen v3 renderer")
    report = page.evaluate(GESTURE)
    assert not any(report[k] for k in ("left", "prefix", "negative")), report
    assert report["tail"] > 200 and report["steps"] > 25, report
    ll, lr, rl, rr = report["totals"]
    assert ll > rl and rr > lr, report
    assert report["end"] and report["seek"] and report["hold"], report
    print("PASS same paper, same path prefix, swapped pressure, held tip and seek", report)
    page.fill("#words", PHRASE)
    page.click("#make")
    expect(page.locator("#original")).to_have_text(PHRASE)
    expect(page.locator("#decisions")).to_contain_text("第2筆輕觸，停在一半")
    page.evaluate("""() => {
      const ctx=document.querySelector('#marks').getContext('2d');
      ctx.fillStyle='#123456';ctx.fillRect(340,670,52,9);
      window.originalHand=ctx.canvas.toDataURL();
    }""")
    page.click("#gesture")
    expect(page.locator("#gesture-play")).to_be_enabled(timeout=30000)
    assert page.locator("#gesture-seek").input_value() == "0"
    page.locator("#gesture-seek").press("ArrowRight")
    assert page.locator("#gesture-seek").input_value() == "1"
    page.select_option("#gesture-which", "1")
    page.click("#gesture-single")
    expect(page.locator("#gesture-play")).to_have_text("播放", timeout=9000)
    assert page.evaluate("""() => {
      const c=id=>document.getElementById(id).toDataURL();
      return c('print')===c('gesture-paper') && c('marks')===originalHand &&
        document.querySelector('#gesture-paper + canvas').toDataURL()===originalHand;
    }""")
    page.set_viewport_size({"width": 360, "height": 760})
    assert page.eval_on_selector("#gesture-view", "d=>d.scrollWidth<=d.clientWidth")
    page.keyboard.press("Escape")
    expect(page.locator("#gesture-view")).to_have_count(0)
    print("PASS 1500 px sheet, hand isolation, keyboard and 360 px layout")
    roots = []
    html = STUDIO.read_text(encoding="utf-8")
    for url in [STUDIO.as_uri(), "http://127.0.0.1/", "https://atelier.test/", "http://atelier.test/"]:
        if url.startswith("http"):
            page.route(url, lambda route: route.fulfill(content_type="text/html", body=html), times=1)
        page.goto(url)
        root, native, *denials = page.evaluate(CHECK_SEAL)
        assert all(denials), url
        if url == "http://atelier.test/":
            assert not native, url
        roots.append(root)
    assert len(set(roots)) == 1, roots
    print("PASS file, intercepted loopback, HTTPS, HTTP without Web Crypto", roots[0])


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--engine", choices=("chromium", "webkit", "firefox"), default="chromium")
    args = ap.parse_args()
    with sync_playwright() as pw, tempfile.TemporaryDirectory() as tmp:
        engine = getattr(pw, args.engine)
        path = shutil.which("google-chrome") if args.engine == "chromium" else engine.executable_path
        with engine.launch(executable_path=path) as browser:
            page = browser.new_page(locale="zh-TW", reduced_motion="reduce")
            errors = []
            page.on("pageerror", lambda exc: errors.append(str(exc)))
            page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
            page.route(re.compile("^https?://"), lambda r: (errors.append(r.request.url), r.abort()))
            check(page, Path(tmp))
            assert not errors, errors
            print("PASS", args.engine, browser.version, "no outside requests")
