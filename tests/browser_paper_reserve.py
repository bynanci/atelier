"""A held sheet must reproduce the paper or the exact last permitted contact."""
import base64
import shutil

from playwright.sync_api import expect, sync_playwright

from browser_studio import ROOT, fits, nonempty


EVIDENCE = """() => {
  const compose = raw => AtelierReading.compose(raw, ATELIER_CANON, ATELIER_NOTES);
  const check = (ok, message) => { if (!ok) throw Error(message); };
  function paint(model, limit) {
    const canvas = document.createElement("canvas");
    const record = limit === undefined ? null : {index: 0, limit};
    AtelierPrint.draw(canvas, model, 0, 400, record);
    return new Uint32Array(canvas.getContext("2d").getImageData(0, 0, 400, 432).data.buffer);
  }
  const changes = (a, b) => a.reduce((sum, x, i) => sum + Number(x !== b[i]), 0);
  const paper = paint(compose("有一盞燈。不要畫燈。"));
  const media = AtelierMedia.analyzeImage(new Uint8Array([12, 25, 31, 255]), 1, 1);
  const saved = JSON.stringify(media);
  const extras = { voice: [1,0,.5], media, link: { work: ATELIER_CANON[0] }, explicitArtist: true };
  const stats = {};
  for (const raw of ["", "……", "這裡我自己來。", "還沒想好。", "先不要畫。", "停在這裡。",
                     "留白。", "先不要畫。深夜。", "Leave it blank."]) {
    const model = compose(raw);
    const diff = changes(paper, paint(model));
    check(diff === 0, "uninvited ink: " + raw);
    check(changes(paper, paint({...model, ...extras})) === 0, "implicit transfer: " + raw);
    stats[raw] = diff;
  }
  check(saved === JSON.stringify(media), "attachment modified");
  function same(prefix, tail, limit) {
    const before = paint(compose(prefix), limit), after = paint(compose(prefix + tail));
    const diff = changes(before, after);
    check(changes(paper, before) > 200, "positive control was empty");
    check(diff === 0, "a later phrase changed earlier paint: " + prefix + tail + " " + diff);
    stats[prefix + tail] = diff;
  }
  same("月亮。", "這裡我自己來。");
  same("一筆，停在一半。", "剩下我自己畫。");
  same("紅月亮。", "畫到這裡就好。深夜。木版畫。一座山。");
  same("兩筆。第一筆重。", "第二筆我自己畫。", 1);
  same("Three strokes.", "I'll draw the last stroke.", 2);
  const first = paint(compose("兩筆。"), 1), two = paint(compose("兩筆。"));
  const removed = changes(first, two);
  check(removed > 300, "there was no second contact to remove");
  const full = paint(compose("一筆，往右。"));
  const half = paint(compose("一筆，往右。另一半我自己來。"));
  check(changes(full, half) > 300, "the brush failed to lift");
  check(changes(half, paint(compose("一筆，往右，畫到一半就停。"))) === 0, "wrong lift");
  return { pixels: paper.length, changes: stats, secondStrokePixels: removed };
}"""


def main():
    errors = []
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=shutil.which("google-chrome") or shutil.which("chromium"))
        page = browser.new_page(offline=True, locale="zh-TW", viewport={"width": 390, "height": 850})
        page.set_default_timeout(20_000)
        page.on("pageerror", lambda err: errors.append(str(err)))
        page.on("request", lambda req: errors.append(req.url) if req.url.startswith(("http:", "https:")) else None)
        page.set_content((ROOT / "dist/atelier.html").read_text(encoding="utf-8"))
        print(page.evaluate(EVIDENCE))

        def snapshot(selector):
            return page.locator(selector).evaluate("canvas => canvas.toDataURL()")

        def submit(raw):
            if page.is_visible("#reading"):
                page.click("#revise")
            page.fill("#words", raw)
            page.click("#make")
            expect(page.locator("#reading")).to_be_visible(timeout=20_000)
            assert page.text_content("#original") == raw
            fits(page)

        expect(page.locator("#make")).to_have_text("從白紙開始")
        submit("")
        paper = snapshot("#print")
        expect(page.locator("#process")).to_be_hidden()
        expect(page.locator("#edition")).to_be_hidden()
        expect(page.locator("#artist-select")).to_be_hidden()
        raw = "一筆，往右，畫到一半就停。剩下我自己來。"
        submit(raw)
        assert paper != snapshot("#print")
        expect(page.locator("#artist-select")).to_be_visible()
        expect(page.locator("#pen")).to_have_text("接著畫")
        page.click("#pen")
        page.locator("#marks").click()
        page.click("#done")
        assert nonempty(page, "#marks")
        hand = snapshot("#marks")
        page.click("#revise")
        page.click("#clear")
        page.click("#make")
        expect(page.locator("#reading")).to_be_visible(timeout=20_000)
        assert paper == snapshot("#print")
        assert hand == snapshot("#marks")
        submit("這裡我自己來。")
        assert paper == snapshot("#print")
        assert hand == snapshot("#marks")
        page.click("#process")
        expect(page.locator("#excerpt")).to_have_text("你留下的筆跡")
        expected = snapshot("#proof")
        assert expected != paper
        page.keyboard.press("Escape")
        with page.expect_download() as file:
            page.click("#download")
        # Compare every decoded export pixel with the hand-only replay.
        png = base64.b64encode(file.value.path().read_bytes()).decode()
        assert page.evaluate("""async ([a,b]) => {
          async function decode(url) {
            const im = new Image(); im.src = url; await im.decode();
            const c = document.createElement("canvas"); c.width = im.width; c.height = im.height;
            const g = c.getContext("2d"); g.drawImage(im, 0, 0);
            return g.getImageData(0, 0, c.width, c.height).data;
          }
          const x = await decode(a), y = await decode(b);
          return x.length === y.length && x.every((v,i) => v === y[i]);
        }""", [expected, "data:image/png;base64," + png])
        assert not errors, errors
        browser.close()
        print("PASS blank start, unchanged hand layer, hand-only replay and exact PNG export")


if __name__ == "__main__":
    main()
