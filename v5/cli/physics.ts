/** Physical studies only. Never interpolate a captured hand trace. */
import { bristleBundle } from '../core/engine.js'
import { createHash } from 'node:crypto'
import { paths, type Preset } from './physics-data.js'
export { type Preset, MEDIUM_PRESETS } from './physics-data.js'

type Point = [number, number]
type Deposit = [number, number, number]
export function clamp(v: number, low = 0, high = 1) {
  return Math.min(high, Math.max(low, v))
}
export function seedFromId(id: string) {
  return createHash('sha256').update(id).digest().readUInt32BE(0) % 100000
}

// Integer pixel and channel ties go to the even neighbor. For decimal places,
// toFixed works on the original binary64 value. An exact halfway value is an
// odd multiple of 2^(-digits-1), since the denominator contains no factors of 5.
export function round(x: number, digits = 0): number {
  if (!digits) {
    const floor = Math.floor(x)
    return x - floor === 0.5 ? floor + (floor & 1) : Math.round(x)
  }
  const binary = x * 2 ** (digits + 1)
  if (Number.isSafeInteger(binary) && binary % 2 !== 0) return round(x * 10 ** digits) / 10 ** digits
  return Number(x.toFixed(digits))
}
function sum(values: number[]) {
  let total = 0,
    compensation = 0
  for (const x of values) {
    const next = total + x
    compensation += Math.abs(total) >= Math.abs(x) ? total - next + x : x - next + total
    total = next
  }
  return total + compensation
}
export function channels(hex: string) {
  if (!/^#?[0-9a-f]{6}$/i.test(hex)) throw Error('Use a six-digit RGB color')
  return Array.from(Buffer.from(hex.replace(/^#/, ''), 'hex'))
}
const hexColor = (v: number[]) => '#' + Buffer.from(v).toString('hex').toUpperCase()
export function srgbLinearMix(a: string, b: string, ratio = 0.5) {
  const v = channels(b),
    w = clamp(ratio)
  return hexColor(channels(a).map((x, i) => round(x * (1 - w) + v[i] * w)))
}
// Existing studies and exports keep their v4 reference bytes. The new spectral
// mixer is available from core/engine.js and the CLI's explicit --mix path.
export { legacyMix as kubelkaMunkMix } from '../core/engine.js'

export function hash01(x: number, y: number, seed: number) {
  let n = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041)) >>> 0
  n = Math.imul(n ^ (n >>> 13), 1274126177)
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295
}
function noise(x: number, y: number, seed: number) {
  const i = Math.floor(x),
    j = Math.floor(y),
    fx = x - i,
    fy = y - j
  const u = fx * fx * (3 - 2 * fx),
    v = fy * fy * (3 - 2 * fy)
  return (
    (hash01(i, j, seed) * (1 - u) + hash01(i + 1, j, seed) * u) * (1 - v) +
    (hash01(i, j + 1, seed) * (1 - u) + hash01(i + 1, j + 1, seed) * u) * v
  )
}
function grid(w: number, h: number, f: (x: number, y: number) => number) {
  return Array.from({ length: h }, (_, y) => Array.from({ length: w }, (_, x) => f(x, y)))
}
export function toothField(w: number, h: number, p: Preset, seed: number) {
  const scale = p.tooth_scale,
    a = p.fiber_anisotropy
  return grid(w, h, (x, y) => {
    const nx = x / Math.max(1, w / (6 * scale)),
      ny = y / Math.max(1, h / (6 * scale))
    const base =
      0.55 * noise(nx, ny, seed) +
      0.3 * noise(nx * 2.1, ny * 2.1, seed + 7) +
      0.15 * noise(nx * 4.3, ny * 4.3, seed + 19)
    switch (p.tooth_pattern) {
      case 'linen_weave':
      case 'silk_weave':
        return clamp(
          (1 - a) * base + a * (0.5 + 0.25 * Math.sin(x * 1.45 * scale) + 0.25 * Math.sin(y * 1.45 * scale)),
        )
      case 'laid_paper':
        return clamp((1 - 0.55 * a) * base + 0.55 * a * (0.5 + 0.5 * Math.sin(y * 1.85 * scale)))
      case 'mulberry_fiber':
      case 'woodgrain_kozo':
        return clamp((1 - 0.55 * a) * base + 0.55 * a * noise(nx * 0.45, ny * 3.1, seed + 31))
      default:
        return clamp(base)
    }
  })
}
export function capillary(p: Preset, n: number, steps: number, seed: number, deposits?: Deposit[]) {
  const tooth = toothField(n, n, p, seed),
    center = n / 2,
    radius = n * 0.18
  const fixed = grid(n, n, () => 0)
  let water = grid(n, n, (x, y) => {
    if (!deposits) return Math.max(0, 1 - (Math.hypot(x - center, y - center) / radius) ** 2)
    const dist = Math.min(...deposits.map(([a, b, r]) => ((x - a) ** 2 + (y - b) ** 2) / (r * r)))
    return clamp((1 - dist) * (1.2 + 0.7 * tooth[y][x]))
  })
  let initial = 0
  let wet = grid(n, n, (x, y) => {
    const v = water[y][x] * 0.9
    initial += v
    return v
  })
  const dry = p.drying_rate,
    seep = p.seepage_rate,
    gran = p.pigment_granulation
  const waterRate = 0.14 * p.capillary_bleed + 0.04 * seep + 0.02,
    inkRate = waterRate * (0.36 + 0.14 * seep)
  const evap = 0.018 + 0.055 * dry,
    wx = 1 + 0.45 * p.fiber_anisotropy,
    wy = 1 - 0.25 * p.fiber_anisotropy
  const lap = (a: number[][], x: number, y: number) =>
    wx * (a[y][x - 1] + a[y][x + 1] - 2 * a[y][x]) + wy * (a[y - 1][x] + a[y + 1][x] - 2 * a[y][x])
  // Update both fields from the same previous step. A wet rim fixes extra pigment.
  for (let t = 0; t < steps; t++) {
    const nextWater = water.map((r) => r.slice()),
      nextWet = wet.map((r) => r.slice())
    for (let y = 1; y < n - 1; y++)
      for (let x = 1; x < n - 1; x++) {
        const valley = 1 - tooth[y][x],
          perm = 0.48 + 0.22 * seep + (0.72 + 0.35 * seep) * valley
        const w = water[y][x],
          ink = wet[y][x]
        const nw = Math.max(0, w + waterRate * perm * lap(water, x, y) - evap * (0.35 + 0.65 * w))
        const np = nw > 0.01 ? Math.max(0, ink + inkRate * perm * lap(wet, x, y)) : ink
        const portion =
          nw <= 0.02
            ? 1
            : Math.min(
                0.88,
                0.06 +
                  0.22 * gran * valley +
                  (nw < 0.28 ? 0.15 * gran + 0.08 * dry : 0) +
                  0.05 * seep * valley,
              )
        const settled = np * portion
        fixed[y][x] += settled
        nextWater[y][x] = nw
        nextWet[y][x] = Math.max(0, np - settled)
      }
    water = nextWater
    wet = nextWet
  }
  let area = 0,
    mass = 0
  const inner: number[] = [],
    rim: number[] = []
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const value = (fixed[y][x] += wet[y][x])
      mass += value
      if (value > 0.02) area++
      const distance = Math.hypot(x - center, y - center)
      if (distance < radius * 0.6) inner.push(value)
      else if (distance >= radius * 0.85 && distance <= radius * 1.45) rim.push(value)
    }
  const avg = (a: number[]) => sum(a) / Math.max(1, a.length)
  return {
    pigment: fixed,
    stats: {
      grid_size: n,
      steps,
      drying_rate: round(dry, 3),
      seepage_rate: round(seep, 3),
      water_spread_ratio: round(area / Math.max(1, Math.PI * radius * radius), 3),
      edge_granulation_index: round(avg(rim) / Math.max(1e-5, avg(inner)), 3),
      mass_conservation_ratio: round(mass / Math.max(1e-5, initial), 3),
    },
  }
}

export function gesture(seed: number, pattern: string): Point[] {
  const knots = (paths[pattern] ?? paths.mulberry_fiber).map(
    ([x, y], i): Point => [x, y + 0.2 * (hash01(i, 3, seed) - 0.5)],
  )
  const padded = [knots[0], ...knots, knots[knots.length - 1]]
  const path: Point[] = []
  for (let i = 0; i < knots.length - 1; i++)
    for (let j = 0; j < 18; j++) {
      const t = j / 18
      function blend(axis: number) {
        const [a, b, c, d] = padded.slice(i, i + 4).map((row) => row[axis])
        return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * b - a - 3 * c + d)))
      }
      path.push([blend(0), blend(1)])
    }
  return [...path, knots[knots.length - 1]]
}
function resample(path: Point[], count: number) {
  const points: Point[] = [],
    lengths: number[] = []
  let length = 0
  for (const [x, y] of path) {
    const prev = points.at(-1)
    if (prev) {
      const d = Math.hypot(x - prev[0], y - prev[1])
      if (d < 1e-10) continue
      length += d
    }
    points.push([x, y])
    lengths.push(length)
  }
  if (points.length < 2 || !Number.isFinite(length)) throw Error('A stroke needs two distinct finite points')
  let j = 1
  const out = Array.from({ length: count }, (_, i): Point => {
    const s = (length * i) / (count - 1)
    while (j < points.length - 1 && lengths[j] < s) j++
    const t = (s - lengths[j - 1]) / (lengths[j] - lengths[j - 1])
    const interp = (axis: number) => (1 - t) * points[j - 1][axis] + t * points[j][axis]
    return [interp(0), interp(1)]
  })
  return { points: out, length }
}
export function kinematics(
  path: Point[],
  samples: number,
  seed: number,
  { pace = 1, tremor = 1, pause = 1, entry = 0.14, exit = 0.16, overshoot = 0.022 } = {},
) {
  if (
    !Number.isInteger(samples) ||
    samples < 3 ||
    samples > 4096 ||
    pace < 0.25 ||
    pace > 4 ||
    tremor < 0 ||
    tremor > 2 ||
    pause < 0 ||
    pause > 2 ||
    entry < 0 ||
    entry > 0.45 ||
    exit < 0 ||
    exit > 0.45 ||
    overshoot < 0 ||
    overshoot > 0.08
  )
    throw Error('Invalid brush controls')
  const { points, length } = resample(path, samples),
    ds = length / (samples - 1)
  let time = 0,
    pressure = 0.22,
    ox = 0,
    oy = 0,
    previous = 0.5
  return points.map(([x, y], i) => {
    const s = i / (samples - 1),
      [ax, ay] = points[Math.max(0, i - 1)],
      [bx, by] = points[Math.min(samples - 1, i + 1)]
    const chord = Math.hypot(bx - ax, by - ay),
      cross = (x - ax) * (by - y) - (y - ay) * (bx - x)
    const nx = chord > 1e-10 ? (ay - by) / chord : (ay - y) / ds,
      ny = chord > 1e-10 ? (bx - ax) / chord : (x - ax) / ds
    const endpoint = i === 0 || i === samples - 1
    const curvature = endpoint ? 0 : chord > 1e-10 ? (2 * Math.abs(cross)) / (ds * ds * chord) : 2 / ds
    const speed = pace * (curvature + 0.08) ** (-1 / 3),
      turn = curvature / (curvature + 4)
    const travel = i ? ds / speed : 0,
      dwell = pause * travel * turn ** 2
    time += travel + dwell
    const norm = speed ** 2 / (1 + speed ** 2)
    pressure += -Math.expm1(-(travel + dwell) / 0.044) * (0.16 + 0.84 * (1 - norm) - pressure)
    const u = entry ? clamp(s / entry) : 1
    const taper =
      (0.18 + 0.82 * (u * u * (3 - 2 * u))) *
      (i === samples - 1 ? 0 : (exit ? clamp((1 - s) / exit) : 1) ** 1.35)
    const drift = 0.0135 * (noise(3.5 * s, 1, seed + 12) - 0.5)
    const flutter =
      (0.0042 * (noise(15 * s, 3, seed + 37) - 0.5) + 0.0032 * (noise(29 * s, 7, seed + 61) - 0.5)) *
      (0.42 + 0.95 * (1 - norm) + 0.72 * turn)
    const offset = tremor * length * (drift + flutter) * clamp(12 * Math.min(s, 1 - s))
    let tx = 0,
      ty = 0
    if (!endpoint && overshoot) {
      const incoming = Math.hypot(x - ax, y - ay),
        outgoing = Math.hypot(bx - x, by - y)
      if (incoming > 1e-10 && outgoing > 1e-10) {
        const dx = (x - ax) / incoming - (bx - x) / outgoing,
          dy = (y - ay) / incoming - (by - y) / outgoing
        const magnitude = Math.hypot(dx, dy)
        if (magnitude > 1e-6) {
          const amount =
            overshoot * length * turn ** 1.35 * (0.45 + 0.55 * previous) * clamp(10 * Math.min(s, 1 - s))
          tx = (dx / magnitude) * amount
          ty = (dy / magnitude) * amount
        }
      }
    }
    if (endpoint) {
      ox = oy = 0
    } else {
      ox += 0.48 * (tx - ox)
      oy += 0.48 * (ty - oy)
    }
    previous = norm
    return {
      s,
      x: x + offset * nx + ox,
      y: y + offset * ny + oy,
      nx,
      ny,
      curvature,
      speed,
      pressure: clamp(pressure * taper),
      taper,
      overshoot: Math.hypot(ox, oy),
      dwell,
      time,
      turn,
      offset,
    }
  })
}
export function bristles(
  p: Preset,
  count: number,
  samples: number,
  seed: number,
  { path = gesture(seed, p.tooth_pattern), pace = 1, tremor = 1, pause = 1, charge = 1 } = {},
) {
  if (!Number.isInteger(count) || count < 1 || count > 64 || charge <= 0 || charge > 3)
    throw Error('Invalid bristle count or charge')
  const motion = kinematics(path, samples, seed, {
    pace,
    tremor,
    pause,
    entry: p.entry_taper,
    exit: p.exit_taper,
    overshoot: p.corner_overshoot,
  })
  const tooth = toothField(samples, count, p, seed + 5)
  const {strands, skipped} = bristleBundle(
    motion, tooth, seed, p.drying_rate, p.seepage_rate, p.feibai_threshold, pause, charge,
  )
  const polylines = strands.map(strand =>
    strand.map(([x, y, a]): Deposit => [round(x, 6), round(y, 6), round(a, 6)]),
  )
  return {
    polylines,
    motion,
    stats: {
      bristle_count: count,
      samples,
      feibai_skip_ratio: round(skipped / (count * samples), 3),
      max_overshoot: round(Math.max(...motion.map((m) => m.overshoot)), 5),
    },
  }
}

