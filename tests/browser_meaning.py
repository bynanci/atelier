"""Exercise the real standalone passage controls and saved note, with public examples only."""
import shutil

from playwright.sync_api import expect, sync_playwright

from browser_studio import ROOT, fits, nonempty


def pixels(page, selector="#proof"):
    return page.locator(selector).evaluate("c => c.toDataURL()")


def pigment(page):
    return page.locator("#proof").evaluate("""c => {
      const data = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let red = 0, blue = 0, sum = 0;
      for (let i = 0; i < data.length; i += 4) {
        const delta = data[i] - data[i+2];
        if (delta > 60) red++;
        if (delta < -60) blue++;
        if (Math.abs(delta) > 60) sum += (i/4) % c.width;
      }
      return [red, blue, sum / ((red + blue) * c.width)];
    }""")


def main():
    errors = []
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=shutil.which("google-chrome") or shutil.which("chromium"))
        page = browser.new_page(offline=True, locale="zh-TW", reduced_motion="reduce",
                                viewport={"width": 390, "height": 844})
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.on("request", lambda req: errors.append(req.url) if req.url.startswith(("http:", "https:")) else None)
        page.set_content((ROOT / "dist/atelier.html").read_text(encoding="utf-8"))

        def paint(raw, button="#start"):
            if page.is_visible("#reading"):
                page.click(button)
            page.fill("#words", raw)
            page.click("#make")
            expect(page.locator("#reading")).to_be_visible(timeout=20_000)
            assert page.text_content("#original") == raw
            assert not errors, errors

        def step(action, phrase):
            if action.startswith("#"):
                page.click(action)
            else:
                page.keyboard.press(action)
            expect(page.locator("#story")).to_be_visible(timeout=15_000)
            expect(page.locator("#excerpt")).to_have_text(phrase, timeout=15_000)
            fits(page)

        def download():
            with page.expect_download() as file:
                page.click("#saveNote")
            return file.value.path().read_text(encoding="utf-8")

        corrected = "月亮是紅的。不對，改成藍色。"
        paint(corrected)
        final = pixels(page, "#print")
        step("#process", "月亮是紅的")
        red, blue, centre = pigment(page)
        assert red > 10000 and blue < 100, (red, blue)
        step("ArrowRight", "不對，改成藍色")
        red, blue, here = pigment(page)
        assert blue > 10000 and red < 100 and abs(here - centre) < .004, (red, blue, here, centre)
        assert pixels(page) == final
        page.keyboard.press("Escape")
        note = download()
        assert corrected in note and "1. 月亮是紅的" in note and "2. 不對，改成藍色" in note

        maybe = "月亮是紅的……也許是藍的。"
        paint(maybe)
        assert "邊緣" in page.inner_text("#perspective")
        step("#process", "月亮是紅的")
        start = pixels(page)
        step("#later", "……")
        assert start == pixels(page)
        step("ArrowRight", "也許是藍的")
        red, blue, _ = pigment(page)
        assert 0 < blue < red / 8
        assert pixels(page) == pixels(page, "#print")
        step("ArrowLeft", "……")
        assert start == pixels(page)
        page.keyboard.press("Escape")
        assert "2. ……\n筆先停" in download()

        paint("有一盞燈。不要畫燈。")
        expect(page.locator("#process")).to_be_hidden()
        assert "不落筆" in page.inner_text("#decisions")
        paint("一盞燈。紅色的月亮。改成藍色。別畫燈。")
        step("#process", "紅色的月亮")
        step("#later", "改成藍色")
        expect(page.locator("#later")).to_be_disabled()
        page.keyboard.press("Escape")
        assert "燈" not in download().split("逐句看畫\n", 1)[1].split("\n\n\n", 1)[0]

        paint("我想回家，又不想回家。")
        step("#process", "我想回家")
        away = pixels(page)
        step("#later", "又不想回家")
        assert away != pixels(page) == pixels(page, "#print")
        page.keyboard.press("Escape")
        assert "向回走" in page.inner_text("#perspective")
        page.click("#pen")
        page.locator("#marks").click()
        page.click("#done")
        assert nonempty(page, "#marks")
        hand = pixels(page, "#marks")
        rewrite = "我只想留住那一點白。"
        page.click("#rewrite")
        page.fill("#comment", rewrite)
        page.click("#apply")
        both = "The moon is red, and also blue."
        paint(both, "#revise")
        page.click("#en")
        assert page.inner_text("#perspective") == rewrite
        step("#process", "The moon is red")
        step("#later", "and also blue")
        red, blue, _ = pigment(page)
        assert blue > red / 3 and red > 10000
        step("#later", "Marks by hand")
        page.keyboard.press("Escape")
        note = download()
        assert both in note and rewrite in note and "我想回家" not in note
        assert hand == pixels(page, "#marks")
        assert not errors, errors
        print("PASS offline replay, same-position correction, exact hold, withdrawal, return, bilingual TXT, hand layer")
        browser.close()


if __name__ == "__main__":
    main()
