"""Real offline Web Audio, WebGL 2 / WebGPU fields, and local fallback."""
import json
import re
import shutil
import threading
import tempfile
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
FLAGS = ["--enable-unsafe-webgpu", "--enable-unsafe-swiftshader", "--use-angle=swiftshader",
         "--enable-features=Vulkan", "--use-vulkan=swiftshader", "--disable-vulkan-surface"]
INSTRUMENT = """() => {
  window.contexts=[];
  window.AudioContext=class extends AudioContext {
    constructor(opts) {super(opts);contexts.push(this);}
  };
  window.AudioWorkletNode=class extends AudioWorkletNode {
    constructor(c,...args) {
      super(c,...args);
      window.listener=c.createAnalyser();
      this.connect(listener);
    }
  };
  window.energy=()=>{
    const a=new Float32Array(listener.fftSize);
    listener.getFloatTimeDomainData(a);
    return a.reduce((sum,v)=>sum+v*v,0);
  };
  window.renders=0;
  const put=CanvasRenderingContext2D.prototype.putImageData;
  CanvasRenderingContext2D.prototype.putImageData=function(...args){
    if(this.canvas.classList.contains('wf-plane')) renders++;
    return put.apply(this,args);
  };
  AtelierReplay.open({zh:true,work:ATELIER_CANON[0]});
}"""
PULSE = """async () => {
  const w=9, h=9, field=await AtelierWetGPU.gpuField({w,h,rate:0,seep:0});
  const empty=new Uint8Array(4*w*h);
  const drop=(x,y) => {
    const packet=empty.slice();
    packet.set([180,150,0,0],4*(y*w+x));
    return packet;
  };
  const water=async () => {
    const data=await field.read();
    return Array.from(data.filter((v,i)=>i%4===0));
  };
  try {
    field.step(drop(4,4));
    const first=await water();
    field.step(empty);
    const second=await water();
    field.step(empty);
    const third=await water();
    const dry=empty.slice();
    for(let i=3;i<dry.length;i+=4) dry[i]=1;
    field.step(dry);
    const bound=await field.read();
    field.step(empty);
    const still=await field.read();
    field.reset();
    field.step(drop(0,0));
    field.step(empty);
    const edge=await water();
    return {first,second,third,edge,dry:bound.some(Boolean)&&bound.every((n,i)=>n===still[i]&&(i%4===3||n===0))};
  } finally {field.close();}
}"""
RUN = """async name=>{
  const w=ATELIER_CANON.find(x=>x.id==='vermeer-milkmaid-1658');
  const p=AtelierStudies[w.id],raw=AtelierChronicle.study(w,p);
  const view=AtelierMotion.view(raw,p),F=AtelierWetfield;
  // Keep headless SwiftShader on the 1× reference grid. The 3× grid is a
  // physical-device measurement gate, not a software-raster CI benchmark.
  const src=F.source(view,AtelierMaterialData.physical[p.preset]);
  const api=name==='webgpu'?await AtelierWetGPU.gpuField(src):name==='webgl2'?AtelierWetGPU.glField(src):F.canvasField(src);
  const field=F.solver(src,api);
  try {
    const t=src.clock.items[2].start+1250;
    const first=await field.read(t);
    const firstHeight=src.height.slice();
    const mass=first.reduce((a,b)=>a+b,0);
    await field.read(t+280);await field.read(t-300);
    const second=await field.read(t);
    const dry=await field.read(t,F.edit([],'dry',t,src.duration));
    const blot=await field.read(t,F.edit([],'blot',t,src.duration));
    const same=first.every((n,i)=>second[i]===n);
    const clean=dry.every((n,i)=>i%4===3||!n);
    const distinct=blot.some((n,i)=>dry[i]!==n);
    const shade=new Uint8ClampedArray(first.length);
    F.shade(src,first,shade,t);
    let lights=0;
    for(let i=0;i<shade.length;i+=4) if(shade[i]===255&&shade[i+3]) lights++;
    const heightSame=firstHeight.every((v,i)=>src.height[i]===v);
    const raised=src.height.some(v=>v>0);
    const inkWork=ATELIER_CANON.find(x=>x.physical_medium?.medium_preset==='raw_xuan_ink');
    const inkPacket=AtelierStudies[inkWork.id],inkView=AtelierMotion.view(AtelierChronicle.study(inkWork,inkPacket),inkPacket);
    const inkSrc=F.source(inkView,AtelierMaterialData.physical.raw_xuan_ink);
    const blank={name:'fixture',step(){},reset(){},close(){},read(){return new Uint8Array(4*inkSrc.w*inkSrc.h)}};
    const inkField=F.solver(inkSrc,blank);
    await inkField.read(inkSrc.clock.items[2].start+128);
    const inkFlat=inkSrc.relief===0&&inkSrc.height.every(v=>v===0);
    inkField.close();
    return {name:field.name,mass,same,clean,distinct,lights,raised,heightSame,relief:src.relief,inkFlat,w:src.w,h:src.h};
  } finally {field.close()}
}"""


