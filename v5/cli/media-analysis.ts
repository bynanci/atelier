import { analyzePCM, AUDIO_WINDOWS } from "../core/audio.js"
import { blurTensor as blur } from "../core/engine.js"
import type { Frame } from "./media-codecs.js"
import { clamp, round } from "./physics.js"

type Trail = { x: number, y: number, dx: number, dy: number, energy: number }
type Channels = { r: Float64Array, g: Float64Array, b: Float64Array, luma: Float64Array }
type Stats = {
  mean_luma: number, dark_ratio: number, warmth: number, saturation: number,
  edge_density: number, verticality: number, motion_energy: number, ma_ratio: number
}
type Fields = Channels & {
  cols: number, rows: number, mag: Float64Array, aniso: Float64Array, theta: Float64Array,
  stats: Stats, focus: number[], motion_trails: Trail[], motion: Float64Array | null,
  meta: Record<string, number>
}
type Image = Fields & { kind: "image" }
type Video = Fields & { kind: "video", frame_count: number }
type Audio = Fields & {
  kind: "audio", windows: number, ma_ratio: number, duration: number, centroid: number,
  bands: Record<"low" | "mid" | "high" | "rms" | "onset", Float64Array>
}
export type Media = Image | Video | Audio

// Match the compensated floating-point accumulation used for sum() by
// Python 3.12, the reference release interpreter.
export function sum(values: ArrayLike<number>) {
  let total = 0, error = 0
  for (let i = 0; i < values.length; i++) {
    const v = values[i], t = total + v
    error += Math.abs(total) >= Math.abs(v) ? (total - t) + v : (v - t) + total
    total = t
  }
  return total + error
}

const four = (v: number) => round(v, 4)
const grid = (length: number) => new Float64Array(length)
const channels = (n: number): Channels => ({ r: grid(n), g: grid(n), b: grid(n), luma: grid(n) })

function gridSize(w: number, h: number, max = 96): [number, number] {
  const cap = clamp(Math.trunc(max), 24, 128)
  return w >= h ? [cap, clamp(round(cap * h / w), 16, cap)] : [clamp(round(cap * w / h), 16, cap), cap]
}

// Sobel gradients give edge strength. The smoothed structure tensor gives
// brush direction and its confidence even in the vicinity of flat paper.
function tensor(l: Float64Array, cols: number, rows: number) {
  const n = l.length, mag = grid(n), e = grid(n), f = grid(n), g = grid(n)
  let edges = 0, vert = 0, horiz = 0, fx = 0, fy = 0, fw = 0
  for (let y = 0; y < rows; y++) {
    const ym = Math.max(0, y - 1) * cols, yp = Math.min(rows - 1, y + 1) * cols, row = y * cols
    for (let x = 0; x < cols; x++) {
      const xm = Math.max(0, x - 1), xp = Math.min(cols - 1, x + 1), i = row + x
      const gx = (-l[ym + xm] + l[ym + xp] - 2 * l[row + xm] + 2 * l[row + xp] - l[yp + xm] + l[yp + xp]) * 0.25
      const gy = (-l[ym + xm] - 2 * l[ym + x] - l[ym + xp] + l[yp + xm] + 2 * l[yp + x] + l[yp + xp]) * 0.25
      e[i] = gx * gx
      f[i] = gx * gy
      g[i] = gy * gy
      mag[i] = Math.min(1, Math.hypot(gx, gy) * 2)
      edges += mag[i]
      vert += Math.abs(gx)
      horiz += Math.abs(gy)
      const weight = mag[i] + 0.08 * (1 - l[i])
      fx += x / (cols - 1) * weight
      fy += y / (rows - 1) * weight
      fw += weight
    }
  }
  const E = blur(e, cols, rows), F = blur(f, cols, rows), G = blur(g, cols, rows)
  const theta = grid(n), aniso = grid(n)
  for (let i = 0; i < n; i++) {
    const trace = E[i] + G[i], disc = Math.hypot(E[i] - G[i], 2 * F[i])
    const a = 0.5 * (trace + disc), b = 0.5 * Math.max(0, trace - disc)
    aniso[i] = clamp((a - b) / (a + b + 1e-6))
    theta[i] = 0.5 * Math.atan2(2 * F[i], E[i] - G[i]) + Math.PI * 0.5
  }
  return {
    mag, theta, aniso, focus: fw > 1e-6 ? [fx / fw, fy / fw] : [0.5, 0.5],
    stats: { edge_density: four(edges / n), verticality: four(vert / Math.max(1e-6, vert + horiz)) },
  }
}

