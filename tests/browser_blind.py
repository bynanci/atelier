"""Run a fictitious offline review, download, resume on mobile and validate the result."""

from __future__ import annotations

import json
import shutil
import sys
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import eval_2afc as blind  # noqa: E402


def main() -> None:
    rows, mapping = blind.prepare(
        [
            ("studio", "hidden-first", blind.bench.STUDIO_PATH),
            ("studio", "hidden-second", blind.bench.STUDIO_PATH),
        ],
        "human",
        "A",
    )
    # A review file must handle arbitrary model output as text.
    unsafe = '</script><img src="https://example.invalid/fake.png" onerror="alert(1)">'
    rows[0]["A"] = unsafe
    html = blind.render_html(rows)
    errors = []
    requests = []
    with sync_playwright() as pw:
        browser = pw.chromium.launch(
            executable_path=shutil.which("google-chrome") or shutil.which("chromium")
        )

        def session(width):
            page = browser.new_page(offline=True, viewport={"width": width, "height": 790})
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.on(
                "request",
                lambda req: requests.append(req.url) if req.url.startswith(("http:", "https:")) else None,
            )
            page.set_content(html)
            assert not page.evaluate("document.documentElement.scrollWidth > innerWidth")
            expect(page.locator("#next")).to_be_disabled()
            assert page.text_content("#A") == unsafe and not page.locator("img").count()
            return page

        desktop = session(1280)
        desktop.click('[data-choice="A"]')
        desktop.click("#next")
        desktop.click("#back")
        expect(desktop.locator('[data-choice="A"]')).to_have_attribute("aria-pressed", "true")
        desktop.click('[data-choice="tie"]')
        desktop.click("#locale")
        expect(desktop.locator("#count")).to_have_text("Reviewed 1 / 36")
        with desktop.expect_download() as first:
            desktop.click("#save")
        saved = first.value.path().read_bytes()
        assert json.loads(saved) == {"id": rows[0]["id"], "choice": "tie"}
        desktop.close()

        page = session(360)

        def restore(data):
            page.set_input_files(
                "#file", {"name": "decisions.jsonl", "mimeType": "text/plain", "buffer": data}
            )

        restore(saved)
        expect(page.locator("#position")).to_have_text("第 2 組")
        restore(saved + saved)
        expect(page.locator("#message")).to_contain_text("衝突")
        expect(page.locator("#count")).to_have_text("已讀 1 / 36")
        # Complete both rounds without network traffic, then use the real scorer.
        page.evaluate(
            """n => {
          for(let i=1;i<n;i++){
            document.querySelector('[data-choice=tie]').click();
            if(i<n-1) document.getElementById("next").click();
          }
        }""",
            len(rows),
        )
        expect(page.locator("#count")).to_have_text("已讀 36 / 36")
        with page.expect_download() as completed:
            page.click("#next")
        ballots = blind.runner.load_jsonl(completed.value.path())
        assert blind.score(mapping, ballots)["outcomes"]["tie"] == 18
        browser.close()
    assert not errors and not requests, (errors, requests)
    print("PASS desktop and mobile blind review, progress transfer, inert answers and 36 test decisions")


if __name__ == "__main__":
    main()
