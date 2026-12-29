"""A real hand layer, a calibrated subset, print isolation and both model downloads."""

import io
import json
from pathlib import Path
import re
import shutil
import struct
import tempfile
import zipfile

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
RAW = "兩筆，第二筆停在一半。私人的試畫只留這裡。"


def png_from_glb(data):
    magic, version, size, length, label = struct.unpack_from("<5I", data)
    assert (magic, version, size, label) == (0x46546C67, 2, len(data), 0x4E4F534A)
    manifest = json.loads(data[20 : 20 + length])
    x, y, _ = manifest["accessors"][0]["max"]
    assert abs(x * 2 - 0.318) < 1e-6 and abs(y - 0.34344) < 1e-6
    view = manifest["bufferViews"][manifest["images"][0]["bufferView"]]
    start = 28 + length + view["byteOffset"]
    return data[start : start + view["byteLength"]]


def exercise(page, out):
    page.goto((ROOT / "dist/atelier.html").as_uri())
    page.fill("#words", RAW)
    page.click("#make")
    page.click("#pen")
    page.locator("#marks").click()
    page.click("#done")
    before = page.eval_on_selector("#marks", "el=>el.toDataURL()")
    page.click("#open-scale")
    expect(page.locator(".sc-status")).to_contain_text("尚未校正")
    page.fill(".sc-width", "-1")
    expect(page.locator(".sc-print-button")).to_be_disabled()
    expect(page.locator(".sc-window")).to_be_hidden()
    page.select_option(".sc-example", "31.8")
    page.fill(".sc-mm", "1")
    expect(page.locator(".sc-status")).to_contain_text("尚未校正")
    page.fill(".sc-mm", "45")
    expect(page.locator(".sc-status")).to_contain_text("1:1")
    assert page.locator(".sc-line").bounding_box()["width"] == 180
    page.locator(".sc-map").click(position={"x": 1, "y": 1})
    assert page.input_value(".sc-x") == "0" and page.input_value(".sc-y") == "0"
    assert page.evaluate("""() => {
      const small = document.querySelector('.sc-detail'), src = document.querySelector('.sc-map canvas');
      const a = small.getContext('2d').getImageData(0,0,small.width,small.height).data;
      const b = src.getContext('2d').getImageData(0,0,small.width,small.height).data;
      return a.every((v,i)=>v===b[i]) && Math.abs(small.getBoundingClientRect().width - small.width*318/1500*4)<.1;
    }""")
    page.evaluate("""window.print=()=>{
      const c=document.querySelector('.sc-printing canvas');
      window.testPrint = [c.toDataURL()===document.querySelector('.sc-detail').toDataURL(),
          parseFloat(c.style.width)/c.width,document.querySelector('.sc-printing').innerText];
    };void 0""")
    page.click(".sc-print-button")
    matches, ratio, text = page.evaluate("testPrint")
    assert matches and abs(ratio - 318 / 1500) < 1e-6 and RAW not in text and "50 mm" in text
    expect(page.locator(".sc-printing,body.sc-print")).to_have_count(0)
    page.locator(".sc-x").press("End")
    page.locator(".sc-y").press("End")
    assert page.input_value(".sc-x") == page.input_value(".sc-y") == "1000"
    assert page.evaluate("""() => {
      const d = document.querySelector('.sc-detail'), src = document.querySelector('.sc-map canvas');
      const crop = d.getContext('2d').getImageData(0,0,d.width,d.height).data;
      const corner = src.getContext('2d').getImageData(src.width-d.width,src.height-d.height,d.width,d.height).data;
      return crop.every((v,i)=>v===corner[i]);
    }""")
    page.locator(".sc-y").press("ArrowLeft")
    assert page.input_value(".sc-y") == "999"
    page.evaluate("""() => {
      Object.defineProperty(window,'devicePixelRatio',{configurable:true,value:devicePixelRatio*2});
      window.dispatchEvent(new Event('resize'));
    }""")
    expect(page.locator(".sc-status")).to_contain_text("尚未校正")
    expect(page.locator(".sc-mm")).to_have_value("")
    page.click(".sc-export summary")
    for ext in ("usdz", "glb"):
        with page.expect_download() as event:
            page.click(f"[data-model={ext}]")
        assert event.value.suggested_filename == "atelier-31.8cm." + ext
        event.value.save_as(out / ext)
    glb = (out / "glb").read_bytes()
    usdz = (out / "usdz").read_bytes()
    assert RAW.encode() not in glb + usdz
    with zipfile.ZipFile(io.BytesIO(usdz)) as z:
        assert z.namelist() == ["plate.usda", "sheet.png"] and z.testzip() is None
        png = png_from_glb(glb)
        assert png == z.read("sheet.png") and struct.unpack_from(">II", png, 16) == (1500, 1620)
    page.keyboard.press("Escape")
    assert page.eval_on_selector("#marks", "el=>el.toDataURL()") == before
    page.set_viewport_size({"width": 320, "height": 720})
    page.click("#open-scale")
    expect(page.locator(".sc-status")).to_contain_text("尚未校正")
    assert page.eval_on_selector("#scale-view", "e=>e.scrollWidth<=e.clientWidth")
    page.keyboard.press("Escape")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as folder, sync_playwright() as pw:
        with pw.chromium.launch(executable_path=shutil.which("google-chrome")) as chrome:
            tab = chrome.new_page(offline=True, locale="zh-TW", reduced_motion="reduce")
            errors = []
            tab.on("pageerror", lambda err: errors.append(str(err)))
            tab.route(re.compile("^https?://"), lambda r: (errors.append(r.request.url), r.abort()))
            exercise(tab, Path(folder))
            assert not errors, errors
    print("PASS screen calibration, same-pixel print, private hands, offline USDZ + GLB at 31.8 cm")
