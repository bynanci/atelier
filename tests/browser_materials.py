"""Exercise the real offline studio. Optional exports are separate renderer controls."""

from __future__ import annotations

import argparse
import base64
import hashlib
import math
import shutil
import sys
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import eval_visual as visual  # noqa: E402
import eval_gestures as gestures  # noqa: E402


def check_repeat_prompts(page):
    """Compare eight real local editions from each identical description, in order."""
    cases = gestures.runner.read_specs(gestures.runner.GESTURE_PATH)
    for eid in gestures.STUDIES:
        case = cases[eid]
        records = page.evaluate(
            """({prompt,repeat})=>{
              const model=AtelierReading.compose(prompt,ATELIER_CANON,ATELIER_NOTES);
              const result=[];
              const canvas=document.createElement("canvas");
              for(let edition=0;edition<repeat;edition++){
                AtelierPrint.draw(canvas,model,edition,256);
                const {width:w,height:h}=canvas;
                const d=canvas.getContext("2d").getImageData(0,0,w,h).data;
                const bins=Array(16*16).fill(0);
                // Sum visible luma edges per cell. Reject tiny grain-only differences.
                const luma=i=>.299*d[i]+.587*d[i+1]+.114*d[i+2];
                for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){
                  const i=(x+y*w)*4;
                  const edge=Math.hypot(luma(i+4)-luma(i-4),luma(i+w*4)-luma(i-w*4));
                  if(edge>36)bins[Math.floor(16*y/h)*16+Math.floor(16*x/w)]+=edge-36;
                }
                result.push({preset:canvas.dataset.medium,bins});
              }
              return result;
            }""",
            case,
        )
        features = []
        for record in records:
            assert record["preset"] == case["preset"], (eid, record["preset"])
            norm = math.hypot(*record["bins"])
            assert norm > 0, eid
            features.append(tuple(x / norm for x in record["bins"]))
        print("PASS", eid, "Canvas2D edge distances", gestures.diversity(features))