def check_ui(page, output):
    page.evaluate(INSTRUMENT)
    plane = page.locator(".wf-plane")
    expect(plane).to_be_hidden()
    assert page.evaluate("contexts.length===0 && renders===0")
    page.click(".ar-material summary")
    page.select_option(".wf-mode", "webgl2")
    page.click(".wf-look")
    expect(plane).to_be_visible()
    expect(plane).to_have_attribute("data-backend", "webgl2")
    start = page.evaluate("renders")
    page.wait_for_timeout(250)
    assert page.evaluate("renders") == start, "Idle wet field drew another frame"
    before = plane.evaluate("e=>e.toDataURL()")
    paper = page.locator(".ar-paper").evaluate("e=>e.toDataURL()")
    page.click(".wf-blot")
    expect(page.locator(".wf-events li")).to_have_count(1)
    assert plane.evaluate("e=>e.toDataURL()") != before
    assert page.locator(".ar-paper").evaluate("e=>e.toDataURL()") == paper
    with page.expect_download() as d:
        page.click(".wf-save")
    path = output / "event.json"
    d.value.save_as(path)
    data = json.loads(path.read_text())
    assert data["duration_ms"] > data["events"][0]["at_ms"]
    assert len(data["events"]) == 1 and data["events"][0]["kind"] == "blot"
    page.click(".wf-events li button")
    assert before == plane.evaluate("e=>e.toDataURL()")
    uploads = page.locator(".ar-material input[type=file]")
    uploads.set_input_files(path)
    expect(page.locator(".wf-events li")).to_have_count(1)
    uploads.set_input_files({"name": "edited.json", "mimeType": "application/json",
                             "buffer": path.read_bytes().replace(b"blot", b"dry")})
    expect(page.locator(".wf-status")).to_contain_text("無法核對")
    expect(page.locator(".wf-events li")).to_contain_text("吸水")
    page.select_option(".ar-motion", "records")
    expect(plane).to_be_hidden()
    page.select_option(".ar-motion", "natural")
    expect(plane).to_be_visible()
    page.select_option(".wf-mode", "off")
    expect(plane).to_be_hidden()
    sound = page.locator(".wf-sound")
    sound.click()
    expect(sound).to_have_attribute("aria-pressed", "true")
    assert page.evaluate("contexts.length") == 1
    page.click(".wf-look")
    page.click(".ar-play")
    page.wait_for_function("energy()>0.000001", timeout=5000)
    page.click(".ar-play")
    page.wait_for_function("contexts[0].state==='suspended'")
    page.emulate_media(reduced_motion="reduce")
    expect(sound).to_be_disabled()
    page.wait_for_function("contexts[0].state==='closed'")
    page.emulate_media(reduced_motion="no-preference")
    sound.click()
    expect(sound).to_have_attribute("aria-pressed", "true")
    page.keyboard.press("Escape")
    page.wait_for_function("contexts.length===2&&contexts.every(c=>c.state==='closed')")
    print("PASS no idle redraw, matching event seal, hand isolation and local friction energy, pause and teardown")


def main():
    errors = []
    class QuietHandler(SimpleHTTPRequestHandler):
        def log_message(self, *_args):
            pass
    handler = partial(QuietHandler, directory=str(ROOT / "dist/v5"))
    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        base = f"http://127.0.0.1:{server.server_port}"
        try:
            with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
                with pw.chromium.launch(executable_path=shutil.which("google-chrome") or shutil.which("chromium"),
                                        args=FLAGS) as browser:
                    context = browser.new_context(reduced_motion="no-preference")
                    page = context.new_page()
                    page.set_default_timeout(15000)
                    def block_external(route):
                        if route.request.url.startswith(base + "/"):
                            route.continue_()
                        else:
                            errors.append(route.request.url)
                            route.abort()
                    page.route(re.compile("^https?://"), block_external)
                    page.on("pageerror", lambda e: errors.append(str(e)))
                    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
                    page.goto(base + "/atelier.html")
                    for name in ["canvas2d", "webgl2", "webgpu"]:
                        report = page.evaluate(RUN, name)
                        if name == "webgpu":
                            assert report["name"].startswith("webgpu") and (report["w"], report["h"]) == (320, 144), report
                        else:
                            assert report["name"] == name and (report["w"], report["h"]) == (320, 144), report
                        assert all(report[k] for k in ("same", "clean", "distinct", "lights", "mass", "raised", "heightSame", "inkFlat")), report
                        print("PASS", report, flush=True)
                    # A 180-unit drop on a flat sheet leaves 167 after capillary
                    # uptake and evaporation. The next step streams 4/9, 1/9, 1/36
                    # before losses. At a corner the outward packets bounce back.
                    pulse = page.evaluate(PULSE)
                    def nonzero(key):
                        return {i: n for i, n in enumerate(pulse[key]) if n}
                    assert nonzero("first") == {40: 167}
                    assert nonzero("second") == {
                        30: 2, 31: 15, 32: 2, 39: 15, 40: 68, 41: 15, 48: 2, 49: 15, 50: 2,
                    }, pulse
                    assert nonzero("edge") == {0: 116, 1: 15, 9: 15, 10: 2}, pulse
                    assert pulse["third"][22] == pulse["third"][58] == 3 and pulse["dry"], pulse
                    print("PASS D2Q9 pulse, outward momentum, reflection, drying and reset", flush=True)
                    check_ui(page, Path(tmp))
                    page.evaluate("""() => {
                      Object.defineProperty(navigator, "gpu", {value:null});
                      const get=HTMLCanvasElement.prototype.getContext;
                      HTMLCanvasElement.prototype.getContext=function(type,...others) {
                        return type==='webgl2'?null:get.call(this,type,...others)
                      };
                      AtelierReplay.open({zh:false,work:ATELIER_CANON[0]});
                    }""")
                    page.click(".ar-material summary")
                    page.select_option(".wf-mode", "webgpu")
                    page.click(".wf-look")
                    expect(page.locator(".wf-plane")).to_have_attribute("data-backend", "canvas2d")
                    page.locator(".ar-seek").press("End")
                    expect(page.locator(".wf-plane")).to_be_hidden()
                    assert not errors, errors
                    print("PASS no GPU, exact dry end, 0 external requests")
        finally:
            server.shutdown()
            thread.join(timeout=5)


if __name__ == "__main__":
    main()
