// This module accepts only simulated studies. No user marks are inputs.
import type {Movement, Sample} from './motion.js'
type Packet = {radii:number[], ghost:number[][], dry:number, smudge:number, seed:number, colors:string[]}
type Strand = [number,number,number,number]
type Stroke = {stage:string, samples:Sample[],motion:Movement[],strands:Strand[][]}
type View = {strokes:Stroke[]}
type Moment = {elapsed:number,travel?:number,fraction:number,stage:number}
type Stack = HTMLCanvasElement[] & {glaze?:number}
type Rect = [number,number,number,number]
type Draw = (time:number,moisture:number)=>HTMLCanvasElement
type Visit = (k:number, peak:number, i:number, u:number, distance:number)=>void
type Brush = {
  maxInkMask:(lines:number[][],w:number,h:number,radius:number,visit?:Visit)=>Uint8Array,
  texture:(p:Packet,raw:Uint8Array,alpha:Uint8Array,...rect:Rect)=>Uint8Array,
  compose:(ctx:CanvasRenderingContext2D,stack:Stack,stage:number)=>void
}
export function ink(B:Brush){
const W = 640,
  H = 288;
const unit = (x:number) => Math.min(1, Math.max(0, x));
const smooth = (x:number) => x * x * (3 - 2 * x);

// Project each bristle footprint once. Keep the time of *each* contact, not
// one time per pixel: a light crossing may precede a heavier pass.
function deposits(p:Packet, stroke:Stroke, withGround = false) {
  const { samples, motion, strands } = stroke;
  const duration = samples.at(-1)![2];
  const radius =
    stroke.stage === "underdrawing"
      ? Math.max(0.85, p.radii[0] * 0.5)
      : p.radii[stroke.stage === "structure" ? 0 : 1];
  const lines = strands.map((rows) => rows.flatMap(([x, y, , a]) => [x, y, a]));
  const spans = samples.map((s) => ({ start: s[2], end: s[2], dabs: [] as number[] }));
  const wet = 1 - p.dry / 255;
  B.maxInkMask(lines, W, H, radius, (k, peak, i, u, distance) => {
    const span = spans[i - 1];
    const pressure = (motion[i - 1][1] * (1 - u) + motion[i][1] * u) / 255;
    const taper = (motion[i - 1][2] * (1 - u) + motion[i][2] * u) / 255;
    const dwell = motion[i][3];
    // Inner hairs touch first. The footprint opens under pressure and
    // closes as the cone lifts. The last dry flecks settle more quickly.
    const edge = unit(distance / radius);
    const lag = edge * (1 - pressure) * (8 + 18 * taper);
    const t = span.start + u * (samples[i][2] - span.start);
    const start = t + Math.min(lag, (duration - t) * 0.45);
    const spread = Math.min(duration - start, 12 + wet * 24 + pressure * (18 + dwell * 0.64) + 12 * taper);
    span.dabs.push(k, peak, start, spread);
    span.end = Math.max(span.end, start + spread);
  });
  const under = withGround ? B.maxInkMask(p.ghost, W, H, Math.max(0.85, p.radii[0] * 0.5)) : null;
  const raw = new Uint8Array(W * H),
    alpha = new Uint8Array(W * H);
  // A just-deposited hair still carries liquid above the paper tooth.
  // Calculate that film from the contact's age, never from frame count.
  // The faint underdrawing has a separate, longer absorption clock.
  const drying = stroke.stage === "underdrawing" ? 0 : 100 + 112 * wet;
  const film = new Uint8Array(W * H),
    fresh:number[] = [];
  let prior = -1,
    first = 0;
  function advance(elapsed:number):Rect|null {
    if (elapsed === prior) return null;
    const reset = prior < 0 || elapsed < prior;
    if (reset) {
      first = 0;
      if (under) raw.set(under);
      else raw.fill(0);
    }
    prior = elapsed;
    let x0 = reset ? 0 : W,
      x1 = reset ? W : 0,
      y0 = reset ? 0 : H,
      y1 = reset ? H : 0;
    const touch = (k:number) => {
      const x = k % W,
        y = Math.floor(k / W);
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x + 1);
      y1 = Math.max(y1, y + 1);
    };
    for (const k of fresh) {
      film[k] = 0;
      touch(k);
    }
    fresh.length = 0;
    const strength = (0.74 + 0.16 * wet) * smooth(unit((duration - elapsed) / 95));
    for (let i = first; i < spans.length && spans[i].start <= elapsed; i++) {
      const { dabs, end } = spans[i];
      for (let j = 0; j < dabs.length; j += 4) {
        const k = dabs[j],
          peak = dabs[j + 1],
          dt = elapsed - dabs[j + 2],
          spread = dabs[j + 3];
        if (dt < 0) continue;
        const value = dt >= spread || elapsed >= duration ? peak : Math.round(peak * smooth(dt / spread));
        if (drying && dt < spread + drying) {
          const damp = Math.round(value * strength * (1 - smooth(unit((dt - spread) / drying))));
          if (damp > film[k]) {
            if (!film[k]) fresh.push(k);
            film[k] = damp;
            touch(k);
          }
        }
        if (value <= raw[k]) continue;
        raw[k] = value;
        touch(k);
      }
      if (i === first && elapsed >= end + drying) first++;
    }
    if (x0 >= x1) return null;
    // Smudge has at most three rings plus the neighbouring edge test.
    const pad = p.smudge ? 4 : 0;
    const box:Rect = [
      Math.max(0, x0 - pad),
      Math.max(0, y0 - pad),
      Math.min(W, x1 + pad),
      Math.min(H, y1 + pad),
    ];
    B.texture(p, raw, alpha, ...box);
    return box;
  }
  return { advance, alpha, raw, under, film };
}

