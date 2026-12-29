"""Additional controlled observations, not product acceptance assertions. Use only the pinned public build."""

import argparse
import hashlib
import json
import re
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

from run import STUDIO_SHA

WORDS = [
    "我想畫一座山。左邊有霧，右下角一間小屋。",
    "三筆，最後一筆停在一半，不要補完。下面是一片海。",
    "星期三是濕的，樓梯往海底長，窗外有一條紅線。",
]
MASTER = "fan-kuan-travelers-1000"
TIMES = [0, 1800, 3194, 4656, 5500, 11000, 11385]


def draft(browser, studio, text, thumbnails):
    page = browser.new_page(offline=True, reduced_motion="reduce", viewport={"width": 1380, "height": 980})
    page.goto(studio.as_uri())
    page.fill("#words", text)
    page.click("#make")
    expect(page.locator("#reading")).to_be_visible(timeout=35000)
    page.select_option("#artist-select", MASTER)
    expect(page.locator("#print")).to_have_attribute("data-artist", MASTER, timeout=35000)
    expect(page.locator("#piece")).to_have_attribute("aria-busy", "false", timeout=35000)

    def stamp(selector):
        return page.locator(selector).evaluate("""async c => {
          const data = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
          const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
          return Array.from(bytes, x => x.toString(16).padStart(2, '0')).join('');
        }""")

    output = {"words": text, "draft": stamp("#print"), "excerpts": [], "proof": [], "replay": []}
    if thumbnails is not None:
        thumbnails.append(page.locator("#print").evaluate("""c => {
          const small=document.createElement('canvas');
          small.width=400; small.height=Math.round(400*c.height/c.width);
          small.getContext('2d').drawImage(c,0,0,small.width,small.height);
          return small.toDataURL();
        }"""))
    page.click("#process")
    for _ in range(20):
        output["excerpts"].append(page.inner_text("#excerpt"))
        output["proof"].append(stamp("#proof"))
        if not page.is_enabled("#later"):
            break
        page.click("#later")
    page.keyboard.press("Escape")
    page.click("#chronicle")
    expect(page.locator(".ar-motion")).to_have_value("natural")
    for t in TIMES:
        page.locator(".ar-seek").evaluate(
            """(el,t) => {el.value = t; el.dispatchEvent(new Event('input', {bubbles:true}));}""", t)
        output["replay"].append(stamp(".ar-paper"))
    with page.expect_download() as download:
        page.locator(".ar-io button").first.click()
    output["jsonl"] = hashlib.sha256(Path(download.value.path()).read_bytes()).hexdigest()
    page.close()
    return output


def figures(browser, studio, folder, thumbnails):
    here = Path(__file__).resolve().parent
    page = browser.new_page(offline=True, viewport={"width": 1152, "height": 944})
    page.goto((here / "demo.html").as_uri())
    page.evaluate("document.fonts.ready")
    top = page.locator(".sheets").bounding_box()["y"]
    end = page.locator(".cases").bounding_box()["y"]
    page.screenshot(path=folder / "turn.jpg", quality=92, clip=dict(x=32, y=top-8, width=1088, height=end-top))
    page.goto(studio.as_uri())
    words = (here / "phrases.txt").read_text(encoding="utf-8").splitlines()
    examples = [words[i-1] for i in (8, 12, 13, 9, 10, 22, 6, 7, 15)]
    images = page.evaluate("""texts => texts.map(text => {
        const c=document.createElement('canvas');
        c.getContext('2d',{alpha:false,willReadFrequently:true});
        AtelierPrint.draw(c,AtelierReading.compose(text,ATELIER_CANON,ATELIER_NOTES),0,600);
        return c.toDataURL();
    })""", examples)
    page.goto("about:blank")
    page.set_content("""<style>
      *{margin:0}body{font:18px/1.6 "Noto Sans CJK TC",sans-serif;color:#174139;background:#f7f5ee}
      article{display:grid;gap:12px;grid-template-columns:repeat(3,360px);width:1104px}
      img{display:block;width:360px}p{padding:9px 0 10px 8px}
    </style><article></article>""")
    for name, data, captions in (("descriptions", thumbnails, []), ("ordinals", images, examples)):
        page.evaluate("""async ([images,labels]) => {
            const wall=document.querySelector('article');
            wall.replaceChildren();
            for (const [i,src] of images.entries()) {
                const div=document.createElement('section'), img=new Image();
                img.src=src;
                await img.decode();
                div.append(img);
                if (labels[i]) {
                    const p=document.createElement('p');
                    p.textContent=labels[i];
                    div.append(p);
                }
                wall.append(div);
            }
            await document.fonts.ready;
        }""", [data, captions])
        page.locator("article").screenshot(path=folder / f"{name}.jpg", quality=92)
    page.close()


