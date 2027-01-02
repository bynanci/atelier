/** Shared canvas constants, deterministic PRNG, paper finish, and kit types for paint.ts. */
import type { Model } from "./reading.js";
import type { Mark } from "./meaning.js";
import type touch from "./touch.js";
import type media from "./media.js";

export type Random = (lo?: number, hi?: number) => number;
export type Style = ReturnType<typeof media.styleProfile>;
export type Media = ReturnType<typeof media.analyzeImage | typeof media.analyzeVideoFrames | typeof media.analyzeAudioPCM>;
export type Recording = Parameters<typeof touch.paint>[2]["record"];
export type Context = CanvasRenderingContext2D;
export type Material = Model["material"];
export type Draft = Pick<Model, "raw" | "marks" | "bare" | "quiet" | "dense" | "dark" | "counts" | "material" | "boundary" | "groundKey"> & {
  link?: { work: NonNullable<Parameters<typeof media.styleProfile>[0]> } | null;
  voice?: ArrayLike<number> | null;
  media?: Media | null;
  autoCaption?: boolean;
  explicitArtist?: boolean;
};

export interface PaintKit {
  ctx: Context;
  rand: Random;
  setRand: (next: Random) => void;
  edition: number;
  material: Material;
  paper: string;
  ink: string;
  accent: string;
  stone: string;
  dark: boolean;
  quiet: boolean;
  dense: boolean;
  marks: Mark[];
  counts: Model["counts"];
  palette: Record<string, string[]>;
  layer: (a: number, fn: () => void) => void;
  fill: (c: string, a?: number) => void;
  stroke: (c: string, w?: number, a?: number) => void;
  line: (x1: number, y1: number, x2: number, y2: number, c: string, w?: number, a?: number) => void;
  oval: (x: number, y: number, rx: number, ry: number, c: string, a?: number, angle?: number) => void;
  poly: (points: number[][], c: string, a?: number) => void;
  box: (x: number, y: number, w: number, h: number, c: string | CanvasGradient, a?: number) => void;
  inkLine: (x: number, y: number, X: number, Y: number, c: string, w?: number, a?: number, jitter?: number) => void;
  sweep: (x: number, y: number, rx: number, ry: number, c: string, alpha?: number, angle?: number, dry?: boolean) => void;
  pool: (x: number, y: number, rx: number, ry: number, c: string, a?: number, n?: number) => void;
  specks: (x: number, y: number, rx: number, ry: number, c: string, n?: number, a?: number) => void;
  flavour: (m: Mark, fallback: string) => string;
}

export const TAU = Math.PI * 2;
export const W = 1000;
export const H = 1080;

export const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(n, high));

export const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

export function hexRgb01(hex: string) {
  const c = rgb(hex);
  return [c[0] / 255, c[1] / 255, c[2] / 255];
}

export function seedOf(label: string) {
  let state = 382565;
  for (const ch of label) state = Math.imul(state ^ ch.codePointAt(0)!, 16777619);
  return state;
}

export function advance(state: number) {
  return (Math.imul(state, 1664525) + 1013904223) | 0;
}

export function stream(label: string): Random {
  let state = seedOf(label);
  return function rand(lo = 0, hi = 1) {
    state = advance(state);
    return lo + ((hi - lo) * (state >>> 0)) / 4294967296;
  };
}

// A multi-scale profile shared by the hill ridges and the edge of a brush.
export function contour(rand: Random, start: number, end: number, n: number, height: number, decay = 0.57) {
  const a = new Float32Array(n + 1);
  a[0] = start;
  a[n] = end;
  function split(i: number, j: number, h: number) {
    if (j - i < 2) return;
    const mid = (i + j) >> 1;
    a[mid] = (a[i] + a[j]) * 0.5 + rand(-h, h);
    split(i, mid, h * decay);
    split(mid, j, h * decay);
  }
  split(0, n, height);
  return a;
}

