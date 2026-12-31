import { clamp, hash01 } from "./physics.js"
import { sum } from "./media-analysis.js"
import type { RGB } from "./media-style.js"

export type Point = [number, number]

// Integer-seeded MT19937. The v4 sampler uses both 53-bit uniform floats and
// rejection-sampled getrandbits, so a shared stream and call order matter.
export class BrushRandom {
  private readonly state = new Uint32Array(624)
  private index = 624

  constructor(seed: number) {
    const s = this.state, key = [Math.abs(seed) >>> 0]
    if (Math.abs(seed) >= 2 ** 32) key.push(Math.floor(Math.abs(seed) / 2 ** 32))
    s[0] = 19650218
    for (let i = 1; i < 624; i++) s[i] = Math.imul(s[i - 1] ^ (s[i - 1] >>> 30), 1812433253) + i
    let i = 1
    for (let k = 0; k < 624; k++) {
      const j = k % key.length
      s[i] = (s[i] ^ Math.imul(s[i - 1] ^ (s[i - 1] >>> 30), 1664525)) + key[j] + j
      if (++i === 624) { s[0] = s[623]; i = 1 }
    }
    for (let k = 0; k < 623; k++) {
      s[i] = (s[i] ^ Math.imul(s[i - 1] ^ (s[i - 1] >>> 30), 1566083941)) - i
      if (++i === 624) { s[0] = s[623]; i = 1 }
    }
    s[0] = 0x80000000
  }

  private word() {
    const s = this.state
    if (this.index === 624) {
      for (let i = 0; i < 624; i++) {
        const v = (s[i] & 0x80000000) | (s[(i + 1) % 624] & 0x7fffffff)
        s[i] = s[(i + 397) % 624] ^ (v >>> 1) ^ ((v & 1) ? 0x9908b0df : 0)
      }
      this.index = 0
    }
    let y = s[this.index++]
    y ^= y >>> 11
    y ^= (y << 7) & 0x9d2c5680
    y ^= (y << 15) & 0xefc60000
    return (y ^ (y >>> 18)) >>> 0
  }

  uniform() {
    return ((this.word() >>> 5) * 67108864 + (this.word() >>> 6)) / 9007199254740992
  }

  below(n: number) {
    const shift = Math.clz32(n)
    let k: number
    do k = this.word() >>> shift
    while (k >= n)
    return k
  }

  shuffle<T>(values: T[]) {
    for (let i = values.length - 1; i > 0; i--) {
      const j = this.below(i + 1)
      ;[values[i], values[j]] = [values[j], values[i]]
    }
  }
}

// Bridson Poisson disk. A cell diagonal equals the minimum sample spacing.
export function poisson(width: number, height: number, radius: number, seed: number): Point[] {
  const r = Math.max(1.5, radius), cell = r / Math.sqrt(2)
  const cols = Math.ceil(width / cell), rows = Math.ceil(height / cell)
  const cells = new Int32Array(cols * rows).fill(-1), rng = new BrushRandom(seed)
  const points: Point[] = [[rng.uniform() * width, rng.uniform() * height]]
  const active = [0]
  cells[Math.floor(points[0][1] / cell) * cols + Math.floor(points[0][0] / cell)] = 0
  while (active.length) {
    const index = rng.below(active.length), [px, py] = points[active[index]]
    let found = false
    candidate: for (let attempt = 0; attempt < 30; attempt++) {
      const angle = rng.uniform() * (2 * Math.PI), distance = r * Math.sqrt(1 + 3 * rng.uniform())
      const x = px + Math.cos(angle) * distance, y = py + Math.sin(angle) * distance
      if (x < 0 || y < 0 || x >= width || y >= height) continue
      const u = Math.floor(x / cell), v = Math.floor(y / cell)
      for (let j = Math.max(0, v - 2); j <= Math.min(rows - 1, v + 2); j++) {
        for (let i = Math.max(0, u - 2); i <= Math.min(cols - 1, u + 2); i++) {
          const k = cells[j * cols + i]
          if (k >= 0 && (x - points[k][0]) ** 2 + (y - points[k][1]) ** 2 < r * r) continue candidate
        }
      }
      cells[v * cols + u] = points.length
      active.push(points.length)
      points.push([x, y])
      found = true
      break
    }
    if (!found) {
      active[index] = active[active.length - 1]
      active.pop()
    }
  }
  rng.shuffle(points)
  return points
}