export function analyzeImage(rgb: Uint8Array, width: number, height: number,
  [cols, rows] = gridSize(width, height)): Image {
  if (width < 1 || height < 1 || rgb.length !== width * height * 3) throw Error("Invalid RGB raster dimensions")
  const n = cols * rows, data = channels(n)
  let mean = 0, dark = 0, warm = 0, sat = 0
  for (let y = 0; y < rows; y++) {
    const sy = clamp((y + 0.5) * height / rows - 0.5, 0, height - 1)
    const y0 = Math.trunc(sy), y1 = Math.min(height - 1, y0 + 1), fy = sy - y0
    for (let x = 0; x < cols; x++) {
      const sx = clamp((x + 0.5) * width / cols - 0.5, 0, width - 1)
      const x0 = Math.trunc(sx), x1 = Math.min(width - 1, x0 + 1), fx = sx - x0
      const w00 = (1 - fx) * (1 - fy), w10 = fx * (1 - fy), w01 = (1 - fx) * fy, w11 = fx * fy
      const at = (c: number) => (rgb[(y0 * width + x0) * 3 + c] * w00 + rgb[(y0 * width + x1) * 3 + c] * w10
        + rgb[(y1 * width + x0) * 3 + c] * w01 + rgb[(y1 * width + x1) * 3 + c] * w11) * (1 / 255)
      const i = y * cols + x, r = at(0), g = at(1), b = at(2)
      data.r[i] = r
      data.g[i] = g
      data.b[i] = b
      data.luma[i] = 0.299 * r + 0.587 * g + 0.114 * b
      mean += data.luma[i]
      if (data.luma[i] < 0.34) dark++
      warm += r - b
      sat += Math.max(r, g, b) - Math.min(r, g, b)
    }
  }
  const edges = tensor(data.luma, cols, rows)
  return {
    kind: "image", cols, rows, ...data, ...edges, motion: null, motion_trails: [],
    stats: { mean_luma: four(mean / n), dark_ratio: four(dark / n), warmth: four(warm / n),
      saturation: four(sat / n), ...edges.stats, motion_energy: 0, ma_ratio: 0 },
    meta: { width, height, aspect_ratio: four(width / height) },
  }
}

