"""Mock the SEP-1865 host over postMessage in a real offline, opaque Chrome frame."""

from __future__ import annotations

import json
import shutil
import sys
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

from browser_brush import study

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "mcp"))
import atelier_mcp as mcp  # noqa: E402

HOST = """<!doctype html><meta charset="utf-8">
<link rel="icon" href="data:,">
<style>body{margin:0}iframe{display:block;border:0;width:100%;height:950px}</style>
<iframe id="app" title="Atelier" sandbox="allow-scripts"></iframe>
<script>
window.log = [];
addEventListener("message", e => {
  if (e.source === app.contentWindow) log.push(e.data);
});
window.deliver = m => app.contentWindow.postMessage({jsonrpc:"2.0", ...m}, "*");
</script>"""
INPUT = '媽媽的聲音是紅色。<img src="https://example.invalid/" onerror="alert(1)">'
NOTE = "只想留那段不連貫的筆跡。"


def exercise(browser, palette=False):
    uri = "ui://atelier/palette/fan-kuan-travelers-1000" if palette else mcp.UI_STUDIO
    html = mcp._app_html(uri)
    context = browser.new_context(offline=True, viewport={"width": 320 if palette else 560, "height": 960})
    context.set_default_timeout(12000)
    page = context.new_page()
    errors, requests = [], []
    page.on("pageerror", lambda err: errors.append(str(err)))
    page.on("console", lambda msg: errors.append(msg.text) if msg.type == "error" else None)
    # A real host has a site. Navigating a sandbox child under an unassigned
    # about:blank parent can trip Chromium's SiteInstance check on hosted CI.
    # Fulfil exactly one host navigation locally, then count all view traffic.
    url = "https://atelier-host.test/studio"
    page.route(url, lambda route: route.fulfill(body=HOST, content_type="text/html"), times=1)
    page.goto(url)
    page.on("request", lambda req: requests.append(req.url))
    page.evaluate("html => app.srcdoc = html", html)
    page.wait_for_function("log.length")
    frame = page.frames[1]
    assert (
        frame.evaluate("window.origin") == "null"
        and page.evaluate("window.origin") == "https://atelier-host.test"
    )

    def deliver(**message):
        page.evaluate("m => deliver(m)", message)

    init = page.evaluate("log[0]")
    assert init["method"] == "ui/initialize" and init["params"]["protocolVersion"] == "2026-01-26"
    assert init["params"]["appCapabilities"]["availableDisplayModes"] == ["inline"]
    expect(frame.locator("#send")).to_be_disabled()
    host = {
        "hostInfo": {"name": "fixture", "version": "1"},
        "hostCapabilities": {} if palette else {"serverTools": {}},
        "protocolVersion": "2026-01-26",
        "hostContext": {
            "locale": "zh-TW",
            "theme": "dark",
            "styles": {
                "variables": {"--color-background-primary": "#202020", "--color-text-primary": "#faf5ea"}
            },
        },
    }
    # A sibling or the view itself must not be able to impersonate the host.
    frame.evaluate('h => postMessage({jsonrpc:"2.0",id:1,result:h}, "*")', host)
    deliver(id=init["id"], result={**host, "protocolVersion": "1900-01-01"})
    deliver(method="ui/notifications/tool-input", params={"arguments": {"description": INPUT}})
    deliver(id=init["id"], result=host)
    page.wait_for_function("log.length >= 2")
    assert page.evaluate("log[1].method") == "ui/notifications/initialized"
    expect(frame.locator("#source")).to_be_hidden()
    expect(frame.locator("body")).to_have_css("background-color", "rgb(32, 32, 32)")
    expect(frame.locator("html")).to_have_attribute("lang", "zh-Hant")
    if palette:
        expect(frame.locator("h2")).to_contain_text("谿山行旅圖")
    else:
        params = {"description": INPUT}
        deliver(method="ui/notifications/tool-input", params={"arguments": params})
        result = mcp.handle_tool_call("atelier_query_canon", params, ui=True)
        assert INPUT not in str(result)
        deliver(method="ui/notifications/tool-result", params=result)
        expect(frame.locator("#words")).to_have_text(INPUT)
        expect(frame.locator(".reading")).to_be_visible()
        expect(frame.locator("img")).to_have_count(0)
    expect(frame.locator(".swatches button").first).to_be_visible()
    assert frame.evaluate("document.documentElement.scrollWidth <= innerWidth")
    frame.locator(".swatches button").first.click()
    assert frame.input_value("#note").startswith("#")
    frame.locator("article summary").first.click()
    strokes = study(page, frame)
    expect(frame.locator('input[type="file"]')).to_have_count(0)
    frame.fill("#note", NOTE)
    deliver(method="ui/notifications/host-context-changed", params={"locale": "en-US", "theme": "light"})
    expect(frame.locator("html")).to_have_attribute("lang", "en-US")
    assert frame.input_value("#note") == NOTE
    expect(frame.locator(".brush-study canvas").first).to_be_visible()
    assert frame.locator(".brush-study canvas").first.evaluate("c=>c.toDataURL()") == strokes
    expect(frame.locator(".brush-note").first).to_contain_text("Lift")
    assert not page.evaluate("log.some(m => m.method === 'ui/update-model-context')")
    frame.click("#send")
    page.wait_for_function("log.some(m => m.method === 'ui/update-model-context')")
    message = page.evaluate("log.find(m => m.method === 'ui/update-model-context')")
    assert message["params"] == {"content": [{"type": "text", "text": NOTE}]}
    expect(frame.locator("#send")).to_be_disabled()
    deliver(id=message["id"], error={"code": -32000, "message": "denied"})
    expect(frame.locator("#status")).to_contain_text("did not confirm")
    frame.click("#send")
    page.wait_for_function("log.filter(m => m.method === 'ui/update-model-context').length === 2")
    response_id = page.evaluate("log.filter(m => m.method === 'ui/update-model-context').pop().id")
    deliver(id=response_id, result={})
    expect(frame.locator("#status")).to_have_text("Note shared.")
    # A page change and a moment each have an independent, minimal payload.
    assert frame.locator("#pages").is_visible() is (not palette)
    if not palette:
        frame.click("#next")
        page.wait_for_function("log.some(m => m.method === 'tools/call')")
        call = page.evaluate("log.find(m => m.method === 'tools/call')")
        assert call["params"] == {"name": "atelier_studio_page", "arguments": {"page": 1}}
        deliver(id=call["id"], result={"content": [], "_meta": {
            mcp.UI_WORKS: [mcp._app_work(mcp.qc.load_canon()[0])]}})
        expect(frame.locator("#page-number")).to_have_text("1 / 48")
        expect(frame.locator("#words")).to_be_hidden()
        frame.click("#next")
        page.wait_for_function("log.filter(m => m.method === 'tools/call').length === 2")
        late = page.evaluate("log.filter(m => m.method === 'tools/call').pop()")
        frame.click("#back")
        deliver(id=late["id"], result={"_meta": {mcp.UI_WORKS: [mcp._app_work(mcp.qc.load_canon()[1])]}})
        expect(frame.locator("#words")).to_be_visible()
        assert frame.locator(".brush-study canvas").first.evaluate("c=>c.toDataURL()") == strokes
    assert frame.input_value("#note") == NOTE
    click = frame.locator(".moment").first
    box = frame.locator("article input[type=checkbox]").first
    assert not box.is_checked()
    frame.evaluate("window.s = studyStates.get(works[0].id)")
    saved = frame.evaluate("s.marks.at(-1)")
    assert len(saved) >= 2
    basic = {"work": frame.evaluate("works[0].id"), "step": 4}

    def share(count, expected):
        click.click()
        page.wait_for_function("n=>log.filter(m=>m.method==='ui/update-model-context').length===n", arg=count)
        msg = page.evaluate("log.filter(m=>m.method==='ui/update-model-context').pop()")
        assert json.loads(msg["params"]["content"][0]["text"]) == expected
        assert len(json.dumps(msg, ensure_ascii=False).encode()) < 65536
        assert INPUT not in str(msg) and NOTE not in str(msg)
        deliver(id=msg["id"], result={})
        expect(frame.locator("#status")).to_have_text("Moment shared.")

    share(3, basic)
    box.check()
    frame.evaluate("s.marks.push(Array(15000).fill([0.01,100.3]))")
    click.click()
    expect(frame.locator("#status")).to_contain_text("64 KiB")
    assert page.evaluate("log.filter(m=>m.method==='ui/update-model-context').length") == 3
    frame.evaluate("s.marks.pop(); s.marks.unshift([[0, 99]])")
    share(4, {**basic, "xy": saved})
    assert not box.is_checked()
    assert frame.evaluate("s.marks.at(-1)") == saved
    deliver(method="ui/notifications/tool-result", params={"content": [{"type": "text", "text": INPUT}]})
    expect(frame.locator("article")).to_have_count(0)
    expect(frame.locator("#output")).to_have_text(INPUT)
    expect(frame.locator("img")).to_have_count(0)
    deliver(id=45, method="ui/resource-teardown", params={})
    page.wait_for_function("log.some(m => m.id === 45 && m.result)")
    assert frame.evaluate("document.body.childElementCount") == 0
    assert INPUT not in str(page.evaluate("log"))
    assert not requests and not errors, (requests, errors)
    context.close()


def main():
    with sync_playwright() as pw:
        browser = pw.chromium.launch(
            executable_path=shutil.which("google-chrome") or shutil.which("chromium")
        )
        exercise(browser)
        exercise(browser, palette=True)
        browser.close()
    print(
        "PASS Quiet Studio + palette, app-only paging, private strokes, explicit note & moment <64 KiB, teardown, 0 requests"
    )


if __name__ == "__main__":
    main()
