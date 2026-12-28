"""Optional shader parity on local SwiftShader. Only repository code runs offline."""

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
  const backend = await AtelierPaper.apply(ctx,[241,233,215],0);
  return [backend, Array.from(ctx.getImageData(0,0,191,137).data)];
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
            page.add_script_tag(content=PAPER.read_text(encoding="utf8"))
            if expected == "webgl2":
                page.evaluate("Object.defineProperty(navigator,'gpu',{value:undefined})")
            backend, pixels = page.evaluate(SHADERS)
            assert backend == expected and not errors, (expected, backend, errors)
            assert (backend, pixels) == tuple(page.evaluate(SHADERS)), "Nondeterministic pass"
            reds = pixels[0::4]
            assert len(set(reds[:191])) > 10 and min(reds) < 30 and max(reds) > 230
            assert all(alpha == 255 for alpha in pixels[3::4])
            results.append(pixels)
            page.close()
        browser.close()
    delta = sum(abs(a - b) for a, b in zip(*results)) / len(results[0])
    assert delta < 1, delta
    print(f"PASS WebGPU and WebGL 2 on SwiftShader, deterministic strokes, mean byte difference {delta:.4f}")


if __name__ == "__main__":
    main()