export function analyzeVideo(frames: Frame[]): Video {
  const count = frames.length
  if (count < 2) throw Error("Video sequence requires at least 2 frames")
  const [, width, height] = frames[0], [cols, rows] = gridSize(width, height), n = cols * rows
  const data = channels(n), { luma, r, g, b } = data, motion = grid(n), vx = grid(n), vy = grid(n)
  let prev: Float64Array | undefined
  for (const frame of frames) {
    const current = analyzeImage(...frame, [cols, rows])
    for (let k = 0; k < n; k++) {
      for (const c of ["luma", "r", "g", "b"] as const) data[c][k] += current[c][k] / count
      if (!prev) continue
      const dt = current.luma[k] - prev[k]
      motion[k] += Math.abs(dt) / (count - 1)
      if (k % cols && k % cols < cols - 1 && k >= cols && k < n - cols) {
        const dx = (prev[k + 1] - prev[k - 1]) * 0.5, dy = (prev[k + cols] - prev[k - cols]) * 0.5
        const den = dx * dx + dy * dy + 0.015
        vx[k] += clamp(-dt * dx / den, -1, 1) / (count - 1)
        vy[k] += clamp(-dt * dy / den, -1, 1) / (count - 1)
      }
    }
    prev = current.luma
  }
  const edges = tensor(luma, cols, rows)
  const max = Math.max(...motion) || 1, norm = motion.map(m => clamp(m / max))
  const trails: Trail[] = [], step = Math.max(2, Math.floor(Math.min(cols, rows) / 24))
  for (let y = 1; y < rows - 1; y += step) for (let x = 1; x < cols - 1; x += step) {
    const k = y * cols + x, energy = norm[k]
    if (energy < 0.16) continue
    const angle = Math.hypot(vx[k], vy[k]) > 0.03 ? Math.atan2(vy[k], vx[k]) : edges.theta[k]
    const scale = 0.04 + 0.11 * energy
    trails.push({ x: x / (cols - 1), y: y / (rows - 1), dx: Math.cos(angle) * scale, dy: Math.sin(angle) * scale, energy })
  }
  trails.sort((a, b) => b.energy - a.energy)
  return {
    kind: "video", cols, rows, ...data, ...edges, motion: norm, motion_trails: trails.slice(0, 24), frame_count: count,
    stats: {
      mean_luma: four(sum(luma) / n), dark_ratio: four(luma.filter(v => v < 0.34).length / n),
      warmth: four(sum(r.map((v, i) => v - b[i])) / n),
      saturation: four(sum(r.map((v, i) => Math.max(v, g[i], b[i]) - Math.min(v, g[i], b[i]))) / n),
      ...edges.stats, motion_energy: four(clamp(sum(motion) / n * 5)), ma_ratio: 0,
    },
    meta: { frame_count: count, width, height },
  }
}

// Opt-in replay of the v5.0.1 WAV renderer for existing byte comparisons.
function band(samples: ArrayLike<number>, start: number, length: number, rate: number, frequencies: number[]) {
  // Only decimate a long window when all requested bins stay below Nyquist.
  const step = length > 512 && Math.max(...frequencies) < rate * 0.5 * 0.48 ? 2 : 1
  const effective = rate / step
  let total = 0, valid = 0
  for (const f of frequencies) {
    if (f >= effective * 0.48) continue
    const coeff = 2 * Math.cos(2 * Math.PI * f / effective)
    let s1 = 0, s2 = 0, count = 0
    for (let i = 0; i < length; i += step) {
      const s0 = samples[start + i] + coeff * s1 - s2
      s2 = s1
      s1 = s0
      count++
    }
    total += Math.sqrt(Math.max(0, s1 * s1 + s2 * s2 - coeff * s1 * s2) / (count * count))
    valid++
  }
  return total / Math.max(1, valid)
}

export function analyzeLegacyAudio(samples: ArrayLike<number>, rate: number): Audio {
  if (samples.length < 32 || rate <= 0) throw Error("Invalid PCM audio samples")
  const windows = 32, size = Math.floor(samples.length / windows)
  const low = grid(windows), mid = grid(windows), high = grid(windows), rms = grid(windows), onset = grid(windows)
  let silent = 0, numerator = 0, denominator = 0
  for (let i = 0; i < windows; i++) {
    const start = i * size, length = i === windows - 1 ? samples.length - start : size
    const power = grid(length)
    for (let j = 0; j < length; j++) power[j] = samples[start + j] ** 2
    rms[i] = Math.sqrt(sum(power) / length)
    if (rms[i] < 0.015) silent++
    low[i] = band(samples, start, length, rate, [80, 130, 200])
    mid[i] = band(samples, start, length, rate, [360, 620, 1050])
    high[i] = band(samples, start, length, rate, [1900, 2900, 4200])
    numerator += low[i] * 140 + mid[i] * 680 + high[i] * 3000
    denominator += low[i] + mid[i] + high[i] + 1e-9
  }
  const peak = Math.max(...low, ...mid, ...high, 1e-6), loudest = Math.max(...rms, 1e-6)
  for (let i = 0; i < windows; i++) {
    for (const band of [low, mid, high]) band[i] = clamp(band[i] / peak)
    rms[i] = clamp(rms[i] / loudest)
    onset[i] = i ? Math.max(0, rms[i] - rms[i - 1]) : rms[i] * 0.5
  }
  const attack = Math.max(...onset, 1e-6)
  for (let i = 0; i < windows; i++) onset[i] = clamp(onset[i] / attack)
  const ma = four(silent / windows), centroid = clamp((numerator / denominator - 140) / 2860)
  return audioGrid(samples.length, rate, {low,mid,high,rms,onset}, ma, centroid)
}

