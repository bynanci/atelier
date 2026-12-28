"""Voice is tested without a microphone, language downloads or cloud recognition."""

from __future__ import annotations

import shutil
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

from browser_studio import ROOT, fits, serve, stamp

# Emulate the platform boundary. Real page handlers, drawing and text edits run
# in Chrome. Drive the sampling timer by hand for reproducible silence widths.
NATIVE = """
window.probe = { queries: [], starts: [], microphones: 0, stopped: 0, closed: 0, aborted: 0,
  mode: "downloadable", volume: 0 };
const stats = window.probe;
const clock = window.setInterval;
window.setInterval = (fn, ms, ...args) => {
  if (ms !== 50) return clock(fn, ms, ...args);
  stats.tick = fn;
  return -11;
};
const wait = window.setTimeout;
window.setTimeout = (fn, ms, ...args) => {
  if (ms === 30000) stats.timeout = fn;
  return wait(fn, ms, ...args);
};
class Speech {
  static async available(options) {
    stats.queries.push(options);
    return stats.mode;
  }
  constructor() {
    if (!stats.legacy) this.processLocally = false;
    stats.engine = this;
  }
  start(track) {
    stats.starts.push([this.lang, this.processLocally, track === stats.track]);
  }
  stop() { this.onend(); }
  abort() { stats.aborted++; }
  result(...words) { this.onresult({results: words.map(transcript => [{transcript}])}); }
}
window.SpeechRecognition = Speech;
window.AudioContext = class {
  createMediaStreamSource() { return {connect() {}}; }
  createAnalyser() {
    return {getFloatTimeDomainData(buffer) { buffer.fill(stats.volume); }};
  }
  async close() { stats.closed++; }
};
Object.defineProperty(navigator,"mediaDevices",{value:{
  async getUserMedia() {
    stats.microphones++;
    if (stats.deny) throw new Error("permission denied");
    const track = {readyState:"live",stop(){ stats.stopped++; this.readyState="ended"; }};
    stats.track=track;
    if (stats.hold) await new Promise(resolve => {stats.allow = resolve;});
    return {getTracks: () => [track], getAudioTracks: () => [track]};
  }
}});
"""

INK = """() => {
  const c = document.querySelector('#print'), scale = c.width / 1000;
  const ctx = c.getContext('2d');
  return [220,500,780].map(x => {
    const pixels = ctx.getImageData(Math.floor((x-50)*scale),Math.floor(1020*scale),
                                    Math.floor(100*scale),Math.floor(38*scale)).data;
    let ink = 0;
    for(let i=0;i<pixels.length;i+=4) if(pixels[i] < 180) ink++;
    return ink;
  });
}"""


