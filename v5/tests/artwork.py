"""Compare actual v4 and v5 artwork in the same offline Chromium process."""

import argparse
import hashlib
import json
import shutil
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[2]
STUDIO = ROOT / "dist/v5/atelier.html"
EXAMPLES = (("whale", 0, "鯨"), ("wednesday", 1, "星期三"), ("shoes", 2, "拖鞋"))

DRAW = """async ([prompt, preset, edition, width, image]) => {
    const model = AtelierReading.compose(prompt, ATELIER_CANON, ATELIER_NOTES);
    if (preset) model.material = AtelierMaterials.profile(preset);
    if (image) {
        const rgba = Uint8ClampedArray.from({length: 64 * 48 * 4},
            (_, i) => i % 4 === 3 ? 255 : (i * 37 + (i >> 6)) % 256);
        model.media = AtelierMedia.analyzeImage(rgba, 64, 48);
        model.link = { work: ATELIER_CANON[0] };
    }
    const canvas = document.createElement('canvas');
    AtelierPrint.draw(canvas, model, edition, width);
    if (canvas.dataset.renderer !== "canvas2d" || canvas.width !== width || !canvas.height)
        throw Error("Unexpected renderer or print size");
    const pixels = canvas.getContext('2d').getImageData(0, 0, width, canvas.height).data;
    const sha = await crypto.subtle.digest('SHA-256', pixels);
    return Array.from(new Uint8Array(sha), x => x.toString(16).padStart(2,'0')).join('');
}"""


def download_examples(page):
    hashes = {}
    for name, advance, cue in EXAMPLES:
        for _ in range(advance):
            page.click("#next")
            expect(page.locator("#piece")).to_have_attribute("aria-busy", "false", timeout=30_000)
        page.click("#sample")
        if cue not in page.input_value("#words"):
            raise ValueError(f"Unexpected built-in example for {name}")
        page.click("#make")
        expect(page.locator("#reading")).to_be_visible(timeout=30_000)
        for selector, suffix in (("#saveNote", "txt"), ("#download", "png")):
            with page.expect_download() as event:
                page.click(selector)
            data = event.value.path().read_bytes()
            if suffix == "png" and not data.startswith(b"\x89PNG\r\n\x1a\n"):
                raise ValueError(f"Missing PNG signature for {name}")
            if suffix == "txt" and cue not in data.decode("utf-8"):
                raise ValueError(f"Unexpected note for {name}")
            hashes[f"{name}.{suffix}"] = hashlib.sha256(data).hexdigest()
        page.click("#start")
    return hashes


def check_original_surface(page):
    """A local last frame uses the captured surface. Earlier frames use recorded points."""
    assert page.evaluate("""() => {
        const sheet = document.createElement('canvas')
        sheet.width = 144
        sheet.height = 80
        const hand = sheet.cloneNode()
        const pixels = hand.getContext('2d')
        pixels.fillStyle = 'rgba(0,45,121,.37)'
        pixels.fillRect(85.2, 9.5, 11.7, 2.5)
        const src = hand.toDataURL()
        const base = sheet.getContext('2d')
        base.fillStyle = '#C8A486'
        base.fillRect(0,0,144,80)
        const marks = [{colour:'#222222',startMs:0,samples:[[1,1,0,180,0,0],[19,36,40,280,0,0]]}]
        const log = AtelierChronicle.appendMarks(AtelierChronicle.studio(144,80), marks)
        const clock = AtelierChronicle.timeline(log)
        const local = AtelierReplay.renderer(log, sheet, hand)
        const imported = AtelierReplay.renderer(log, sheet)
        const out = sheet.cloneNode().getContext('2d')
        const expected = sheet.cloneNode().getContext('2d')
        expected.drawImage(sheet,0,0)
        expected.drawImage(hand,0,0)
        const final = expected.canvas.toDataURL()
        const at = (paint,ms) => {
            paint(out,clock.at(ms))
            return out.canvas.toDataURL()
        }
        return at(local,clock.duration)===final &&
               at(local,5)===at(imported,5) &&
               at(local,clock.duration)===final &&
               at(imported,clock.duration)!==final &&
               hand.toDataURL()===src
    }""")


