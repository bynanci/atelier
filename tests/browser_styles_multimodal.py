"""Verify cross-artist styles and offline image, video, and sound transfers in Chrome."""

from __future__ import annotations

import argparse
import base64
import hashlib
import math
import shutil
import struct
import sys
import wave
from pathlib import Path
from urllib.parse import urlparse

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "skills/atelier/scripts"))
import media_transfer as mt  # noqa: E402
from browser_studio import fits, serve  # noqa: E402

SIX_MASTERS = (
    "xu-wei-miscellaneous-flowers-1575",
    "van-gogh-almond-blossom-1890",
    "hokusai-great-wave-1831",
    "kathe-kollwitz-self-portrait-1915",
    "rembrandt-jewish-bride-1667",
    "huang-tu-shui-water-buffalo-1930",
)


def make_test_image_png() -> bytes:
    w, h = 128, 138
    buf = bytearray(w * h * 3)
    for y in range(h):
        for x in range(w):
            i = (y * w + x) * 3
            if (x - 42) ** 2 + (y - 36) ** 2 < 225:
                r, g, b = 216, 92, 54
            elif y < 58:
                r, g, b = 228, 222, 206
            elif y < 94 + int(16 * math.sin(x * 0.07)):
                r, g, b = 48, 66, 92
            else:
                r, g, b = 28, 72, 118
            buf[i], buf[i + 1], buf[i + 2] = r, g, b
    return mt.encode_rgb_png(buf, w, h)


def make_wav_bytes(freq_a: float, freq_b: float, silence_gap: bool = False) -> bytes:
    import io

    sr = 8000
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        frames = bytearray()
        for i in range(sr):
            t = i / sr
            if silence_gap and 0.32 < t < 0.62:
                val = 0
            elif t < 0.5:
                val = int(21000 * math.sin(2 * math.pi * freq_a * t))
            else:
                val = int(20000 * math.sin(2 * math.pi * freq_b * t))
            frames.extend(struct.pack("<h", val))
        wf.writeframes(bytes(frames))
    return buf.getvalue()


def canvas_hash(page, selector: str = "#print") -> str:
    b64 = page.locator(selector).evaluate("c => c.toDataURL('image/png').split(',')[1]")
    return hashlib.sha256(base64.b64decode(b64)).hexdigest()


def canvas_colorfulness(page, selector: str = "#print") -> float:
    return page.locator(selector).evaluate("""c => {
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let n = 0, rgS = 0, rg2 = 0, ybS = 0, yb2 = 0;
      for (let i = 0; i < d.length; i += 16) {
        const rg = d[i] - d[i+1], yb = (d[i] + d[i+1]) * 0.5 - d[i+2];
        rgS += rg; rg2 += rg * rg; ybS += yb; yb2 += yb * yb; n++;
      }
      const m2 = (rgS/n)**2 + (ybS/n)**2;
      return Math.sqrt(Math.max(0, (rg2+yb2)/n - m2)) + 0.3 * Math.sqrt(m2);
    }""")


def check_reading_guards(page) -> None:
    text = page.inner_text("#reading")
    assert not any(q in text for q in ("?", "？")), "Question mark leaked into #reading"
    assert page.locator("#reading img").count() == 0, "Unexpected <img> inside #reading"
    for bad in ("score", "rating", "points"):
        assert bad not in text.lower().split(), f"Forbidden word {bad!r} in #reading"
    assert not page.evaluate("localStorage.length || sessionStorage.length")