// Matte Oren–Nayar shading on a height field with a one-sided knife cut.
export function relief(p: Preset, n: number, seed: number, motion: ReturnType<typeof kinematics>) {
  if (n < 3 || n > 512) throw Error('Use a 3..512 relief grid')
  const [az, el] = p.raking_light_deg.map((v) => v * (Math.PI / 180))
  const lx = Math.cos(el) * Math.cos(az),
    ly = Math.cos(el) * Math.sin(az),
    lz = Math.sin(el)
  const rough = (0.35 + 0.45 * p.pigment_granulation) ** 2
  const a = 1 - (0.5 * rough) / (rough + 0.33),
    b = (0.45 * rough) / (rough + 0.09)
  const ridges = Array.from({ length: 8 }, (_, i) => [
    i / 4.5 - 0.83 + 0.12 * hash01(i, 1, seed),
    0.04 + 0.07 * hash01(i, 2, seed),
  ])
  const cut = 0.3 + 0.28 * hash01(0, 3, seed)
  const height = grid(n, n, (x, y) => {
    const v = (2 * y) / (n - 1) - 1,
      s = x / (n - 1),
      m = motion[round(s * (motion.length - 1))]
    const u = v - 0.17 * m.turn - 0.12 * (noise(3 * s, 1, seed) - 0.5)
    const section = Math.max(0, 1 - u * u) * clamp(6 * Math.min(s, 1 - s))
    const finger = p.tooth_pattern === 'plaster_relief' ? (s - 0.46) ** 2 * 1.7 : 0
    const channels = sum(
      ridges.map(([c, width], i) =>
        Math.exp(-(((u - c - finger - 0.06 * Math.sin(6 * s + i)) / width) ** 2)),
      ),
    )
    const knife = Math.abs(v - (cut + 0.23 * s - 0.14 * noise(7 * s, 4, seed))) < 0.083
    const scrape = knife && s > 0.24 && s < 0.82 ? 0.31 : 1
    const mound = 0.25 + 0.65 * m.pressure + m.turn * (0.24 + 0.14 * v)
    return p.impasto_height * section * mound * (0.74 + 0.24 * channels) * scrape
  })
  const slopes: number[] = []
  const shade = grid(n, n, (x, y) => {
    const gx = ((height[y][Math.min(n - 1, x + 1)] - height[y][Math.max(0, x - 1)]) * n) / 8
    const gy = ((height[Math.min(n - 1, y + 1)][x] - height[Math.max(0, y - 1)][x]) * n) / 8
    slopes.push(Math.hypot(gx, gy))
    const scale = 1 / Math.sqrt(gx * gx + gy * gy + 1)
    const nl = clamp(-gx * scale * lx - gy * scale * ly + scale * lz)
    return 0.42 + 0.58 * clamp(nl * (a + (b * Math.max(0, lz - nl * scale)) / Math.max(1e-9, nl, scale)))
  })
  const contrast =
    Math.max(...shade.map((row) => Math.max(...row))) - Math.min(...shade.map((row) => Math.min(...row)))
  return {
    height,
    shade,
    stats: {
      impasto_height: p.impasto_height,
      raking_light_deg: p.raking_light_deg,
      mean_slope: round(sum(slopes) / slopes.length, 4),
      raking_contrast: round(contrast, 4),
      binder_specular: p.binder_specular,
    },
  }
}

