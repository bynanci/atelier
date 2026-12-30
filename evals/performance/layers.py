"""Optional 48-study Canvas2D comparison. Use only in a trusted Atelier checkout."""
import base64
import json
import shutil
import statistics
import tempfile
from pathlib import Path

from playwright.sync_api import sync_playwright

from replay import ROOT, build


def compare(pw, wasm):
    browser = pw.chromium.launch(executable_path=shutil.which("google-chrome"), args=["--disable-gpu"])
    page = browser.new_page(offline=True)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("request", lambda r: errors.append(r.url) if r.url.startswith(("http:", "https:")) else None)
    page.goto((ROOT / "README.md").as_uri())
    page.add_script_tag(path=ROOT / "gallery/study-data.js")
    js = (ROOT / "gallery/brush.js").read_text()
    before = "return texture(p, a);"
    if js.count(before) != 1:
        raise ValueError("Unknown brush renderer")
    page.add_script_tag(content=js)
    page.evaluate("""bytes => {
      const b = Uint8Array.from(atob(bytes), c => c.charCodeAt(0));
      const {buffer,render,memory}=new WebAssembly.Instance(new WebAssembly.Module(b)).exports;
      const n=640*288, o=buffer();
      const h=new DataView(memory.buffer,o,7);
      const src=new Uint8Array(memory.buffer,o+7,n), dst=new Uint8Array(memory.buffer,o+7+n,n);
      window.calls = 0;
      window.wasmTexture = (p, base) => {
        window.calls++;
        h.setUint32(0,p.seed,true); h.setUint8(4,p.dry); h.setUint8(5,p.smudge); h.setUint8(6,p.rough);
        src.set(base); render(); return dst.slice();
      };
      window.allStudies=Object.values(AtelierStudies);
    }""", wasm)
    # Use the same code and compositor, substituting only the full mask pass.
    page.add_script_tag(content=js.replace("AtelierBrush", "TrialBrush").replace(before, "return wasmTexture(p, a);"))
    if page.evaluate("allStudies.length") != 48:
        raise ValueError("Expected 48 public studies")
    rows = {"js": [], "wasm": []}
    digest = None
    for r in range(7):
        keys = list(rows)
        if r % 2:
            keys.reverse()
        for key in keys:
            measured, sha = page.evaluate("""async version => {
              const engine = version === "js" ? AtelierBrush : TrialBrush, w=640,h=288;
              const canvas=document.createElement("canvas");
              canvas.width=w; canvas.height=h;
              const ctx=canvas.getContext("2d",{willReadFrequently:true});
              const bytes=new Uint8Array(w*h*4*allStudies.length);
              const t=performance.now();
              for(let i=0;i<allStudies.length;i++){
                const stack=engine.layers(allStudies[i]);
                engine.compose(ctx,stack,4);
                bytes.set(ctx.getImageData(0,0,w,h).data,i*w*h*4);
                for(const c of stack)c.width=0;
              }
              const ms=performance.now()-t;
              const hash=await crypto.subtle.digest("SHA-256",bytes);
              return [ms,Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,"0")).join("")];
            }""",key)
            if digest and digest != sha:
                raise ValueError("RGBA mismatch")
            digest = sha
            if r:
                rows[key].append(measured)
    if page.evaluate("calls") != 7 * 48 * 2:
        raise ValueError("Expected two Rust texture passes per study")
    if errors:
        raise RuntimeError(errors)
    return {"chromium": browser.version, "works": 48, "width": 640, "height": 288,
            "rgba_sha256": digest, "samples_ms": rows,
            "median_ms": {k: statistics.median(v) for k, v in rows.items()}}


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as tmp:
        binary = build(Path(tmp).resolve(), wasm=True)
        encoded = base64.b64encode(binary.read_bytes()).decode("ascii")
    with sync_playwright() as driver:
        print(json.dumps(compare(driver, encoded), indent=2))
