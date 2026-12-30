"""Optional local Chromium comparison. Supply a trusted checkout of v4.1.0."""
import argparse
import json
import shutil
import statistics
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
LIBRARIES = ("canon-data", "resonances", "material-data", "materials", "gesture", "meaning",
             "reading", "pigment", "brush", "touch", "media", "paint")
DRAW = """async ([prompt, preset, edition, width]) => {
    const model = AtelierReading.compose(prompt, ATELIER_CANON, ATELIER_NOTES);
    if (preset) model.material = AtelierMaterials.profile(preset);
    const canvas = document.createElement('canvas');
    const t = performance.now();
    AtelierPrint.draw(canvas, model, edition, width);
    const ms = performance.now() - t;
    const pixels = canvas.getContext('2d').getImageData(0, 0, width, canvas.height).data;
    const sha = await crypto.subtle.digest('SHA-256', pixels);
    return [ms, Array.from(new Uint8Array(sha), x => x.toString(16).padStart(2,'0')).join('')];
}"""


def studio(browser, repo):
    page = browser.new_page(offline=True)
    page.goto((repo / "README.md").resolve().as_uri())
    for name in LIBRARIES:
        page.add_script_tag(path=repo / "gallery" / (name + ".js"))
    return page


def compare(baseline, rounds):
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=shutil.which("google-chrome"), args=["--disable-gpu"])
        pages = [studio(browser, root) for root in (baseline, ROOT)]
        presets = pages[0].evaluate("Object.keys(AtelierMaterialData.physical)")
        cases = [
            ("月亮是紅的……也許是藍的。", p, edition, w)
            for p in presets for edition, w in ((0, 237), (2, 412))
        ]
        timed = [
            ("這裡我自己來。", None, 0, 1500),
            ("月亮是紅的……也許是藍的。", None, 0, 1500),
            ("一隻鯨魚。海裡。", None, 0, 1500),
        ]
        results = []
        for i, case in enumerate(cases + timed):
            samples = [[], []]
            digest = None
            repeat = 1 if i < len(cases) else rounds + 1
            for r in range(repeat):
                for j in ((0, 1) if (i + r) % 2 == 0 else (1, 0)):
                    ms, sha = pages[j].evaluate(DRAW, case)
                    if digest and sha != digest:
                        raise ValueError(f"RGBA changed for {case} in run {r}, variant {j}")
                    digest = sha
                    if r:
                        samples[j].append(ms)
            row = {"case": case, "sha256": digest}
            if samples[0]:
                row.update(samples_ms=samples, median_ms=list(map(statistics.median, samples)))
            results.append(row)
        return {"chromium": browser.version, "cases": results}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("baseline", type=Path)
    parser.add_argument("--rounds", type=int, default=5, choices=range(1, 51))
    args = parser.parse_args()
    print(json.dumps(compare(args.baseline, args.rounds), ensure_ascii=False, indent=2))