HAND = """async () => {
  const C = AtelierChronicle, M = AtelierMotion;
  const a = [[20,65,0,.06],[54,38,80,.95],[59,29,100,.71],[82,75,250,.1],[136,32,400,0]];
  const b = a.map(([x,y,t,p],i) => [x,y,t,i===4?0:1-p]);
  function capture(seq) {
    const mark = {colour:'#182433'};
    for (const [x,y,dt,pressure] of seq)
      C.capture(mark, {timeStamp:1500+dt,pressure,tiltX:8,tiltY:-12}, [x,y]);
    return mark;
  }
  const hand = pts => C.appendMarks(C.studio(170,100),[capture(pts)]);
  const result = {};
  for (const mode of ['studio','collection']) {
    const w = ATELIER_CANON[0], p = AtelierStudies[w.id];
    const log = pts => mode === 'studio' ? hand(pts) : C.appendMarks(C.study(w,p),[capture(pts)]);
    const source = [log(a),log(b)];
    const views = source.map(r=>M.view(r,p));
    const mesh = views.map(v => AtelierSpacetime.mesh(v).data);
    const sample = (v,t) => {
      const c=document.createElement('canvas'),clock=C.timeline(v);
      c.width=v.header.width; c.height=v.header.height;
      AtelierReplay.renderer(v)(c.getContext('2d'),clock.at(clock.duration-400+t));
      return c.toDataURL();
    };
    const data=await Promise.all(source.map(r=>C.serialize(r)));
    result[mode]={
      timing:[0,20,80,110,180,260,380,400].map(t=>[t,sample(views[0],t)===sample(views[1],t)]),
      differentFiles:data[0]!==data[1], differentRibbons:mesh[0].some((v,i)=>v!==mesh[1][i]),
      exact:JSON.stringify((await C.deserialize(data[0])).strokes.at(-1).samples)===
            JSON.stringify(source[0].strokes.at(-1).samples)
    };
  }
  const sparse=[[20,30,0,.2],[20,30,200,.65],[20,30,200,.2],[140,30,600,0]];
  const held=[...sparse.slice(0,3),[20,30,560,.3],sparse.at(-1)];
  result.xAt400=[sparse,held].map(seq=>M.tip(C.timeline(M.view(hand(seq))).at(400))[0]);
  return result;
}"""


def contexts(browser, studio):
    # Intercept all simulated origins. Nothing is served on a real LAN.
    page = browser.new_page(service_workers="block")
    source = studio.read_bytes()
    urls = {"file": studio.as_uri(), "loopback": "http://127.0.0.1/atelier.html",
            "http": "http://192.0.2.8/atelier.html", "https": "https://atelier.invalid/atelier.html"}

    def intercept(route):
        if route.request.url in urls.values():
            route.fulfill(body=source, content_type="text/html; charset=utf-8")
        else:
            route.abort()

    page.route(re.compile(r"^https?://"), intercept)
    page.goto(urls["file"])
    data = page.evaluate("""() => {const w=ATELIER_CANON[0]; return AtelierChronicle.serialize(
        AtelierChronicle.study(w,AtelierStudies[w.id]))}""")
    result = {"hand": page.evaluate(HAND)}
    for kind, url in urls.items():
        page.goto(url)
        result[kind] = page.evaluate("""async bytes=>{
          const C=AtelierChronicle, w=ATELIER_CANON[0], p=AtelierStudies[w.id], raw=C.study(w,p);
          const r={secure:isSecureContext, subtle:!!crypto.subtle,
            coalesced:typeof PointerEvent.prototype.getCoalescedEvents==='function',
            videoEncoder:typeof VideoEncoder==='function'};
          const c=document.createElement('canvas'), v=AtelierMotion.view(raw,p);
          c.width=640; c.height=288;
          const draw=AtelierReplay.renderer(v), clock=C.timeline(v), ctx=c.getContext('2d');
          draw(ctx,clock.at(0)); const first=c.toDataURL(); draw(ctx,clock.at(4800));
          r.draw=first!==c.toDataURL();
          try { r.save=await C.serialize(raw)===bytes; } catch(e) { r.save=e.message; }
          try { r.open=(await C.deserialize(bytes)).strokes.length===19; } catch(e) { r.open=e.message; }
          return r;
        }""", data)
    page.close()
    return result


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("studio", type=Path)
    cli.add_argument("--engine", choices=("chromium", "firefox", "webkit"), default="chromium")
    cli.add_argument("--figures", type=Path, help="new folder for the three figures (Chromium only)")
    args = cli.parse_args()
    if args.figures and args.engine != "chromium":
        cli.error("--figures requires Chromium")
    studio = args.studio.resolve()
    if hashlib.sha256(studio.read_bytes()).hexdigest() != STUDIO_SHA:
        raise SystemExit("Please use the v3.0.0 release HTML")
    with sync_playwright() as pw:
        engine = getattr(pw, args.engine)
        with engine.launch(**({"executable_path": engine.executable_path} if args.engine == "webkit" else {})) as b:
            report = {"engine": args.engine, "version": b.version, "contexts": contexts(b, studio)}
            if args.engine == "chromium":
                thumbs = [] if args.figures else None
                report.update(times=TIMES, drafts=[draft(b, studio, s, thumbs) for s in WORDS])
                if args.figures:
                    args.figures.mkdir(parents=True, exist_ok=False)
                    figures(b, studio, args.figures, thumbs)
            print(json.dumps(report, indent=2, ensure_ascii=False))