def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--out", type=Path, help="Optional private Canvas controls with fixed palette and text")
    args = cli.parse_args()
    errors, requests = [], []
    with sync_playwright() as pw:
        browser = pw.chromium.launch(
            executable_path=shutil.which("google-chrome") or shutil.which("chromium"), args=["--disable-gpu"]
        )
        page = browser.new_page(offline=True, viewport={"width": 375, "height": 815}, reduced_motion="reduce")
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("console", lambda msg: errors.append(msg.text) if msg.type == "error" else None)
        page.on(
            "request",
            lambda req: requests.append(req.url) if req.url.startswith(("http:", "https:")) else None,
        )
        page.evaluate("""() => {
            Object.defineProperty(navigator,"gpu",{value:undefined});
            const native=HTMLCanvasElement.prototype.getContext;
            HTMLCanvasElement.prototype.getContext=function(t,...args) {
                return t==="webgl2" ? null : native.call(this,t,...args);
            };
        }""")
        page.set_content((ROOT / "dist/atelier.html").read_text(encoding="utf-8"))
        prompt = "用木版畫。媽媽的聲音是一顆鮮紅色方塊。雨往上走。"
        page.fill("#words", prompt)
        page.click("#make")
        expect(page.locator("#reading")).to_be_visible()
        expect(page.locator("#print")).to_have_attribute("data-medium", "woodblock_bokashi")
        expect(page.locator("#print")).to_have_attribute("data-renderer", "canvas2d")
        assert page.text_content("#original") == prompt
        page.click("#material summary")
        expect(page.locator("#surface")).to_contain_text("馬連")
        with page.expect_download() as dl:
            page.click("#saveNote")
        note = dl.value.path().read_text(encoding="utf-8")
        assert prompt in note and "馬連" in note and "木版" in note
        assert not page.evaluate("document.documentElement.scrollWidth>innerWidth")
        page.click("#en")
        expect(page.locator("#surface")).to_contain_text("kozo")
        for word in ("score", "rating", "points"):
            assert word not in page.inner_text("#reading").lower().split()
        samples = page.evaluate("""async () => {
            const results=[];
            const model=AtelierReading.compose("Red square. Green thread.", ATELIER_CANON, ATELIER_NOTES);
            const canvas=document.createElement("canvas");
            for(const preset of Object.keys(AtelierMaterialData.physical)) {
              const item={...model,material:AtelierMaterials.profile(preset)};
              await AtelierPrint.drawTactile(canvas,item,0,256);
              const first=canvas.toDataURL();
              const d=canvas.getContext("2d").getImageData(0,0,canvas.width,canvas.height).data;
              let red=0;
              for(let i=0;i<d.length;i+=4) if(d[i]-d[i+2]>80) red++;
              AtelierPrint.draw(canvas,item,0,256);
              results.push([preset,canvas.dataset.renderer,red,first===canvas.toDataURL(),first]);
            }
            return results;
        }""")
        assert len({row[4] for row in samples}) == 9
        for name, renderer, red, same, _ in samples:
            assert renderer == "canvas2d" and red > 500 and same, (name, renderer, red, same)
        # On the actual canvas the named stroke should run out of red halfway,
        # while both of its neighbours continue past the same row.
        for index, words in enumerate(("第一筆", "第二筆", "最後一筆")):
            upper, lower = page.evaluate(
                """words=>{
                const raw="石版畫。三筆紅色。"+words+"只畫一半。";
                const model=AtelierReading.compose(raw,ATELIER_CANON,ATELIER_NOTES);
                const canvas=AtelierPrint.draw(document.createElement("canvas"),model,0,500);
                const ctx=canvas.getContext("2d");
                return [180,348].map(y=>[145,250,355].map(x=>{
                  const data=ctx.getImageData(x-36,y,72,30).data;
                  let red=0;
                  for(let i=0;i<data.length;i+=4) if(data[i]-data[i+2]>80) red++;
                  return red;
                }));
            }""",
                words,
            )
            assert min(upper) > 80, (words, upper)
            assert lower[index] == 0 and min(v for i, v in enumerate(lower) if i != index) > 80, (
                words,
                lower,
            )
        check_repeat_prompts(page)
        if args.out:
            args.out.mkdir(parents=True, exist_ok=True)
            rows = []
            for case in visual.cases():
                for arm in visual.ARMS:
                    # Hold the same work, palette, words, edition, resolution and backend.
                    uri = page.evaluate(
                        """([c,use])=>{
                        const model=AtelierReading.compose(c.text,ATELIER_CANON,ATELIER_NOTES);
                        const work=ATELIER_CANON.find(w=>w.id===c.work);
                        model.link={work};
                        model.material=use ? AtelierMaterials.profile(c.preset,c.work) : null;
                        const canvas=AtelierPrint.draw(document.createElement("canvas"),model,0,1000);
                        return canvas.toDataURL("image/png").split(",")[1];
                    }""",
                        [case, arm == "material"],
                    )
                    data = base64.b64decode(uri, validate=True)
                    name = f"{case['id']}-{arm}.png"
                    (args.out / name).write_bytes(data)
                    rows.append(
                        {
                            "id": case["id"],
                            "arm": arm,
                            "preset": case["preset"],
                            "file": name,
                            "sha256": hashlib.sha256(data).hexdigest(),
                        }
                    )
            assert len({r["sha256"] for r in rows}) == 24
            visual.dump(
                args.out / "canvas.json",
                {"source": "Canvas2D", "edition": 0, "chrome": browser.version, "rows": rows},
            )
        browser.close()
    assert not errors and not requests, (errors, requests)
    print(
        "PASS 9 deterministic Canvas2D media, red retained, bilingual notes, no external requests or errors"
    )


if __name__ == "__main__":
    main()