function surface() {
  return Object.assign(document.createElement("canvas"), { width: W, height: H }).getContext("2d")!;
}
function inkLayer(p:Packet, stroke:Stroke, colour:string, under:boolean):Draw {
  const { advance, alpha, raw, film, under: ground } = deposits(p, stroke, under);
  const ctx = surface(),
    image = ctx.createImageData(W, H);
  const rgb = Number.parseInt(colour.slice(1), 16);
  // Wet search lines show exactly where the bristles touched. The paper
  // absorbs this thin film during the main pass. Never bridge a dry skip
  // or change the settled opacity.
  const searching = stroke.stage === "underdrawing";
  const wet:number[] = [];
  let x0 = W,
    y0 = H,
    x1 = 0,
    y1 = 0,
    lastWet = -1;
  for (let k = 0; k < image.data.length; k += 4) {
    image.data[k] = rgb >> 16;
    image.data[k + 1] = (rgb >> 8) & 255;
    image.data[k + 2] = rgb & 255;
    if (ground?.[k / 4]) {
      const x = (k / 4) % W,
        y = Math.floor(k / 4 / W);
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x + 1);
      y1 = Math.max(y1, y + 1);
      wet.push(k / 4);
    }
  }
  return (elapsed, moisture) => {
    let rect = advance(elapsed);
    if (searching && lastWet !== moisture) {
      // The isolated underdrawing in the layer view dries at the same
      // rate as the film under the main brush in the flat view.
      rect = [0, 0, W, H];
      lastWet = moisture;
    }
    if (rect) {
      const [l, t, r, b] = rect;
      for (let y = t; y < b; y++)
        for (let x = l; x < r; x++) {
          const k = y * W + x;
          image.data[4 * k + 3] = Math.max(alpha[k], searching ? Math.round(raw[k] * moisture) : film[k]);
        }
      ctx.putImageData(image, 0, 0, l, t, r - l, b - t);
    }
    if (wet.length && (moisture !== lastWet || (rect && moisture))) {
      lastWet = moisture;
      for (const k of wet)
        image.data[4 * k + 3] = Math.max(alpha[k], film[k], Math.round(moisture * ground![k]));
      ctx.putImageData(image, 0, 0, x0, y0, x1 - x0, y1 - y0);
    }
    return ctx.canvas;
  };
}

