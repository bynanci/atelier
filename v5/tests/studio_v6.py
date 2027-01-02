"""Run the new Studio checks against the standalone offline file.

Use --benchmark for the default hardware path or --software-benchmark for SwiftShader diagnostics.
WebKit/Firefox always exercise the Canvas fallback and colour controls.
"""
import argparse
import hashlib
import json
from pathlib import Path
import shutil
from playwright.sync_api import expect, sync_playwright

HTML = Path(__file__).resolve().parents[2] / "dist/v5/atelier.html"
SHADER_FLAGS = ["--enable-unsafe-webgpu", "--enable-unsafe-swiftshader", "--use-angle=swiftshader",
                "--enable-features=Vulkan", "--use-vulkan=swiftshader", "--disable-vulkan-surface"]

PRECISION = """async () => {
  const A = AtelierWetGPU, F = AtelierWetfield;
  // The kernel stores next/255, then readState scales binary16 back by 255.
  // Both probes are normal numbers with ten stored fraction bits. Check only
  // the two adjacent encodings around the ideal value, never a wider epsilon.
  function matches(actual, target, format) {
    if (format === 'rgba8unorm') return actual === Math.round(target);
    const unit = 2 ** (Math.floor(Math.log2(target / 255)) - 10);
    const index = target / (255 * unit);
    return actual === Math.floor(index) * unit * 255 ||
           actual === Math.ceil(index) * unit * 255;
  }
  // The Windows and software observations straddle the same target. Reject
  // either neighbour outside that pair, a rounded byte, or a non-finite read.
  const feedback = value => matches(value, 167.2, 'rgba16float');
  if (![167.0947265625,167.21923828125].every(feedback) ||
      [1341*255/2048,1344*255/2048,167,167.2,NaN,Infinity].some(feedback) ||
      matches(0,.12,'rgba16float') || matches(.12001276016235352,.12,'rgba8unorm'))
    throw Error('precision controls');
  const memory = A.layout(1920,1080,true).bytes;
  if(memory > 192*1024*1024) throw Error('memory');
  const settings = {w:9,h:9,rate:0,seep:0};
  const results = {memory};
  const feature=(await navigator.gpu.requestAdapter()).features.has('float32-filterable');
  for(const format of ['rgba16float','rgba8unorm']){
    const engine = await A.gpuField(settings,format);
    try {
      if(engine.float32Filterable!==feature) throw Error('feature probe');
      const data = new Uint8Array(9*9*4);
      data.set([180,150,0,0],40*4);
      engine.step(data);
      const first = (await engine.readState())[160];
      // The first step has no neighbours or ink feedback. 180 - 6% uptake - 2.
      if (!matches(first, 167.2, format)) throw Error(format + ' feedback ' + first);
      engine.reset();
      data.set([0,1,0,2],160);
      engine.step(data);
      data.fill(0);
      engine.step(data);
      const residue = (await engine.readState())[163];
      if (!matches(residue, .12, format)) throw Error(format + ' trace ' + residue);
      results[format] = {first,residue};
    } finally { engine.close(); }
  }
  // An odd row stride with a partial second transfer catches padding and
  // row-offset errors. Exercise all four edges, a blot, reset and replay.
  const w=19,h=543;
  const layout=A.layout(w,h,true);
  if(layout.rowBytes%256 || Math.ceil(h/layout.rows)!==2 ||
     Math.ceil(1080/A.layout(1920,1080,true).rows)!==2) throw Error('staging layout');
  for (const format of ['rgba16float','rgba8unorm']) {
    const engine=await A.gpuField({w,h,rate:.3,seep:.42},format);
    const data=new Uint8Array(w*h*4);
    async function exercise(){
      for(let tick=0;tick<6;tick++) {
        for(let i=0;i<w*h;i++) {
          const deposit=tick===0 && (i<w || i>=w*(h-1) || i%w===0 || i%w===w-1);
          data.set([deposit?180:0,deposit?150:0,i%256,tick===5?2:0],i*4);
        }
        engine.step(data);
      }
      const raw=await engine.readState(), display=await engine.read();
      if(display.length!==data.length || !display.every((v,i)=>v===Math.round(Math.min(255,raw[i]))))
        throw Error(format+' display or row padding');
      if(!display[3] || !display[display.length-1] || !display[4*(w+1)+3] || display[4*(270*w+9)+3])
        throw Error(format+' reflected edge or dry centre');
      return raw;
    }
    try {
      const a=await exercise();
      engine.reset();
      const b=await exercise();
      if(!a.every((v,i)=>v===b[i]))throw Error(format+' reset');
    } finally { engine.close(); }
  }
  const p=AtelierStudies[ATELIER_CANON[0].id];
  const log=AtelierChronicle.study(ATELIER_CANON[0],p);
  const view=AtelierMotion.view(log,p);
  const one=F.source(view,null,1), two=F.source(view,null,2);
  if(one.w!==640||one.h!==288||two.w!==1280||two.h!==576) throw Error('grid');
  let pending=0,peak=0,drains=0
  const engine={
    name:'bounded',step(){peak=Math.max(peak,++pending)},reset(){},close(){},
    async settle(){pending=0;drains++},read(){pending=0;return new Uint8Array(4*one.w*one.h)},
  }
  await F.solver(one,engine).read(64*10)
  if(peak!==4 || drains!==2)throw Error('unbounded wet uploads')
  return {...results,float32Filterable:feature,peak};
}"""

