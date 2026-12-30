"""Capture three identical crops from public inputs with the existing offline Canvas2D renderer."""

from __future__ import annotations

import base64
import shutil
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
PROMPTS = ["月亮是紅的。不對，改成藍色。", "月亮是紅的……也許是藍的。", "月亮是紅的，同時也是藍色。"]


def main():
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=shutil.which("google-chrome") or shutil.which("chromium"))
        page = browser.new_page(offline=True)
        for name in ("canon-data", "resonances", "material-data", "materials", "gesture",
                     "meaning", "reading", "pigment", "brush", "touch", "paint"):
            page.add_script_tag(path=ROOT / "gallery" / f"{name}.js")
        result = page.evaluate("""words => {
          const strip = document.createElement('canvas');
          strip.width = 1232;
          strip.height = 400;
          const ctx = strip.getContext("2d");
          words.forEach((raw, i) => {
            const model = AtelierReading.compose(raw, ATELIER_CANON, ATELIER_NOTES);
            const sheet = AtelierPrint.draw(document.createElement('canvas'), model, 0, 1000);
            ctx.drawImage(sheet, 436, 143, 400, 400, i * 416, 0, 400, 400);
          });
          return strip.toDataURL('image/png').split(',')[1];
        }""", PROMPTS)
        browser.close()
    output = ROOT / "docs/quiet-studio/meaning.png"
    output.write_bytes(base64.b64decode(result, validate=True))
    print(output)


if __name__ == "__main__":
    main()