def run_suite(page, save_proof: Path | None = None, is_mobile: bool = False) -> None:
    img_png = make_test_image_png()
    bass_wav = make_wav_bytes(110.0, 165.0, silence_gap=False)
    treble_wav = make_wav_bytes(2200.0, 3100.0, silence_gap=True)

    # 1. Image upload & 6-artist style verification
    page.set_input_files("#image-file", {"name": "scene.png", "mimeType": "image/png", "buffer": img_png})
    expect(page.locator("#media-chip")).to_be_visible()
    expect(page.locator("#media-summary")).to_contain_text("128×138")
    expect(page.locator("#make")).to_be_enabled(timeout=15000)
    fits(page)
    page.click("#make")
    expect(page.locator("#reading")).to_be_visible(timeout=15000)
    check_reading_guards(page)
    fits(page)

    hashes = {}
    colorfulness = {}
    for aid in SIX_MASTERS:
        page.select_option("#artist-select", aid)
        expect(page.locator("#print")).to_have_attribute("data-artist", aid, timeout=15000)
        expect(page.locator("#piece")).to_have_attribute("aria-busy", "false", timeout=15000)
        hashes[aid] = canvas_hash(page)
        colorfulness[aid] = canvas_colorfulness(page)
        if save_proof and not is_mobile:
            save_proof.mkdir(parents=True, exist_ok=True)
            data = page.locator("#print").evaluate("c => c.toDataURL('image/png').split(',')[1]")
            (save_proof / f"chrome-image-{aid}.png").write_bytes(base64.b64decode(data))
    assert len(set(hashes.values())) == 6, hashes
    assert max(colorfulness["van-gogh-almond-blossom-1890"], colorfulness["hokusai-great-wave-1831"]) > colorfulness["kathe-kollwitz-self-portrait-1915"]

    # 2. Compare Styles side-by-side modal (6 unique tiles + cycling)
    page.click("#compare-styles")
    expect(page.locator("#compare")).to_be_visible()
    expect(page.locator(".compare-card")).to_have_count(6)
    fits(page)
    tile_hashes = page.evaluate("""() => [...document.querySelectorAll('.compare-card canvas')].map(c => c.toDataURL())""")
    assert len(set(tile_hashes)) == 6, "Compare modal tiles must all differ"
    if save_proof and not is_mobile:
        page.screenshot(path=str(save_proof / "chrome-compare-modal.png"))
    page.click("#compare-more")
    expect(page.locator(".compare-card")).to_have_count(6)
    next_first = page.locator(".compare-card").first.get_attribute("data-artist-id")
    assert next_first == "fan-kuan-travelers-1000"
    page.locator(".compare-apply").first.click()
    expect(page.locator("#compare")).to_be_hidden()
    expect(page.locator("#print")).to_have_attribute("data-artist", "fan-kuan-travelers-1000", timeout=15000)
    expect(page.locator("#piece")).to_have_attribute("aria-busy", "false", timeout=15000)

    # 3. Sound (WAV) transfer — bass vs treble + silence Ma
    page.click("#start")
    expect(page.locator("#write")).to_be_visible(timeout=15000)
    expect(page.locator("#piece")).to_have_attribute("aria-busy", "false", timeout=15000)
    page.set_input_files("#audio-file", {"name": "bass.wav", "mimeType": "audio/wav", "buffer": bass_wav})
    expect(page.locator("#media-chip")).to_be_visible(timeout=15000)
    expect(page.locator("#make")).to_be_enabled(timeout=15000)
    page.select_option("#artist-select", "van-gogh-almond-blossom-1890")
    page.click("#make")
    expect(page.locator("#reading")).to_be_visible(timeout=15000)
    expect(page.locator("#print")).to_have_attribute("data-artist", "van-gogh-almond-blossom-1890", timeout=15000)
    expect(page.locator("#piece")).to_have_attribute("aria-busy", "false", timeout=15000)
    check_reading_guards(page)
    bass_hash = canvas_hash(page)
    if save_proof and not is_mobile:
        data = page.locator("#print").evaluate("c => c.toDataURL('image/png').split(',')[1]")
        (save_proof / "chrome-audio-bass-vangogh.png").write_bytes(base64.b64decode(data))

    page.click("#revise")
    expect(page.locator("#write")).to_be_visible(timeout=15000)
    expect(page.locator("#piece")).to_have_attribute("aria-busy", "false", timeout=15000)
    page.set_input_files("#audio-file", {"name": "treble.wav", "mimeType": "audio/wav", "buffer": treble_wav})
    expect(page.locator("#media-chip")).to_be_visible(timeout=15000)
    expect(page.locator("#make")).to_be_enabled(timeout=15000)
    page.click("#make")
    expect(page.locator("#reading")).to_be_visible(timeout=15000)
    expect(page.locator("#piece")).to_have_attribute("aria-busy", "false", timeout=15000)
    treble_hash = canvas_hash(page)
    assert bass_hash != treble_hash, "Bass vs treble WAV must produce distinct paintings"
    if save_proof and not is_mobile:
        data = page.locator("#print").evaluate("c => c.toDataURL('image/png').split(',')[1]")
        (save_proof / "chrome-audio-treble-vangogh.png").write_bytes(base64.b64decode(data))

    # 4. Video (WebM) transfer — real moving canvas stream recorded locally in Chrome
    webm_b64 = page.evaluate("""async () => {
      if (typeof MediaRecorder === 'undefined' || !HTMLCanvasElement.prototype.captureStream) return null;
      const c = document.createElement('canvas'); c.width = 96; c.height = 96;
      const ctx = c.getContext('2d');
      const stream = c.captureStream(15);
      const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp8') ? 'video/webm;codecs=vp8' : 'video/webm';
      const rec = new MediaRecorder(stream, { mimeType: mime });
      const chunks = [];
      rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
      rec.start();
      for (let i = 0; i < 14; i++) {
        ctx.fillStyle = '#e4dcc8'; ctx.fillRect(0, 0, 96, 96);
        ctx.fillStyle = '#1e3a5f'; ctx.fillRect(0, 56, 96, 40);
        ctx.fillStyle = '#c84b31'; ctx.beginPath(); ctx.arc(16 + i * 5, 32, 12, 0, Math.PI * 2); ctx.fill();
        await new Promise(r => setTimeout(r, 40));
      }
      await new Promise(res => { rec.onstop = res; rec.stop(); });
      const blob = new Blob(chunks, { type: mime });
      const arr = new Uint8Array(await blob.arrayBuffer());
      let bin = ''; for (const b of arr) bin += String.fromCharCode(b);
      return btoa(bin);
    }""")
    if webm_b64:
        page.click("#start")
        expect(page.locator("#write")).to_be_visible(timeout=15000)
        expect(page.locator("#piece")).to_have_attribute("aria-busy", "false", timeout=15000)
        page.set_input_files(
            "#video-file",
            {"name": "clip.webm", "mimeType": "video/webm", "buffer": base64.b64decode(webm_b64)},
        )
        expect(page.locator("#media-chip")).to_be_visible(timeout=15000)
        expect(page.locator("#media-summary")).to_contain_text("幀")
        expect(page.locator("#make")).to_be_enabled(timeout=15000)
        page.select_option("#artist-select", "hokusai-great-wave-1831")
        page.click("#make")
        expect(page.locator("#reading")).to_be_visible(timeout=15000)
        expect(page.locator("#print")).to_have_attribute("data-artist", "hokusai-great-wave-1831", timeout=15000)
        expect(page.locator("#piece")).to_have_attribute("aria-busy", "false", timeout=15000)
        check_reading_guards(page)
        vid_hokusai = canvas_hash(page)
        page.select_option("#artist-select", "xu-wei-miscellaneous-flowers-1575")
        expect(page.locator("#print")).to_have_attribute("data-artist", "xu-wei-miscellaneous-flowers-1575", timeout=15000)
        expect(page.locator("#piece")).to_have_attribute("aria-busy", "false", timeout=15000)
        vid_xuwei = canvas_hash(page)
        assert vid_hokusai != vid_xuwei
        if save_proof and not is_mobile:
            data = page.locator("#print").evaluate("c => c.toDataURL('image/png').split(',')[1]")
            (save_proof / "chrome-video-xuwei.png").write_bytes(base64.b64decode(data))


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--save-proof", type=Path, help="Save rendered proof PNGs for visual inspection.")
    args = parser.parse_args()

    with serve() as url, sync_playwright() as pw:
        browser = pw.chromium.launch(
            executable_path=shutil.which("google-chrome") or shutil.which("chromium"),
            headless=True,
        )
        for mobile in (False, True):
            ctx = browser.new_context(
                viewport={"width": 360, "height": 800} if mobile else {"width": 1366, "height": 850},
                locale="zh-TW",
                offline=mobile,
            )
            ctx.set_default_timeout(15000)
            errors, external = [], []
            ctx.on("page", lambda p: p.on("pageerror", lambda e: errors.append(str(e))))
            ctx.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)

            def block_ext(route):
                parsed = urlparse(route.request.url)
                if parsed.scheme in ("http", "https") and not route.request.url.startswith(url):
                    external.append(route.request.url)
                    route.abort()
                else:
                    route.continue_()

            ctx.route("**/*", block_ext)
            page = ctx.new_page()
            if mobile:
                page.goto((ROOT / "dist/atelier.html").as_uri())
            else:
                page.goto(url)
            run_suite(page, save_proof=args.save_proof, is_mobile=mobile)
            assert not errors, errors
            assert not external, external
            print("PASS", "mobile standalone" if mobile else "desktop served", "multimodal (image/video/audio) & 6-master compare modal, 0 errors, 0 external requests")
            ctx.close()
        browser.close()


if __name__ == "__main__":
    main()
