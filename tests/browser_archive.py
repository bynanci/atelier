"""Verify actual downloads, reloads and the print DOM without a network."""
import json
import re
import shutil
import sys
import tempfile
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import pack_atelier_archive as archive  # noqa: E402

with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
    with pw.chromium.launch(executable_path=shutil.which("google-chrome")) as browser:
        page = browser.new_page(offline=True, locale="zh-TW", timezone_id="Asia/Taipei")
        errors = []
        page.route(re.compile("^https?://"), lambda r: (errors.append(r.request.url), r.abort()))
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto((ROOT / "dist/atelier.html").as_uri())
        page.click("#chronicle")
        page.click(".ar-material summary")
        page.select_option(".wf-mode", "canvas2d")
        page.click(".wf-look")
        page.click(".wf-dry")
        page.click(".at-shelf summary")
        for day in (29, 28):
            page.fill(".at-start", f"2026-12-{day}T08:30")
            page.fill(".at-end", f"2026-12-{day}T09:40")
            page.click(".at-add")
        expect(page.locator(".at-shelf li")).to_have_count(2)
        with page.expect_download() as d:
            page.click(".at-save")
        path = Path(tmp) / "two.atelier"
        d.value.save_as(path)
        data = path.read_bytes()
        sessions = archive.verify(data)
        assert sessions[0][0] == "2026-12-28T08:30:00+08:00"
        assert json.loads(sessions[0][2]["surface.json"])["events"][0]["kind"] == "dry"
        page.keyboard.press("Escape")
        page.reload()
        page.click("#chronicle")
        page.click(".at-shelf summary")
        file = page.locator(".at-shelf input[type=file]")
        file.set_input_files(path)
        expect(page.locator(".at-shelf li")).to_have_count(2)
        file.set_input_files({"name":"bad.atelier", "mimeType":"application/zip", "buffer":data[:-12]})
        expect(page.locator(".at-status")).to_contain_text("原畫冊未改動")
        expect(page.locator(".at-shelf li")).to_have_count(2)
        page.locator(".at-shelf li button").first.click()
        page.click(".ar-material summary")
        page.select_option(".wf-mode", "canvas2d")
        expect(page.locator(".wf-events li")).to_contain_text("晾乾")
        page.evaluate("""window.print=()=>{window.printed=Array.from(document.querySelectorAll('.at-book article'),
                        a=>[a.innerText,a.querySelector('img').naturalWidth])};void 0""")
        page.click(".at-print")
        page.wait_for_function("window.printed?.length===2")
        assert page.evaluate("printed.every(x=>x[1]===640)") and not errors, errors
        assert page.evaluate("printed.every(x=>x[0].includes('材料研習 · 參照'))")
        expect(page.locator(".at-book,body.at-printing")).to_have_count(0)
        print("PASS chronological notebook, two sessions from JS to Python and back, event and print isolation")