// Sparse pinholes, changes in pressure and a very small registration drift.
// Value noise is sampled on the paper, not on the current silhouette.
export function finish(ctx: Context, w: number, h: number, seed: string, paper: string, material: Material) {
  // Same sequence as stream(seed)(-1, 1), keeping the state in signed i32.
  let state = seedOf(seed);
  function noise() {
    state = advance(state);
    return -1 + (state >>> 0) / 2147483648;
  }
  const [bleed, pigment, skip, softness] = material?.flow ?? [0.62, 1, 0.5, 0.54];
  const [pitch, bias, relief, kind] = material?.support ?? [2.4, 0.6, 0, 0];
  const drying = material?.drying ?? 0.5;
  const seepage = material?.seepage ?? 0.5;
  const smudge = material?.smudge ?? 0.25;
  const roughness = material?.roughness ?? 0.55;
  const drift = 0.22 + bleed * 1.18 + seepage * 0.22,
    lateral = 0.25 + 0.14 * bias;
  const weave = kind === 2 || kind === 6 || kind === 7;
  const thread = weave ? Float32Array.from({ length: Math.max(w, h) }, (_, i) => Math.sin(i * 2.4)) : null;
  const image = ctx.getImageData(0, 0, w, h);
  const src = image.data, base = rgb(paper);
  // Compare whole RGBA pixels in host order. Skip pigment math only when
  // diffusion of this exact ground colour would leave every channel intact.
  const pixels = new Uint32Array(src.buffer, src.byteOffset, w * h);
  const ground = base.every((v) => v * 2 * lateral + v * 2 * (0.5 - lateral) === v)
    ? new Uint32Array(Uint8Array.of(...base, 255).buffer)[0] : -1;
  const scale = w / W;
  const fibreX = 1.85 + 0.55 * roughness, fibreY = 1.5 + 0.45 * roughness;
  // The four noise fields and grit are in [-1, 1]. Delay writing a row until
  // even the furthest displaced sample and its north neighbour can't read it.
  const rows = Math.min(h, 2 + Math.ceil((2.1 + fibreY + 0.74) * scale * drift));
  const stride = 4 * w, out = new Uint8ClampedArray(rows * stride);
  function flush(y: number) {
    const start = (y % rows) * stride;
    src.set(out.subarray(start, start + stride), y * stride);
  }
  function grain(cell: number) {
    const pitch = Math.max(2, Math.round(cell * scale)),
      cols = Math.ceil(w / pitch) + 1;
    const row = new Float32Array(w);
    const grid = new Float32Array(cols * (Math.ceil(h / pitch) + 1));
    for (let i = 0; i < grid.length; i++) grid[i] = noise();
    return function sample(y: number) {
      const i = Math.floor(y / pitch) * cols,
        fy = (y % pitch) / pitch;
      for (let a = i, x = 0; x < w; a++, x += pitch) {
        const l = grid[a] + fy * (grid[a + cols] - grid[a]);
        const r = grid[a + 1] + fy * (grid[a + cols + 1] - grid[a + 1]);
        const step = (r - l) / pitch,
          end = Math.min(w, x + pitch);
        for (let j = x; j < end; j++) row[j] = l + (j - x) * step;
      }
      return row;
    };
  }
  const stain = grain(83),
    wash = grain(22),
    salt = grain(5),
    fibre = grain(pitch);
  for (let y = 0; y < h; y++) {
    if (y >= rows) flush(y - rows);
    const a = stain(y),
      b = wash(y),
      c = salt(y),
      d = fibre(y);
    let tuft = 0;
    const marginY = (y / h - 0.5) ** 2;
    for (let x = 0, i = (y % rows) * stride; x < w; x++, i += 4) {
      const grit = noise(),
        fleck = noise();
      tuft = tuft * bias + grit * (1 - bias);
      const dx = (b[x] * 2.3 + c[x] * fibreX + fleck * 0.72) * scale;
      const dy = (a[x] * 2.1 + d[x] * fibreY + grit * 0.74) * scale;
      const sx = clamp(Math.round(x + dx * drift), 0, w - 1),
        sy = clamp(Math.round(y + dy * drift), 0, h - 1);
      const j = (sy * w + sx) * 4;
      const west = sx ? j - 4 : j,
        east = sx + 1 < w ? j + 4 : j;
      const north = sy ? j - 4 * w : j,
        south = sy + 1 < h ? j + 4 * w : j;
      let tooth = grit * (11 + 3.5 * roughness) + fleck * 4 + tuft * 6 + d[x] * 8 + c[x] * 5;
      if (thread) tooth += 3.6 * thread[x] * thread[y];
      else if (kind === 3) tooth = tooth * 0.32 + (x % 136 === 135 || y % 136 === 135 ? 7 : 0);
      else if (kind === 4 || kind === 8) tooth += 5.6 * Math.sin(y * 0.89 + b[x] * 1.1);
      else if (kind === 5 || kind === 9) tooth = tooth * 0.64 + 4.6 * b[x];
      out[i + 3] = src[y * stride + x * 4 + 3];
      if (pixels[j >>> 2] === ground && pixels[west >>> 2] === ground && pixels[east >>> 2] === ground &&
          pixels[north >>> 2] === ground && pixels[south >>> 2] === ground) {
        const shade = (a[x] * 4.6 + b[x] * 5 + tooth) * 0.46 * pigment;
        out[i] = base[0] + shade;
        out[i + 1] = base[1] + shade;
        out[i + 2] = base[2] + shade;
        continue;
      }
      const load =
        (Math.abs(src[j] - base[0]) + Math.abs(src[j + 1] - base[1]) + Math.abs(src[j + 2] - base[2])) /
        765;
      const lift = grit + d[x] * 0.47 + c[x] * 0.22 + b[x] * 0.14 + fleck * 0.23;
      const voids = clamp((lift - 1.68 + skip + 0.14 * roughness) * 1.42, 0, 0.9);
      const margin = Math.sqrt((x / w - 0.5) ** 2 + marginY);
      const diffuse =
        (bleed * (0.18 + 0.14 * seepage + 0.12 * d[x]) + smudge * 0.22 * Math.max(0, c[x] + 0.45)) *
          (1.12 - 0.28 * drying) +
        softness * margin * 0.36;
      const spread = clamp(diffuse, 0, 0.88);
      let slope = 0;
      if (relief)
        for (let k = 0; k < 3; k++)
          slope += src[west + k] + src[north + k] - src[east + k] - src[south + k];
      const charcoalDust = smudge * load * (grit * 5.2 + c[x] * 4.4);
      const shade =
        (a[x] * 4.6 + b[x] * 5 + tooth) * (0.46 + load) * pigment + slope * 0.12 * relief + charcoalDust;
      for (let k = 0; k < 3; k++) {
        const seep =
          (src[east + k] + src[west + k]) * lateral + (src[north + k] + src[south + k]) * (0.5 - lateral);
        const wet = src[j + k] + (seep - src[j + k]) * spread;
        out[i + k] = wet + (base[k] - wet) * voids + shade;
      }
    }
  }
  for (let y = h - rows; y < h; y++) flush(y);
  ctx.putImageData(image, 0, 0);
}