// Eight tensor-aligned sectors on the simulated wash. Equal variances are
// resolved by the smaller mean, preserving the historical tuple ordering.
export function kuwahara(input: number[][], radius = 2, focus?: Point, softness = 0.8) {
  const h = input.length,
    w = input[0]?.length ?? 0
  if (
    input.some((row) => row.length !== w) ||
    !Number.isInteger(radius) ||
    radius < 0 ||
    radius > 32 ||
    softness < 0 ||
    softness > 1 ||
    focus?.some((v) => v < 0 || v > 1)
  )
    throw Error('Invalid tensor filter parameters')
  if (!w || !radius) return input.map((row) => row.slice())
  const at = (x: number, y: number) => input[clamp(y, 0, h - 1)][clamp(x, 0, w - 1)]
  const gx = grid(w, h, (x, y) => at(x + 1, y) - at(x - 1, y))
  const gy = grid(w, h, (x, y) => at(x, y + 1) - at(x, y - 1))
  return grid(w, h, (x, y) => {
    const far = focus
      ? clamp(Math.hypot(x / Math.max(1, w - 1) - focus[0], y / Math.max(1, h - 1) - focus[1]))
      : 0
    const falloff = far * far * softness,
      r = focus ? 1 + round((radius - 1) * far) : radius
    let xx = 0,
      yy = 0,
      xy = 0
    for (let j = Math.max(0, y - 1); j < Math.min(h, y + 2); j++)
      for (let i = Math.max(0, x - 1); i < Math.min(w, x + 2); i++) {
        xx += gx[j][i] * gx[j][i]
        yy += gy[j][i] * gy[j][i]
        xy += gx[j][i] * gy[j][i]
      }
    const theta = 0.5 * Math.atan2(2 * xy, xx - yy),
      c = Math.cos(theta),
      sn = Math.sin(theta)
    const coherence = Math.hypot(xx - yy, 2 * xy) / (xx + yy + 1e-12)
    const sectors = Array.from({ length: 8 }, () => [input[y][x]])
    const window: number[] = []
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) {
        const val = at(x + dx, y + dy)
        window.push(val)
        if (!dx && !dy) continue
        const cross = (dx * c + dy * sn) * (1 + 0.8 * coherence),
          along = dy * c - dx * sn
        if (cross * cross + along * along > (r + 0.55) ** 2) continue
        sectors[round((4 * Math.atan2(cross, along)) / Math.PI) & 7].push(val)
      }
    let best = input[y][x],
      variance = Infinity
    for (const sector of sectors) {
      if (sector.length < 2) continue
      const avg = sum(sector) / sector.length
      const v = sum(sector.map((q) => (q - avg) ** 2)) / sector.length
      if (v < variance || (v === variance && avg < best)) {
        variance = v
        best = avg
      }
    }
    return falloff ? best + falloff * (sum(window) / window.length - best) : best
  })
}