def check_dense_replay(page):
    """Cross the incremental threshold and seek backwards across a long hand log."""
    assert page.evaluate("""() => {
        const canvas = () => Object.assign(document.createElement('canvas'), {width:320,height:180}).getContext('2d', {willReadFrequently:true})
        const rows = Array.from({length:5000},(_,i)=>[10+(i%240)*1.1,80+54*Math.sin(i*.023),i*6,512,0,0])
        const log = AtelierChronicle.appendMarks(AtelierChronicle.studio(320,180),
            [{colour:'#382035',startMs:0,samples:rows}])
        const clock = AtelierChronicle.timeline(log)
        const player = AtelierReplay.renderer(log)
        const out = canvas(), direct = canvas(), pen = canvas()
        return [200,2401,15260,30000,8271,60,29994].every(t=>{
            const m = clock.at(t)
            player(out,m)
            pen.clearRect(0,0,320,180)
            AtelierReplay.drawHand(pen,m.stroke,m.visible,true,m.blend ? AtelierMotion.tip(m) : null)
            direct.fillStyle = log.header.paper
            direct.fillRect(0,0,320,180)
            direct.drawImage(pen.canvas,0,0)
            return direct.canvas.toDataURL() === out.canvas.toDataURL()
        })
    }""")


def compare(baseline, candidate):
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            executable_path=shutil.which("google-chrome") or shutil.which("chromium"),
            args=["--disable-gpu"],
        )
        pages, errors = [], []
        for source in (baseline, candidate):
            page = browser.new_page(offline=True, reduced_motion="reduce")
            page.on("pageerror", lambda error, path=source: errors.append(f"{path}: {error}"))
            page.goto(source.resolve(strict=True).as_uri())
            pages.append(page)
        check_original_surface(pages[1])
        check_dense_replay(pages[1])
        presets = [p.evaluate("Object.keys(AtelierMaterialData.physical)") for p in pages]
        if len(presets[0]) != 9 or presets[0] != presets[1]:
            raise ValueError(f"Material list changed: {presets}")

        # Keep the same 21 cases as evals/performance/browser.py.
        cases = [
            ("月亮是紅的……也許是藍的。", preset, edition, width)
            for preset in presets[0] for edition, width in ((0, 237), (2, 412))
        ] + [(prompt, None, 0, 1500) for prompt in (
            "這裡我自己來。", "月亮是紅的……也許是藍的。", "一隻鯨魚。海裡。",
        )]
        extra = [
            ("兩筆，第一筆重，第二筆很輕。第二筆停在一半，別補完。", None, 1, 480),
            ("海裡。", None, 3, 480, True),
        ]
        results = []
        for case in cases + extra:
            old, new = (page.evaluate(DRAW, case) for page in pages)
            if old != new:
                raise ValueError(f"RGBA changed for {case}: {old} != {new}")
            results.append({"case": case, "sha256": new})

        archive = """async () => {
          const canvas = document.createElement('canvas')
          const model = AtelierReading.compose("月亮是紅的……也許是藍的。", ATELIER_CANON, ATELIER_NOTES)
          const {blob} = await AtelierRecorder.pngZip({
            plan:{count:3}, signal:new AbortController().signal, progress:()=>{},
            render:i=>{AtelierPrint.draw(canvas,model,i,237);return canvas;}
          })
          const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())
          return [...new Uint8Array(digest)].map(n => n.toString(16).padStart(2,'0')).join('')
        }"""
        zip_old, zip_new = (page.evaluate(archive) for page in pages)
        if zip_old != zip_new:
            raise ValueError(f"Browser PNG sequence ZIP changed: {zip_old} != {zip_new}")
        old, new = (download_examples(page) for page in pages)
        if old != new:
            raise ValueError(f"Downloaded artwork changed: {old} != {new}")
        if errors:
            raise ValueError(errors)
        return {"chromium": browser.version, "materials": presets[0], "cases": results[:len(cases)],
                "gesture_and_media": results[len(cases):], "downloads": new, "png_zip": zip_new}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--baseline", type=Path, default=ROOT / "gallery/index.html")
    parser.add_argument("--candidate", type=Path, default=STUDIO)
    args = parser.parse_args()
    print(json.dumps(compare(args.baseline, args.candidate), ensure_ascii=False, indent=2))
