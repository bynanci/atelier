// Standalone opt-in fixture, also used by browser_spacetime.py. Nothing here
// is bundled with the studio or inspects a user's drawing.
"use strict";
async function runSpacetimeBenchmark({ frames = 180, width = 768, height = 400, windowT = 1 } = {}) {
  const nodes = [];
  const C = AtelierChronicle,
    S = AtelierSpacetime;
  const log = C.studio(1000, 520);
  for (let k = 0; k < 50; k++) {
    const samples = [];
    for (let j = 0; j <= 100; j++) {
      const a = j * 0.052 + k * 0.017;
      samples.push([
        500 + 350 * Math.cos(a) + k,
        260 + 165 * Math.sin(a) + 0.14 * j,
        j * 9,
        Math.round(640 + 261 * Math.sin(a * 2)),
        0,
        0,
      ]);
    }
    nodes.push({ samples, startMs: k * 1100, colour: "#9A4520" });
  }
  C.appendMarks(log, nodes);
  const geometry = S.mesh(log, 20000);
  const floor = document.createElement("canvas");
  floor.width = 1000;
  floor.height = 520;
  const ctx = floor.getContext("2d");
  ctx.fillStyle = "#FAEFD9";
  ctx.fillRect(0, 0, 1000, 520);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  canvas.style.width = width + "px";
  canvas.style.height = height + "px";
  document.getElementById("preview").replaceChildren(canvas);
  const g = S.graphics(canvas, geometry, floor);
  if (!g) throw Error("Benchmark needs WebGL 2");
  const gl = canvas.getContext("webgl2"),
    info = gl.getExtension("WEBGL_debug_renderer_info");
  const renderer = info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : "unknown";
  const software_or_unknown =
    /swiftshader|llvmpipe|softpipe|software|virtual|webgl renderer|basic render|unknown/i.test(renderer);
  let background = document.hidden;
  const track = () => {
    background ||= document.hidden;
  };
  document.addEventListener("visibilitychange", track);
  const samples = [];
  async function draw(n) {
    for (let i = 0; i < n; i++) {
      await new Promise(requestAnimationFrame);
      g.draw(S.camera(width, height, 1000 / 520, i * 0.024, 0.56), { slice: i / n, window: windowT });
      samples.push(performance.now());
    }
  }
  try {
    await draw(25);
    gl.finish();
    samples.length = 0;
    await draw(frames + 1);
    gl.finish();
    const elapsed = performance.now() - samples[0],
      intervals = samples
        .slice(1)
        .map((v, i) => v - samples[i])
        .sort((a, b) => a - b);
    const p95 = intervals[Math.floor(0.95 * intervals.length)];
    const error = gl.getError();
    if (background || gl.isContextLost()) throw Error("Keep this test visible with WebGL 2 available.");
    return {
      renderer,
      software_or_unknown,
      width,
      height,
      windowT,
      vertices: geometry.vertices,
      segments: geometry.count,
      batches: g.instances,
      frames,
      ms: Math.round(elapsed),
      fps: +((1000 * frames) / elapsed).toFixed(2),
      p95_ms: +p95.toFixed(2),
      error,
    };
  } finally {
    document.removeEventListener("visibilitychange", track);
    g.destroy(true);
    canvas.remove();
  }
}