// Paper grain and wash are material fields, not polyline strokes. Let the
// wash spread from wet points along the main gesture, underneath the ink.
function spread(p:Packet, stack:Stack, view:View, wash:boolean):Draw {
  const source = stack[wash ? 1 : 0];
  const ctx = surface(),
    mask = surface(),
    pixels = mask.createImageData(W, H);
  const fronts = new Float32Array(W * H);
  const rows = view.strokes[2].samples;
  const seeds = rows.filter((r, i) => i % 4 === 0 && r[3]);
  const duration = rows.at(-1)![2];
  const at = (x:number, y:number) => {
    let t = 1;
    for (const [sx, sy, ms, load] of seeds) {
      // The wash bleeds away from several contacts, with denser bends
      // advancing through the support slightly sooner.
      const d = Math.hypot((x - sx) / W, (y - sy) / H);
      t = Math.min(t, (0.4 * ms) / duration + d * (1.2 + (0.4 * load) / 255) - (0.05 * load) / 255);
    }
    return t;
  };
  const pitch = 8,
    stride = W / pitch + 1;
  const grid =
    wash ?
    Float32Array.from({ length: stride * (H / pitch + 1) }, (_, i) =>
      at((i % stride) * pitch, Math.floor(i / stride) * pitch),
    ) : null;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const k = y * W + x;
      const fibres =
        0.026 * Math.sin(0.079 * y + 0.028 * x + p.seed) + 0.012 * Math.sin(0.37 * y - 0.017 * x);
      let t = (0.75 * x) / W + (0.25 * y) / H;
      if (wash) {
        const i = Math.floor(y / pitch) * stride + Math.floor(x / pitch);
        const u = (x % pitch) / pitch,
          v = (y % pitch) / pitch;
        t =
          (1 - v) * (grid![i] * (1 - u) + grid![i + 1] * u) +
          v * (grid![i + stride] * (1 - u) + grid![i + stride + 1] * u);
      }
      fronts[k] = unit(t + fibres);
    }
  if (wash) {
    // The wash usually occupies just the centre of the support. Time its
    // advance by the pigment in that area rather than the empty margins.
    const alpha = source.getContext("2d")!.getImageData(0, 0, W, H).data;
    const bins = new Uint32Array(256);
    let total = 0;
    for (let k = 0; k < fronts.length; k++) {
      const a = alpha[4 * k + 3];
      total += a;
      bins[Math.floor(fronts[k] * 255)] += a;
    }
    if (total) {
      function quantile(f: number): number {
        let sum = 0;
        for (let i = 0; i < 256; i++) {
          sum += bins[i];
          if (sum >= total * f) return i / 255;
        }
        return 1;
      }
      const start = quantile(0.005),
        range = Math.max(0.04, quantile(0.97) - start);
      for (let k = 0; k < fronts.length; k++) fronts[k] = unit((fronts[k] - start) / range);
    }
  }
  const width = wash ? 0.46 : 0.33;
  let previous = -1;
  return (fraction) => {
    if (fraction >= 1) return source;
    if (fraction === previous) return ctx.canvas;
    previous = fraction;
    for (let k = 0; k < fronts.length; k++) {
      const u = unit((fraction - fronts[k] * (1 - width)) / width);
      pixels.data[k * 4 + 3] = Math.round(255 * smooth(u));
    }
    mask.putImageData(pixels, 0, 0);
    ctx.clearRect(0, 0, W, H);
    if (!wash) {
      ctx.fillStyle = p.colors[0];
      ctx.fillRect(0, 0, W, H);
    }
    ctx.drawImage(source, 0, 0);
    ctx.globalCompositeOperation = "destination-in";
    ctx.drawImage(mask.canvas, 0, 0);
    ctx.globalCompositeOperation = "source-over";
    return ctx.canvas;
  };
}

function painter(p:Packet, stack:Stack, view:View) {
  const layers = new Map<string|number,Draw>();
  function prepare(stage:number, isolated = false) {
    const under = stage === 2 && !isolated;
    const key = under ? "combined" : stage;
    if (!layers.has(key)) {
      const draw =
        stage === 0 || stage === 3
          ? spread(p, stack, view, stage === 3)
          : inkLayer(p, view.strokes[stage], p.colors[stage === 4 ? 3 : 2], under);
      layers.set(key, draw);
    }
    return layers.get(key)!;
  }
  function layer(m:Moment, isolated = false, stage = m.stage) {
    const elapsed = stage === m.stage ? (m.travel ?? m.elapsed) : view.strokes[stage].samples.at(-1)![2];
    const moisture = m.stage === 2 ? 1 - smooth(unit(m.fraction / 0.68)) : 1;
    return prepare(stage, isolated)(stage === 0 || stage === 3 ? m.fraction : elapsed, moisture);
  }
  const empty = surface().canvas;
  function paint(ctx:CanvasRenderingContext2D, m:Moment) {
    if (m.stage === 0) {
      ctx.fillStyle = p.colors[0];
      ctx.fillRect(0, 0, W, H);
      // Untreated paper reflects slightly more light before sizing.
      ctx.fillStyle = "rgba(255,255,255,.22)";
      ctx.fillRect(0, 0, W, H);
      ctx.drawImage(layer(m), 0, 0);
      return;
    }
    const partial:Stack = stack.slice();
    partial.glaze = stack.glaze;
    if (m.stage < 3) partial[1] = empty;
    partial[m.stage === 3 ? 1 : m.stage === 4 ? 3 : 2] = layer(m);
    B.compose(ctx, partial, m.stage === 4 ? 4 : 3);
  }
  return { paint, layer, prepare };
}
return {deposits,painter}
}