def exercise(browser, url, mobile):
    context = browser.new_context(
        viewport={"width": 360 if mobile else 1280, "height": 880}, permissions=[], offline=mobile
    )
    context.add_init_script(NATIVE)
    page = context.new_page()
    page.set_default_timeout(15000)
    requests, errors = [], []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda msg: errors.append(msg.text) if msg.type == "error" else None)
    page.on(
        "request",
        lambda req: requests.append(req.url)
        if urlsplit(req.url).hostname not in (None, "127.0.0.1")
        else None,
    )
    if mobile:
        # Isolated standalone bytes at a synthetic secure origin. No file://
        # exemption, live network or override of window.isSecureContext.
        page.route(
            url, lambda route: route.fulfill(path=ROOT / "dist" / "atelier.html", content_type="text/html")
        )
    page.goto(url)
    context.set_offline(True)
    speak, status, input_box = page.locator("#speak"), page.locator("#voice-status"), page.locator("#words")
    expect(speak).to_have_attribute("aria-pressed", "false")
    assert page.evaluate("!probe.queries.length && !probe.microphones")
    input_box.fill("留白")
    # No local engine, no installed pack, or no permission. Preserve exact text.
    page.evaluate("probe.legacy = true")
    speak.click()
    expect(status).to_contain_text("直接打字")
    assert page.evaluate("!probe.queries.length && !probe.microphones")
    page.evaluate("probe.legacy = false")
    speak.click()
    expect(status).to_contain_text("直接打字")
    assert page.evaluate("probe.queries") == [{"langs": ["zh-TW"], "processLocally": True}]
    assert page.evaluate("!probe.microphones && !probe.starts.length")
    page.evaluate("probe.mode='available'; probe.deny=true")
    speak.click()
    expect(status).to_contain_text("直接打字")
    expect(input_box).to_have_value("留白")
    assert page.evaluate("!probe.starts.length")
    # A late microphone grant after cancelling must immediately release its track.
    page.evaluate("probe.deny=false; probe.hold=true")
    speak.click()
    page.wait_for_function("typeof probe.allow === 'function'")
    page.click("#text-only")
    page.evaluate("probe.allow(); probe.hold=false")
    page.wait_for_function("probe.stopped === 1")
    assert page.evaluate("!probe.starts.length")
    speak.click()
    expect(status).to_contain_text("正在聽")
    page.evaluate("""() => {
        for (const v of [.017,0,.19]) {
          probe.volume = v;
          for(let i=0;i<10;i++) probe.tick();
        }
        probe.engine.result("媽媽");
        probe.engine.result("媽媽","的聲音是一顆紅色方塊。");
    }""")
    expect(input_box).to_have_value("留白\n媽媽的聲音是一顆紅色方塊。")
    expect(input_box).to_be_editable()
    expect(page.locator("#reading")).to_be_hidden()
    speak.click()
    expect(status).to_contain_text("逐字稿")
    assert page.evaluate("probe.stopped === 2 && probe.closed === 1")
    assert page.evaluate("probe.starts") == [["zh-TW", True, True]]
    edited = "媽媽的聲音是一顆紅色方塊。"
    input_box.fill(edited)
    fits(page)
    page.click("#make")
    expect(page.locator("#original")).to_have_text(edited)
    expect(page.locator("#decisions")).to_contain_text("墨線")
    low, gap, high = page.evaluate(INK)
    assert high > low * 2 and low > 50 and gap == 0, (low, gap, high)
    before = stamp(page, "#print")
    page.click("#revise")
    page.click("#text-only")
    expect(input_box).to_have_value(edited)
    page.click("#make")
    expect(page.locator("#reading")).to_be_visible()
    expect(page.locator("#decisions")).not_to_contain_text("紙下方")
    assert before != stamp(page, "#print")
    page.click("#start")
    page.click("#en")
    expect(speak).to_be_enabled()
    speak.click()
    expect(status).to_contain_text("Listening")
    assert page.evaluate("probe.queries.at(-1)") == {"langs": ["en-US"], "processLocally": True}
    assert page.evaluate("probe.starts.at(-1)") == ["en-US", True, True]
    page.evaluate("probe.engine.result('The sea')")
    input_box.fill("My own words")
    page.evaluate("probe.engine.result('late result')")
    expect(input_box).to_have_value("My own words")
    assert page.evaluate("probe.aborted===1 && probe.stopped===3 && probe.closed===2")
    speak.click()
    expect(status).to_contain_text("Listening")
    page.click("#zh")
    expect(speak).to_have_attribute("aria-pressed", "false")
    assert page.evaluate("probe.aborted===2 && probe.stopped===4")
    speak.click()
    expect(status).to_contain_text("正在聽")
    page.evaluate("probe.engine.result('最後'); probe.timeout()")
    expect(speak).to_have_attribute("aria-pressed", "false")
    expect(input_box).to_have_value("My own words\n最後")
    speak.click()
    expect(status).to_contain_text("正在聽")
    page.evaluate("window.dispatchEvent(new Event('pagehide'))")
    expect(speak).to_have_attribute("aria-pressed", "false")
    assert page.evaluate("probe.stopped===6 && probe.closed===5")
    assert not requests and not errors, (requests, errors)
    context.close()
    print(
        "PASS",
        "offline file" if mobile else "served",
        "local-only speech boundary, editable zh/en, ink pixels",
        low,
        gap,
        high,
        "all tracks released",
    )


def main():
    with serve() as url, sync_playwright() as pw:
        browser = pw.chromium.launch(
            executable_path=shutil.which("google-chrome") or shutil.which("chromium")
        )
        exercise(browser, url, False)
        exercise(browser, url + "atelier.html", True)
        browser.close()


if __name__ == "__main__":
    main()