BRUSH = """async () => {
  const values = [...new Set(ATELIER_CANON.flatMap(w=>w.palette.map(p=>p.hex)))];
  const mixer = AtelierV5;
  let pairs=0;
  for(const a of values) {
    if(mixer.glaze(a,'#6c3455',1e-8)!==a.toLowerCase()) throw Error('jump '+a);
    if(mixer.mix(a,a)!==a.toUpperCase()) throw Error('same '+a);
    for(const b of values) for(const p of [.1,.23,.5]) {
      if(mixer.mix(a,b,p)!==mixer.mix(b,a,1-p)) throw Error('order');
      pairs++;
    }
  }
  let studies=0;
  for(const work of ATELIER_CANON) {
    const p=AtelierStudies[work.id], raw=AtelierChronicle.study(work,p);
    AtelierChronicle.appendMarks(raw,[{colour:'#112233',samples:[[2,3,0,15,2,3],[7,8,42,100,0,0]]}]);
    const before=await AtelierChronicle.serialize(raw);
    const trial=AtelierMotion.view(raw,p,'hairs'), normal=AtelierMotion.view(raw,p);
    const contact=s=>JSON.stringify(s.strokes[2].strands);
    if(contact(trial)===contact(normal)||contact(trial)!==contact(AtelierMotion.view(raw,p,'hairs'))) throw Error('trial '+work.id);
    if(JSON.stringify(trial.strokes.at(-1).samples)!==JSON.stringify(raw.strokes.at(-1).samples)) throw Error('pen');
    if(before!==await AtelierChronicle.serialize(raw)) throw Error('bytes');
    studies++;
  }
  return {colours:values.length,pairs,studies};
}"""

BENCHMARK = """async () => {
  const w=1920, h=1080, wet=await AtelierWetGPU.gpuField({w,h,rate:.3,seep:.42});
  try {
    const data=new Uint8Array(w*h*4);
    for(let k=0;k<data.length;k+=4) data.set([8,3,k&255,0],k);
    const samples=[];
    for(let i=0;i<150;i++){
      const before=performance.now();
      wet.step(data);
      await wet.settle();
      if(i>=30) samples.push(performance.now()-before);
    }
    const start=performance.now();
    await wet.read();
    const readback=performance.now()-start;
    const sorted=samples.slice().sort((a,b)=>a-b);
    const adapter=await navigator.gpu.requestAdapter();
    return {adapter:adapter?.info?.description,architecture:adapter?.info?.architecture,
      vendor:adapter?.info?.vendor,fallback:adapter?.info?.isFallbackAdapter,
      browser:navigator.userAgent,backend:wet.name,w,h,bytes:wet.allocation,
      p50:sorted[59],p95:sorted[113],readback,samples};
  } finally {wet.close()}
}"""


def check_diagnostic(page):
    # This run deliberately uses Chromium SwiftShader. Check privacy and
    # audio diagnostics even though no physical timing can be recorded.
    page.goto((HTML.parent/"docs/quiet-studio/v6/device-bench.html").as_uri())
    page.click("#run")
    expect(page.locator("#save")).to_be_enabled(timeout=150000)
    report=json.loads(page.locator("#json").text_content())
    assert report["platform"]["isSoftwareAdapter"] is True
    assert report["wetfield1080p"]["measuredSteps"]==report["wetfield8bit"]["measuredSteps"]==0
    assert report["wetfield1080p"]["shaderProfile"]==report["wetfield8bit"]["shaderProfile"]=="d2q9-unrolled-16x4-dryskip"
    film=report["playback"]
    assert film["mp4AacPlayable"]==(film["mp4Stage"]=="passed")
    assert film["webmOpusPlayable"]==(film["webmStage"]=="passed")
    if film["mp4Stage"]=="profile":
        assert film["mp4AacProfile"] is None and film["mp4Seeks"]==0
        assert "無可用音訊設定" in page.locator("#mp4").inner_text()
    if film["mp4AacPlayable"]:
        assert film["mp4Seeks"]==6 and film["mp4AacProfile"]
    assert page.locator("#advice").is_visible()==(film["webmOpusPlayable"] and not film["mp4AacPlayable"])
    page.click("#lang")
    assert json.loads(page.locator("#json").text_content())==report
    print("PASS offline diagnostic",film["mp4Stage"],film["webmStage"],flush=True)


