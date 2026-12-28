"""Optional shader parity on local SwiftShader. Only repository code runs offline."""

import base64
import shutil
from pathlib import Path

from playwright.sync_api import sync_playwright

PAPER = Path(__file__).resolve().parents[1] / "gallery/paper.js"
SHADERS = """async () => {
  const ctx = document.querySelector("canvas").getContext("2d");
  ctx.fillStyle = "#f1e9d7";
  ctx.fillRect(0,0,191,137);
  ctx.fillStyle = "#142a39";
  ctx.fillRect(55,20,70,82);
  const source = ctx.getImageData(0,0,191,137), passes = [];
  for (const preset of [null,...Object.keys(AtelierMaterialData.physical)]) {
    ctx.putImageData(source,0,0);
    const backend = await AtelierPaper.apply(ctx,[241,233,215],0,AtelierMaterials.profile(preset));
    const pixels = ctx.getImageData(0,0,191,137).data;
    let bytes="";
    for(let i=0; i<pixels.length; i+=8192) bytes+=String.fromCharCode(...pixels.subarray(i,i+8192));
    passes.push([backend,btoa(bytes)]);
  }
  return passes;
}"""


def main():
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            executable_path=shutil.which("google-chrome") or shutil.which("chromium"),
            headless=True,
            args=[
                "--enable-unsafe-webgpu",
                "--enable-unsafe-swiftshader",
                "--use-angle=swiftshader",
                "--enable-features=Vulkan",
                "--use-vulkan=swiftshader",
                "--disable-vulkan-surface",
            ],
        )
        context = browser.new_context(offline=True)
        errors = []
        results = []
        for expected in ("webgpu", "webgl2"):
            page = context.new_page()
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.on("console", lambda msg: errors.append(msg.text) if msg.type == "error" else None)
            # Intercept a trustworthy loopback origin. Never start a server.
            page.route(
                "http://127.0.0.1/**",
                lambda route: route.fulfill(
                    content_type="text/html",
                    body='<link rel="icon" href="data:,"><canvas width="191" height="137"></canvas>',
                ),
            )
            page.goto("http://127.0.0.1/paper")
            for name in ("material-data.js", "materials.js", "paper.js"):
                page.add_script_tag(content=(PAPER.parent / name).read_text(encoding="utf8"))
            if expected == "webgl2":
                page.evaluate("Object.defineProperty(navigator,'gpu',{value:undefined})")
            samples = page.evaluate(SHADERS)
            assert len({b64 for _, b64 in samples}) == 10
            assert samples == page.evaluate(SHADERS), "Nondeterministic pass"
            profiles = []
            for backend, b64 in samples:
                pixels = base64.b64decode(b64)
                assert backend == expected and not errors, (expected, backend, errors)
                assert all(alpha == 255 for alpha in pixels[3::4])
                profiles.append(pixels)
            backend, pixels = samples[0][0], profiles[0]
            assert backend == expected and not errors, (expected, backend, errors)
            reds = pixels[0::4]
            assert len(set(reds[:191])) > 10 and min(reds) < 30 and max(reds) > 230
            results.append(profiles)
            page.close()
        browser.close()
    delta = max(sum(abs(a - b) for a, b in zip(x, y)) / len(x) for x, y in zip(*results))
    assert delta < 1, delta
    print(
        f"PASS WebGPU and WebGL 2 on SwiftShader, 9 media + neutral, maximum mean byte difference {delta:.4f}"
    )


if __name__ == "__main__":
    main()
