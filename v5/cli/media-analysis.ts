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
  spectral_flatness: number, onset_rate: number,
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

function spectrum(samples: ArrayLike<number>, start: number, length: number, size: number) {
  const real = new Float64Array(size), imag = new Float64Array(size)
  const count = Math.min(size, length)
  for (let i = 0; i < count; i++) {
    const hann = count < 2 ? 1 : 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (count - 1))
    real[i] = samples[start + i] * hann
  }
  // In-place radix-2 Cooley–Tukey FFT. All input is local PCM; no model or
  // native package is loaded by the core CLI.
  for (let i = 1, j = 0; i < size; i++) {
    let bit = size >> 1
    for (; (j & bit) !== 0; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) {
      ;[real[i], real[j]] = [real[j], real[i]]
      ;[imag[i], imag[j]] = [imag[j], imag[i]]
    }
  }
  for (let span = 2; span <= size; span <<= 1) {
    const angle = -2 * Math.PI / span, wr = Math.cos(angle), wi = Math.sin(angle)
    for (let base = 0; base < size; base += span) {
      let ur = 1, ui = 0
      for (let j = 0; j < span / 2; j++) {
        const even = base + j, odd = even + span / 2
        const tr = ur * real[odd] - ui * imag[odd], ti = ur * imag[odd] + ui * real[odd]
        real[odd] = real[even] - tr; imag[odd] = imag[even] - ti
        real[even] += tr; imag[even] += ti
        const next = ur * wr - ui * wi; ui = ur * wi + ui * wr; ur = next
      }
    }
  }
  return Float64Array.from({ length: size / 2 }, (_, i) => Math.hypot(real[i + 1], imag[i + 1]))
}

export function analyzeAudio(samples: ArrayLike<number>, rate: number): Audio {
  if (samples.length < 32 || !Number.isFinite(rate) || rate <= 0) throw Error("Invalid PCM audio samples")
  const windows = 32, size = Math.floor(samples.length / windows)
  const fftSize = size >= 512 ? 512 : 256
  const low = grid(windows), mid = grid(windows), high = grid(windows), rms = grid(windows), onset = grid(windows)
  const spectra: Float64Array[] = [], flatness: number[] = [], totals: number[] = []
  let silent = 0, numerator = 0, denominator = 0, flatnessTotal = 0, onsets = 0
  for (let i = 0; i < windows; i++) {
    const start = i * size, length = i === windows - 1 ? samples.length - start : size
    let squares = 0
    for (let j = 0; j < length; j++) squares += samples[start + j] ** 2
    rms[i] = Math.sqrt(squares / Math.max(1, length))
    if (rms[i] < 0.015) silent++
    const bins = spectrum(samples, start, length, fftSize)
    spectra.push(bins)
    let lo = 0, mi = 0, hi = 0, weighted = 0, magnitude = 0, logSum = 0
    for (let k = 0; k < bins.length; k++) {
      const hz = (k + 1) * rate / fftSize, v = bins[k]
      if (hz < 250) lo += v
      else if (hz < 2000) mi += v
      else hi += v
      weighted += hz * v; magnitude += v
      logSum += Math.log(Math.max(v, 1e-12))
    }
    low[i] = lo; mid[i] = mi; high[i] = hi
    const arithmetic = magnitude / bins.length
    flatness[i] = arithmetic > 1e-12
      ? Math.exp(logSum / bins.length) / arithmetic
      : 0
    flatnessTotal += flatness[i]
    numerator += weighted
    denominator += magnitude
    totals[i] = magnitude
    if (i) {
      let flux = 0
      const prev = spectra[i - 1]
      for (let k = 0; k < bins.length; k++) flux += Math.max(0, bins[k] - prev[k])
      onset[i] = flux / Math.max(totals[i - 1], 1e-9)
    }
  }
  const peak = Math.max(...low, ...mid, ...high, 1e-6), loudest = Math.max(...rms, 1e-6)
  for (let i = 0; i < windows; i++) {
    for (const band of [low, mid, high]) band[i] = clamp(band[i] / peak)
    rms[i] = clamp(rms[i] / loudest)
  }
  const attack = Math.max(...onset, 1e-6)
  for (let i = 0; i < windows; i++) {
    if (onset[i] > Math.max(0.12, attack * 0.22)) onsets++
    onset[i] = clamp(onset[i] / attack)
  }
  const ma = four(silent / windows), centroid = clamp((numerator / Math.max(denominator, 1e-9) - 140) / 2860)
  const spectralFlatness = four(flatnessTotal / windows)
  const onsetRate = four(onsets * rate / Math.max(1, samples.length / windows))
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
  const edges = tensor(data.luma, cols, rows), energy = sum(rms) / windows, duration = four(samples.length / rate)
  return {
    kind: "audio", duration, windows, bands: { low, mid, high, rms, onset }, ma_ratio: ma,
    centroid: four(centroid), spectral_flatness: spectralFlatness, onset_rate: onsetRate,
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