def check_magnifier(page, url):
    page.goto(url)
    expect(page.locator("#experiment")).to_be_visible(timeout=20000)
    assert page.locator("canvas").count()==3
    result=page.evaluate("""() => {
      const slider=document.querySelector('#slider')
      const d=JSON.parse(document.querySelector('#study').textContent)
      const check=document.querySelector('#changes')
      const revised=document.querySelector('#revised')
      let examined=0,resumed=0
      for (let trial=0;trial<4;trial++) {
        for (const i of d.points.keys()) {
          slider.value=i
          slider.dispatchEvent(new Event('input'))
          if(i>=d.first && i<=d.last){
            const still=Array.from(document.querySelectorAll('figcaption'),c=>c.classList.contains('flat'))
            const frozen=!revised.checked || !d.points[i].changes[3]
            if (String(still)!==[false,frozen,false].join(',')) throw Error('unverified pause '+i)
            if (!frozen) resumed++
            examined++
          }
        }
        check.click()
        if(trial%2) revised.click()
      }
      document.querySelector('#jump').click()
      if(slider.valueAsNumber!==d.first || d.points.length!==20) throw Error('wrong study')
      return {examined,resumed,duration:d.duration}
    }""")
    assert result==dict(examined=44,resumed=16,duration=183333)
    page.locator("#play").click()
    expect(page.locator("#slider")).not_to_have_value("4")
    page.locator("#jump").click()
    expect(page.locator("#slider")).to_have_value("4")
    page.locator("#box").uncheck()
    assert page.locator(".focus:visible").count()==0
    for w in (360,1152):
        page.set_viewport_size({"width":w,"height":864})
        assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth"),w
    print("PASS 20-step loupe with both AVC samples, raw and delta views and no horizontal overflow",flush=True)


def check_moment(page, url):
    """An earlier picture may leave the studio. Its words and history may not."""
    def preview(parent, planes):
        page.click(parent + " .keep-moment")
        dialog = page.locator(".moment-preview[open]")
        expect(dialog.locator("a")).to_be_visible(timeout=15000)
        assert dialog.evaluate("""(d, selector) => {
          const img = d.querySelector('img'), c = document.createElement('canvas')
          const layers = [...document.querySelectorAll(selector)]
          c.width = layers[0].width
          c.height = layers[0].height
          if (img.src !== d.querySelector('a').href ||
              img.naturalWidth !== c.width || img.naturalHeight !== c.height) return false
          const ctx = c.getContext('2d', {willReadFrequently:true, alpha:false})
          for (const layer of layers) ctx.drawImage(layer,0,0)
          const before = ctx.getImageData(0,0,c.width,c.height).data
          ctx.drawImage(img,0,0)
          const after = ctx.getImageData(0,0,c.width,c.height).data
          return before.every((v,i) => v === after[i]) && d.scrollWidth <= d.clientWidth
        }""", planes)
        return dialog

    def save(selector):
        with page.expect_download() as result:
            page.click(selector)
        return result.value.path().read_bytes()

    page.goto(url)
    page.fill("#words", "一盞燈。紅色的月亮。改成藍色。別畫燈。")
    page.click("#make")
    expect(page.locator("#original")).to_be_visible(timeout=30000)
    expect(page.locator("#perspective")).to_be_hidden()
    expect(page.locator("#decisions")).to_be_hidden()
    page.click("#process")
    expect(page.locator("#excerpt")).to_have_text("紅色的月亮")
    original = page.locator("#print").evaluate("c=>c.toDataURL()")
    dialog = preview("#story", "#proof")
    digest = dialog.locator("img").evaluate("""async img => {
      const bytes = await (await fetch(img.src)).arrayBuffer()
      return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)))
    }""")
    data = save(".moment-preview a")
    assert hashlib.sha256(data).digest() == bytes(digest)
    assert data.startswith(b"\x89PNG\r\n\x1a\n")
    offset, chunks = 8, []
    while offset < len(data):
        chunks.append(data[offset+4:offset+8])
        offset += 12 + int.from_bytes(data[offset:offset+4], "big")
    assert offset == len(data) and set(chunks) == {b"IHDR", b"IDAT", b"IEND"}
    page.keyboard.press("Escape")
    page.click("#later")
    expect(page.locator("#excerpt")).to_have_text("改成藍色")
    assert page.locator("#proof").evaluate("c=>c.toDataURL()") == original
    page.keyboard.press("Escape")
    page.locator("#noteTitle button").press("Enter")
    expect(page.locator("#perspective")).to_be_visible()
    expect(page.locator("#decisions")).to_be_visible()
    assert page.locator("#print").evaluate("c=>c.toDataURL()") == original

    page.click("#start")
    page.fill("#words", "兩筆，第一筆重，第二筆很輕。第二筆停在一半，別補完。")
    page.click("#make")
    page.click("#pen")
    expect(page.locator("#perspective")).to_be_hidden()
    page.click("#marks")
    page.click("#done")
    hand = page.locator("#marks").evaluate("c=>c.toDataURL()")
    page.click("#en")
    page.click("#gesture")
    page.click("#gesture-play", timeout=30000)
    dialog = preview("#gesture-view", ".gesture-page canvas")
    expect(dialog.locator("h2")).to_have_text("Just this moment")
    dialog.locator("button").click()
    expect(page.locator("#gesture-play")).to_have_text("Play")
    page.click("#gesture-close")
    page.click("#chronicle")
    log = '.ar-io button:has-text("JSONL")'
    before = save(log)
    page.locator(".ar-seek").press("Home")
    preview(".ar-replay", ".ar-paper")
    page.keyboard.press("Escape")
    assert save(log) == before
    page.click('[data-mode="strata"]')
    expect(page.locator(".ar-replay .keep-moment")).to_be_hidden()
    page.click(".ar-close")
    assert page.locator("#marks").evaluate("c=>c.toDataURL()") == hand
    print("PASS chosen paper pixels, preview bytes, PNG chunks, unchanged final page, hand and JSONL", flush=True)


