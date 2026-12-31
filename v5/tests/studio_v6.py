"""Run the new Studio checks against the standalone offline file.

Use --benchmark for a local adapter run without SwiftShader override.
WebKit/Firefox always exercise the Canvas fallback and colour controls.
"""
import argparse
import json
from pathlib import Path
import shutil
from playwright.sync_api import expect, sync_playwright

HTML = Path(__file__).resolve().parents[2] / "dist/v5/atelier.html"
SHADER_FLAGS = ["--enable-unsafe-webgpu", "--enable-unsafe-swiftshader", "--use-angle=swiftshader",
                "--enable-features=Vulkan", "--use-vulkan=swiftshader", "--disable-vulkan-surface"]

PRECISION = """async () => {
  const A = AtelierWetGPU, F = AtelierWetfield;
  const memory = A.layout(1920,1080,true).bytes;
  if(memory > 192*1024*1024) throw Error('memory');
  const settings = {w:9,h:9,rate:0,seep:0};
  const results = {memory};
  for(const format of ['rgba16float','rgba8unorm']){
    const engine = await A.gpuField(settings,format);
    try {
      const data = new Uint8Array(9*9*4);
      data.set([180,150,0,0],40*4);
      engine.step(data);
      const first = (await engine.readState())[160];
      if(Math.abs(first - (format==='rgba16float' ? 167.2 : 167)) > .08) throw Error('feedback ' + first);
      engine.reset();
      data.set([0,1,0,2],160);
      engine.step(data);
      data.fill(0);
      engine.step(data);
      const residue = (await engine.readState())[163];
      if(Math.abs(residue-(format==='rgba16float'?.12:0)) > .001) throw Error('trace ' + residue);
      results[format] = {first,residue};
    } finally { engine.close(); }
  }
  const p=AtelierStudies[ATELIER_CANON[0].id];
  const log=AtelierChronicle.study(ATELIER_CANON[0],p);
  const view=AtelierMotion.view(log,p);
  const one=F.source(view,null,1), two=F.source(view,null,2);
  if(one.w!==640||one.h!==288||two.w!==1280||two.h!==576) throw Error('grid');
  return results;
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
      browser:navigator.userAgent,backend:wet.name,w,h,bytes:wet.allocation,
      p50:sorted[59],p95:sorted[113],readback,samples};
  } finally {wet.close()}
}"""


def run(engine, benchmark):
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
                if route.request.url == url and route.request.is_navigation_request():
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
            if benchmark:
                print(json.dumps(page.evaluate(BENCHMARK)), flush=True)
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
            rgb=draw(.7)
            assert rgb==[99,148,89,255],rgb
            page.click("#undo")
            assert canvas.evaluate(snap)==first
            assert not errors, errors
            print("PASS no network, cancel, next stroke only, exact undo",flush=True)


if __name__=="__main__":
    cli = argparse.ArgumentParser()
    cli.add_argument("--engine", choices=["chromium","webkit","firefox"], default="chromium")
    cli.add_argument("--benchmark", action="store_true")
    args = cli.parse_args()
    run(args.engine,args.benchmark)