function quadratic([a, b, c]: Point[], radius: number): Point[] {
  const chord = Math.hypot(c[0] - a[0], c[1] - a[1])
  const steps = Math.max(4, Math.trunc(chord / Math.max(0.85, radius * 0.55)))
  return Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps, u = 1 - t
    return [u * u * a[0] + 2 * u * t * b[0] + t * t * c[0], u * u * a[1] + 2 * u * t * b[1] + t * t * c[1]]
  })
}

type Brush = { dry?: number, seed?: number, multiply?: boolean, camber?: number }

// Only the generated background passes through this rasterizer. The original
// hand layer is attached verbatim in the SVG writer.
export class Sheet {
  readonly pixels: Uint8Array

  constructor(readonly width: number, readonly height: number, ground: RGB, readonly reserve?: Uint8Array) {
    this.pixels = new Uint8Array(width * height * 3)
    for (let i = 0; i < this.pixels.length; i += 3) this.pixels.set(ground, i)
  }

  private stamp(cx: number, cy: number, radius: number, color: RGB, opacity: number,
    dry: number, seed: number, multiply: boolean) {
    const r = Math.max(0.65, radius), bound = Math.trunc(r) + 1, invR2 = 1 / (r * r)
    const x0 = Math.max(0, Math.trunc(cx) - bound), x1 = Math.min(this.width, Math.trunc(cx) + bound + 1)
    const y0 = Math.max(0, Math.trunc(cy) - bound), y1 = Math.min(this.height, Math.trunc(cy) + bound + 1)
    const buf = this.pixels
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      if (this.reserve?.[y * this.width + x]) continue
      const d2 = ((x - cx) ** 2 + (y - cy) ** 2) * invR2
      if (d2 >= 1) continue
      const fall = (1 - d2) ** 0.78
      if (dry > 0 && hash01(x, y, seed) < dry * 0.36 * (1 - 0.45 * fall)) continue
      const alpha = Math.min(1, opacity * fall), offset = (y * this.width + x) * 3
      for (let c = 0; c < 3; c++) {
        const old = buf[offset + c], next = multiply ? Math.floor(old * color[c] / 255) : color[c]
        buf[offset + c] = old + (next - old) * alpha + 0.5
      }
    }
  }

  curve(points: Point[], radius: number, color: RGB, opacity: number,
    { dry = 0, seed = 1, multiply = false }: Brush = {}) {
    if (points.length < 2 || opacity <= 0) return
    if (points.length === 3) points = quadratic(points, radius)
    const lengths = points.slice(1).map(([x, y], i) => Math.hypot(x - points[i][0], y - points[i][1]))
    const total = sum(lengths)
    if (total < 0.25) return this.stamp(...points[0], radius, color, opacity, dry, seed, multiply)
    const n = Math.max(2, Math.trunc(total / Math.max(0.85, radius * 0.68)))
    const alpha = Math.min(0.88, opacity * (radius > 2.2 ? 0.48 : 0.64))
    let seg = 0, distance = 0
    for (let i = 0; i <= n; i++) {
      const u = i / n, target = u * total
      while (seg < lengths.length - 1 && distance + lengths[seg] < target) distance += lengths[seg++]
      const t = lengths[seg] < 1e-6 ? 0 : clamp((target - distance) / lengths[seg])
      const [x, y] = points[seg], [a, b] = points[seg + 1]
      const cone = Math.min(1, u * 4.5 + 0.28, (1 - u) * 4.5 + 0.22)
      this.stamp(x + (a - x) * t, y + (b - y) * t, Math.max(0.55, radius * cone), color,
        alpha * (0.55 + 0.45 * cone), dry, seed + i * 7, multiply)
    }
  }

  dab(x: number, y: number, rx: number, ry: number, angle: number, color: RGB, alpha: number, brush: Brush = {}) {
    const c = Math.cos(angle), s = Math.sin(angle), h = Math.max(0.8, rx)
    const bend = (hash01(Math.trunc(x * 3), Math.trunc(y * 3), (brush.seed ?? 1) + 13) - 0.5) * 2 * (brush.camber ?? 0.14) * h
    this.curve([[x - c * h, y - s * h], [x - s * bend, y + c * bend], [x + c * h, y + s * h]],
      Math.max(0.7, ry), color, alpha, brush)
  }

  segment(x: number, y: number, a: number, b: number, color: RGB, alpha: number, thickness = 1) {
    this.curve([[x, y], [(x + a) / 2, (y + b) / 2], [a, b]], Math.max(0.55, thickness * 0.55), color, alpha)
  }
}
