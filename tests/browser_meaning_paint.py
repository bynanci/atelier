"""Check the pixels of local, simulated marks. No participant data or hardware GPU required."""
from pathlib import Path
import shutil

from playwright.sync_api import sync_playwright

GALLERY = Path(__file__).resolve().parents[1] / "gallery"

CHECK = """() => {
  const compose = raw => AtelierReading.compose(raw, ATELIER_CANON, ATELIER_NOTES);
  const check = (ok, why) => { if (!ok) throw new Error(why); };
  const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
  const width = 400;
  function pixels(model, marks = model.marks, edition = 0) {
    const canvas = AtelierPrint.draw(document.createElement('canvas'), {...model, marks}, edition, width);
    const image = canvas.getContext('2d').getImageData(0, 0, width, canvas.height);
    return new Uint32Array(image.data.buffer);
  }
  // Count strong pigment differences in RGB8, independent of host byte order.
  function colour(a) {
    const bytes = new Uint8Array(a.buffer);
    let red = 0, blue = 0;
    for (let k = 0; k < bytes.length; k += 4) {
      const d = bytes[k] - bytes[k + 2];
      if (d > 60) red++;
      if (d < -60) blue++;
    }
    return {red, blue};
  }
  const x = i => (i % width + .5) * 1000 / width;
  const y = i => (Math.floor(i / width) + .5) * 1000 / width;
  const moon = compose('月亮是紅的……也許是藍的。');
  const frames = AtelierReading.frames(moon);
  check(frames.length === 2 && moon.marks.length === 1, 'one tentative moon, two stages');
  const first = pixels(moon, frames[0].marks), trial = pixels(moon);
  check(same(trial, pixels(moon, frames[1].marks)), 'last frame differs');
  check(same(trial, pixels(compose(moon.raw))), 'same input and edition drifted');
  check(!same(trial, pixels(moon, moon.marks, 1)), 'edition did not change');
  // The recorded moon has centre (636,343), radius 129 in the paper coordinate
  // system. Allow the material finish a small margin for capillary displacement.
  let before = 0, after = 0;
  for (let i = 0; i < trial.length; ++i) {
    if (trial[i] === first[i]) continue;
    const dx = x(i) - 636, dy = y(i) - 343, r = Math.hypot(dx,dy);
    check(r > 85 && r < 146, 'candidate colour escaped rim');
    const angle = Math.atan2(dy, dx);
    check(Math.abs(angle - 2.44) > 0.045, 'unpainted break was filled');
    if (angle > 2.5) before++;
    if (angle < 2.3) after++;
  }
  check(before > 60 && after > 30, 'missing contact beside lift');
  const t = colour(trial);
  check(t.blue > 55 && t.blue < t.red / 8, 'candidate did not stay local');
  for (const subject of ['月亮', '太陽', '圓圈', '方塊', '三角形']) {
    const both = compose(subject + '是紅的，同時也是藍色。');
    const c = colour(pixels(both));
    check(both.marks.length === 1 && c.red > 1000 && c.blue > c.red / 3, 'lost coexistence ' + subject);
  }
  const scene = '左邊的黃色方塊。右邊的紅月亮。';
  const repaint = compose(scene + '不對，改成藍色。');
  const stages = AtelierReading.frames(repaint);
  const previous = pixels(repaint, stages.at(-2).marks), corrected = pixels(repaint);
  check(same(previous, pixels(compose(scene))), 'changing the moon moved the underlying paper');
  check(previous.every((v,i) => x(i) > 600 || v === corrected[i]), 'unrelated subject changed');
  check(colour(previous).blue < 5 && colour(corrected).blue > 4000, 'moon not corrected');
  const only = colour(pixels(compose('月亮是紅的。不對，改成藍色。')));
  check(only.blue > 4000 && only.red < 5, 'residue from earlier pigment');
  const withdrawn = compose('有一盞燈。不要畫燈。');
  const bare = pixels(withdrawn);
  // Grain remains on the empty support, but no stroke or wording-dependent wash.
  check(withdrawn.marks.length === 0 && new Uint8Array(bare.buffer).every(v => v > 175) &&
    same(bare, pixels({...withdrawn, groundKey:'other paper seed'})), 'withdrawn lamp left a mark');
  check(AtelierReading.frames(withdrawn).every(f => same(bare, pixels(withdrawn, f.marks))), 'lamp returned');

  const wish = compose('我想回家，又不想回家。');
  const steps = AtelierReading.frames(wish);
  check(steps.length === 2 && wish.marks.length === 1, 'expected a single two-part gesture');
  const paper = pixels(wish, []), out = pixels(wish, steps[0].marks), back = pixels(wish);
  let away = 0, returning = 0, bottom = 0, top = Infinity;
  for (let i = 0; i < back.length; i++) {
    if (out[i] !== paper[i]) {
      check(out[i] === back[i], 'return overwrote first movement');
      bottom = Math.max(bottom, y(i));
      away++;
    } else if (out[i] !== back[i]) {
      top = Math.min(top, y(i));
      returning++;
    }
  }
  check(away > 500 && returning > 300 && top - bottom > 8, 'gesture lacks separated return');
  check(same(back, pixels(wish, steps[1].marks)), 'final gesture differs from replay');
  const media = AtelierMedia.analyzeImage(new Uint8Array([242, 239, 221, 255]), 1, 1);
  const attached = {...wish, media, link:{work:ATELIER_CANON[0]}};
  const source = JSON.stringify(media);
  check(!same(pixels(attached, steps[0].marks), pixels(attached)), 'attachment hid the return');
  check(same(pixels(attached, []), pixels({...attached, autoCaption:true})), 'automatic overlay');
  check(source === JSON.stringify(media), 'attachment was modified');
  check(compose('用生宣。' + moon.raw).material.preset === 'raw_xuan_ink', 'lost explicit paper');
  const presets = Object.keys(AtelierMaterialData.physical);
  for (const name of presets) {
    const material = AtelierMaterials.profile(name);
    const sample = colour(pixels({...moon, material}));
    check(sample.blue > 40 && sample.red > 5000, 'candidate pigment lost on ' + name);
    const w = {...wish, material};
    check(!same(pixels(w, steps[0].marks), pixels(w)), 'return lost on ' + name);
  }
  return {presets:presets.length, before, after, away, returning};
}"""


def main():
    errors = []
    with sync_playwright() as pw:
        browser = pw.chromium.launch(
            executable_path=shutil.which("google-chrome") or shutil.which("chromium"),
            args=["--disable-gpu"],
        )
        page = browser.new_page(offline=True)
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.on("request", lambda request: errors.append(request.url))
        for name in ("canon-data", "resonances", "material-data", "materials", "gesture",
                     "meaning", "reading", "pigment", "brush", "touch", "media", "paint"):
            page.add_script_tag(path=GALLERY / (name + ".js"))
        result = page.evaluate(CHECK)
        assert not errors and result["presets"] == 9, (errors, result)
        print("PASS local pigment, stable paper, withdrawal and separated return", result)
        browser.close()


if __name__ == "__main__":
    main()