export function analyzeAudio(samples: ArrayLike<number>, rate: number) {
  const info = analyzePCM(samples, rate)
  const result = audioGrid(samples.length, rate, info.bands, four(info.ma_ratio), info.centroid)
  const spectral = {
    spectral_centroid: four(info.spectral_centroid), // Hz, independent of the legacy 0–1 mapping
    spectral_flatness: four(info.spectral_flatness), onset_rate: four(info.onset_rate),
  }
  return { ...result, ...spectral, stats: { ...result.stats, ...spectral } }
}

function audioGrid(length: number, rate: number, bands: Audio["bands"], ma: number, centroid: number): Audio {
  const { low, mid, high, rms, onset } = bands, windows = AUDIO_WINDOWS
  const cols = 64, rows = 68, data = channels(cols * rows)
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    const v = y / (rows - 1), k = y * cols + x
    const i = Math.min(windows - 1, Math.trunc(x / (cols - 1) * windows))
    const lo = low[i] * Math.exp(-(((v - 0.78) / 0.24) ** 2))
    const mi = mid[i] * Math.exp(-(((v - 0.48) / 0.26) ** 2))
    const hi = high[i] * Math.exp(-(((v - 0.2) / 0.2) ** 2))
    const load = clamp(lo * 0.95 + mi * 0.85 + hi * 0.72 + onset[i] * 0.25)
    data.luma[k] = clamp(0.95 - load * 0.85)
    data.r[k] = clamp(0.88 - lo * 0.65 - mi * 0.35 + hi * 0.08)
    data.g[k] = clamp(0.85 - lo * 0.58 - hi * 0.22)
    data.b[k] = clamp(0.8 - mi * 0.42 + lo * 0.08 - hi * 0.55)
  }
  const edges = tensor(data.luma, cols, rows), energy = sum(rms) / windows, duration = four(length / rate)
  return {
    kind: "audio", duration, windows, bands: { low, mid, high, rms, onset }, ma_ratio: ma,
    centroid: four(centroid),
    cols, rows, ...data, ...edges, motion: null, motion_trails: [],
    stats: {
      mean_luma: four(clamp(1 - energy * 0.55)), dark_ratio: four(clamp(energy * 0.65)),
      warmth: four(clamp(0.3 - centroid * 0.6, -1, 1)), saturation: four(clamp(0.25 + centroid * 0.5)),
      ...edges.stats, motion_energy: four(energy), ma_ratio: ma,
    },
    meta: { duration, sample_rate: rate },
  }
}

export function matchMaster(media: Media): string {
  const s = media.stats
  if (media.kind === "audio") {
    if (s.ma_ratio > 0.35) return "ma-yuan-angler-1195"
    if (media.centroid > 0.58) return "monet-water-lilies-1906"
    if (media.centroid < 0.28) return "kathe-kollwitz-self-portrait-1915"
    return "van-gogh-almond-blossom-1890"
  }
  if (media.kind === "video") {
    if (s.motion_energy > 0.48) return "turner-rain-steam-speed-1844"
    if (s.dark_ratio > 0.45) return "rembrandt-jewish-bride-1667"
    return "hokusai-great-wave-1831"
  }
  if (s.dark_ratio > 0.55) return "rembrandt-jewish-bride-1667"
  if (s.saturation > 0.36 && s.warmth < 0.05) return "hokusai-great-wave-1831"
  if (s.saturation > 0.32 && s.warmth >= 0.05) return "van-gogh-almond-blossom-1890"
  if (s.verticality > 0.62 && s.mean_luma < 0.58) return "fan-kuan-travelers-1000"
  if (s.edge_density > 0.32 && s.saturation < 0.14) return "kathe-kollwitz-self-portrait-1915"
  if (s.mean_luma > 0.72) return "ni-zan-rongxi-studio-1372"
  return "vermeer-milkmaid-1658"
}