def run(engine, benchmark=False, software=False):
    with sync_playwright() as pw:
        runner = getattr(pw, engine)
        options = {}
        if engine == "chromium":
            options.update(executable_path=shutil.which("google-chrome") or shutil.which("chromium"),
                           args=[] if benchmark else SHADER_FLAGS)
        with runner.launch(**options) as browser:
            page = browser.new_page(viewport={"width": 1152,"height": 864}, reduced_motion="reduce")
            errors = []
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.on("console", lambda msg: errors.append(msg.text) if msg.type == "error" else None)
            # A loopback secure context lets CI exercise WebGPU even on hosts
            # whose browser policy disables file://. Fulfil the only allowed
            # navigation from local bytes, without a server or a network.
            url = "http://127.0.0.1/atelier.html"
            def local(route):
                if route.request.url==url+"?lens" and route.request.is_navigation_request():
                    route.fulfill(path=HTML.parent/"docs/quiet-studio/v6/lens.html",content_type="text/html; charset=utf-8")
                elif route.request.url==url and route.request.is_navigation_request():
                    route.fulfill(path=HTML, content_type="text/html; charset=utf-8")
                else:
                    errors.append(route.request.url)
                    route.abort()
            page.route("http://**/*",local)
            page.route("https://**/*",local)
            page.goto(url)
            page.set_default_timeout(45000)
            print("PASS", engine, page.evaluate(BRUSH), flush=True)
            sound = page.evaluate("""() => {
              const rate = 16000
              const impulses = Float64Array.from({length:rate*6},(_,i)=>
                i%4000>=1800 && i%4000<2300 ? 0.4*Math.sin(2*Math.PI*900*i/rate):0)
              const tone = Float64Array.from({length:rate},(_,i)=>
                i<9600 ? 0 : Math.round(32767*0.6*Math.sin(Math.PI*i/2))/32768)
              const a=AtelierMedia.analyzeAudioPCM(impulses,rate)
              const b=AtelierMedia.analyzeAudioPCM(tone,rate)
              return [a.onset_rate,b.ma_ratio,b.spectral_centroid,b.spectral_flatness]
            }""")
            assert sound[:2] == [4,0.6] and abs(sound[2]-4000)<30 and 0<=sound[3]<.04, sound
            print("PASS browser STFT",sound,flush=True)
            if engine == "chromium" or benchmark:
                print("PASS field", page.evaluate(PRECISION), flush=True)
            if benchmark or software:
                adapter=page.evaluate("""async ()=>{
                  const a = await navigator.gpu?.requestAdapter()
                  return a && {arch:a.info?.architecture,vendor:a.info?.vendor,fallback:a.info?.isFallbackAdapter}
                }""")
                if not adapter:
                    raise RuntimeError("No WebGPU adapter")
                fallback=adapter["fallback"] or adapter["arch"] in ("swiftshader","llvmpipe")
                if benchmark and (fallback or not adapter["arch"] or adapter["fallback"] is not False):
                    raise RuntimeError("Hardware result unavailable for "+json.dumps(adapter))
                result=page.evaluate(BENCHMARK)
                result["mode"]="software diagnostic" if software else "default adapter"
                if benchmark and (result.get("fallback") is not False or result["architecture"]!=adapter["arch"]):
                    raise RuntimeError("Unexpected benchmark adapter")
                print(json.dumps(result), flush=True)
            page.fill("#words", "這裡我自己來。")
            page.click("#make")
            page.click("#pen")
            canvas = page.locator("#marks")
            def draw(x):
                # Closing the dialog can restore focus and scroll the page.
                # Resolve the point relative to the canvas after layout settles.
                canvas.scroll_into_view_if_needed()
                box = canvas.bounding_box()
                # Integer CSS event positions can move >3 backing pixels on
                # a 1500 px sheet. Check the exact received point and colour.
                canvas.evaluate("""c=>c.addEventListener('pointerdown',e=>{
                  const b=c.getBoundingClientRect()
                  c.testPoint=[(e.clientX-b.left)*c.width/b.width,(e.clientY-b.top)*c.height/b.height]
                },{once:true})""")
                canvas.click(position={"x":box["width"]*x,"y":box["height"]*.5})
                return canvas.evaluate("""(c,x)=>{
                  const [u,v]=c.testPoint
                  if(Math.abs(u/c.width-x)>.004 || Math.abs(v/c.height-.5)>.004)
                    throw Error('Pointer missed the intended point')
                  return Array.from(c.getContext('2d').getImageData(Math.floor(u),Math.floor(v),1,1).data)
                }""",x)
            assert draw(.25)[3]==255
            snap = "c => c.toDataURL()"
            first = canvas.evaluate(snap)
            page.click("#trial-colour")
            expect(page.locator("#trial-sheet output")).to_have_text("#639459")
            page.select_option("#trial-sheet select","glaze")
            page.locator("#trial-sheet input[type=range]").press("Home")
            expect(page.locator("#trial-sheet output")).to_have_text("#1B3A8A")
            page.keyboard.press("Escape")
            assert canvas.evaluate(snap)==first
            page.click("#trial-colour")
            page.click("#trial-sheet .primary")
            assert canvas.evaluate(snap)==first
            # Readback pressure used to change how Chromium rasterized the
            # untouched first stroke when the next stroke was undone.
            canvas.evaluate("""c=>{
              for(let i=0;i<4;i++)c.getContext("2d").getImageData(0,0,c.width,c.height)
            }""")
            rgb=draw(.7)
            assert rgb==[99,148,89,255],rgb
            second=canvas.evaluate(snap)
            for _ in range(3):
                page.click("#undo")
                assert canvas.evaluate(snap)==first
                page.click("#redo")
                assert canvas.evaluate(snap)==second
            page.click("#undo")
            assert canvas.evaluate(snap)==first
            check_moment(page, url)
            if engine=="chromium" and not benchmark:
                # The embedded collection route is enabled only for local files.
                page.goto(HTML.as_uri()+"?collection#en")
                page.locator(".tactile-study-btn").first.click()
                page.locator(".watch-study").click()
                page.locator(".ar-material summary").click()
                page.select_option(".wf-mode","webgpu")
                expect(page.locator(".wf-grid")).to_be_disabled(timeout=15000)
                name=page.locator(".wf-plane").get_attribute("data-backend")
                assert name in ("canvas2d","webgl2"),name
                print("PASS interactive software adapter fallback",name,flush=True)
                check_diagnostic(page)
            check_magnifier(page,url+"?lens")
            assert not errors, errors
            print("PASS no network, cancel, next stroke only, exact undo",flush=True)


if __name__=="__main__":
    cli = argparse.ArgumentParser()
    cli.add_argument("--engine", choices=["chromium","webkit","firefox"], default="chromium")
    timing=cli.add_mutually_exclusive_group()
    timing.add_argument("--benchmark", action="store_true")
    timing.add_argument("--software-benchmark", action="store_true")
    args = cli.parse_args()
    if args.software_benchmark and args.engine!="chromium":
        cli.error("The software benchmark uses Chromium SwiftShader.")
    run(args.engine,args.benchmark,args.software_benchmark)
