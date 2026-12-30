/** Lossless export from validated Chronicle data only. Never ingest a bitmap here. */
import { createHash } from 'node:crypto'
import {
  lstatSync,
  mkdtempSync,
  renameSync,
  rmSync,
  writeFileSync,
  openSync,
  readSync,
  closeSync,
} from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import chronicle from '../core/chronicle.js'
import { texture } from '../core/engine.js'
import { channels, clamp, hash01, kubelkaMunkMix, round } from './physics.js'
import { encodePng } from './media-codecs.js'
import { studyPacket, type Work, type StudyPacket } from './study.js'

interface Recipe {
  a: string
  b: string
  ratio: number
}
interface Surface {
  seed: number
  dry: number
  smudge: number
  rough: number
  glaze: number
  grain_milli: number
  wash: string
  wash_box: number[]
}
interface Header {
  width: number
  height: number
  track: string
  paper: string
  surface: Surface | null
  schema: string
  work: string | null
  edition: number
}
interface Stroke {
  origin: string
  t_ms: number
  radius_100: number
  samples: number[][]
  pigment: Recipe
}
export interface Log {
  header: Header
  strokes: Stroke[]
  root: string
}
const W = 640,
  H = 288,
  RESERVE = 576,
  STUDY = 19
export function studyLog(item: Work, edition = 0): Promise<string> {
  return chronicle.serialize(chronicle.study(item, studyPacket(item, edition), edition))
}
export async function readLog(file: string, expectedRoot?: string): Promise<Log> {
  const fd = openSync(file, 'r')
  const data = Buffer.allocUnsafe(chronicle.MAX_BYTES + 1)
  let used = 0
  try {
    while (used < data.length) {
      const n = readSync(fd, data, used, data.length - used, null)
      if (!n) break
      used += n
    }
  } finally {
    closeSync(fd)
  }
  if (used > chronicle.MAX_BYTES) throw Error('Chronicle byte budget exceeded')
  const log = await chronicle.deserialize(data.toString('latin1', 0, used))
  if (expectedRoot !== undefined && expectedRoot !== log.root) throw Error('Chronicle root mismatch')
  return log
}

// Max is associative only on raw bristle coverage, before dust or tooth.
export function maxInkMask(
  lines: number[][],
  w: number,
  h: number,
  radius: number,
  raw: Uint8Array = new Uint8Array(w * h),
): Uint8Array {
  if (
    !(
      Number.isInteger(w) &&
      Number.isInteger(h) &&
      w > 0 &&
      w <= 4096 &&
      h > 0 &&
      h <= 4096 &&
      radius > 0 &&
      radius <= 128 &&
      raw.length === w * h
    )
  )
    throw Error('Invalid coverage plane')
  const r = Math.floor(radius + 0.5)
  for (const line of lines) {
    for (let i = 3; i < line.length; i += 3) {
      const x0 = line[i - 3],
        y0 = line[i - 2],
        a = line[i - 1],
        x1 = line[i],
        y1 = line[i + 1],
        b = line[i + 2]
      if (!a || !b) continue
      const dx = x1 - x0,
        dy = y1 - y0,
        den = dx * dx + dy * dy || 1,
        peak = Math.max(a, b)
      const left = Math.max(0, Math.min(x0, x1) - r),
        right = Math.min(w, Math.max(x0, x1) + r + 1)
      for (let y = Math.max(0, Math.min(y0, y1) - r); y < Math.min(h, Math.max(y0, y1) + r + 1); y++) {
        for (let x = left; x < right; x++) {
          const k = y * w + x
          if (raw[k] >= peak) continue
          const vx = x - x0,
            vy = y - y0,
            t = clamp((vx * dx + vy * dy) / den)
          const d = Math.sqrt((vx - dx * t) ** 2 + (vy - dy * t) ** 2)
          if (d > radius + 0.5) continue
          const ink = a + t * (b - a),
            fringe = radius * (0.45 + (0.55 * ink) / 255) + 0.5 - d
          if (fringe > 0) raw[k] = Math.max(raw[k], Math.trunc(ink * Math.min(1, fringe) + 0.5))
        }
      }
    }
  }
  return raw
}
export function studyMask(p: StudyPacket, name: 'broad' | 'fine') {
  const radius = p.radii[name === 'broad' ? 0 : 1]
  const raw = maxInkMask(p[name], W, H, radius)
  if (name === 'broad') maxInkMask(p.ghost, W, H, Math.max(0.85, radius * 0.5), raw)
  return texture(p.seed, p.dry, p.smudge, p.rough, raw)
}
function paper({ width: w, height: h, paper: color, surface: s }: Header) {
  const rgb = Buffer.from(color.slice(1), 'hex')
  const pixels = Buffer.alloc(w * h * 3, rgb)
  if (s) {
    const gain = (s.grain_milli / 1000) * 145
    for (let i = 0; i < w * h; i++) {
      const grain = (hash01(i % w, Math.floor(i / w), s.seed) - 0.5) * gain
      for (let j = 0; j < 3; j++) pixels[i * 3 + j] = clamp(round(rgb[j] + grain), 0, 255)
    }
  }
  return pixels
}
function deposit(pixels: Uint8Array, offset: number, rgb: number[], alpha: number, multiply = false) {
  for (let i = 0; i < 3; i++) {
    const base = pixels[offset + i]
    const target = multiply ? Math.floor((rgb[i] * base + 127) / 255) : rgb[i]
    pixels[offset + i] = Math.floor((alpha * target + (255 - alpha) * base + 127) / 255)
  }
}
function wash(pixels: Uint8Array, s: Surface, recipe: Recipe) {
  const alpha = Buffer.from(s.wash, 'base64'),
    [cx, cy, rx, ry] = s.wash_box
  const color = channels(kubelkaMunkMix(recipe.a, recipe.b, recipe.ratio / 1000))
  function texel(i: number, c: number, r: number) {
    const t = clamp((16 * (i + 0.5 - c)) / r + 15.5, 0, 31),
      k = Math.floor(t)
    return [k, Math.min(31, k + 1), t - k]
  }
  const xx = Array.from({ length: RESERVE }, (_, x) => texel(x, cx, rx))
  for (let y = Math.max(0, cy - ry); y < Math.min(H, cy + ry); y++) {
    const [top, bottom, v] = texel(y, cy, ry)
    for (let x = Math.max(0, cx - rx); x < Math.min(RESERVE, cx + rx); x++) {
      const [left, right, u] = xx[x]
      const a = alpha[32 * top + left] * (1 - u) + alpha[32 * top + right] * u
      const b = alpha[32 * bottom + left] * (1 - u) + alpha[32 * bottom + right] * u
      const weight = round(a * (1 - v) + b * v)
      if (weight) deposit(pixels, 3 * (W * y + x), color, weight)
    }
  }
}
function studyRenderer(sheet: Buffer, s: Surface, strokes: Stroke[]) {
  const body = strokes[4].radius_100 / 100,
    tip = strokes[14].radius_100 / 100
  const ink = channels(strokes[1].pigment.a),
    accent = channels(strokes[14].pigment.a)
  const raw = new Uint8Array(W * H)
  let broad: Uint8Array
  function add(first: number, last: number, radius: number) {
    if (first >= last) return
    const lines = strokes
      .slice(first, last)
      .map((row) => row.samples.flatMap(([x, y, , alpha]) => [x, y, alpha]))
    maxInkMask(lines, W, H, radius, raw)
  }
  function composite(pixels: Uint8Array, mask: Uint8Array, color: number[], multiply = false) {
    for (let i = 0; i < mask.length; i++)
      if (mask[i] && i % W < RESERVE) deposit(pixels, i * 3, color, mask[i], multiply)
  }
  function textured() {
    return texture(s.seed, s.dry, s.smudge, s.rough, raw)
  }
  // The wash is behind the broad plane even though its clock comes later.
  // Each prefix is composited from original coverage, never from a previous PNG.
  return (start: number, stop: number) => {
    if (start < 13 && stop > 1) {
      add(Math.max(start, 1), Math.min(stop, 4), Math.max(0.85, body * 0.5))
      add(Math.max(start, 4), Math.min(stop, 13), body)
      broad = textured()
    }
    if (start < 14 && stop >= 14) {
      wash(sheet, s, strokes[13].pigment)
      composite(sheet, broad, ink)
      raw.fill(0)
    }
    const pixels = Buffer.from(sheet)
    if (stop > 1 && stop < 14) composite(pixels, broad, ink)
    if (stop > 14) {
      add(Math.max(start, 14), stop, tip)
      composite(pixels, textured(), accent, s.glaze >= 100)
    }
    return pixels
  }
}

// Round caps on original pen samples, including taps and repeated positions.
// Pressure and tilt remain documentary, without resampling or smoothing.
function hand(pixels: Uint8Array, w: number, h: number, stroke: Stroke) {
  const color = channels(stroke.pigment.a),
    radius = stroke.radius_100 / 100
  let prev = stroke.samples[0]
  for (const row of stroke.samples) {
    let [x0, y0] = prev,
      [x1, y1] = row
    prev = row
    const steep = Math.abs(y1 - y0) > Math.abs(x1 - x0)
    if (steep) [x0, y0, x1, y1] = [y0, x0, y1, x1]
    const dx = x1 - x0,
      dy = y1 - y0,
      den = dx * dx + dy * dy
    const width = steep ? h : w,
      height = steep ? w : h
    for (
      let x = Math.max(0, Math.floor(Math.min(x0, x1) - radius));
      x < Math.min(width, Math.ceil(Math.max(x0, x1) + radius));
      x++
    ) {
      const center = dx ? y0 + dy * clamp((x + 0.5 - x0) / dx) : y0
      for (
        let y = Math.max(0, Math.floor(center - 2 * radius));
        y < Math.min(height, Math.ceil(center + 2 * radius));
        y++
      ) {
        const u = x + 0.5 - x0,
          v = y + 0.5 - y0,
          t = den ? clamp((u * dx + v * dy) / den) : 0
        if ((u - t * dx) ** 2 + (v - t * dy) ** 2 <= radius * radius)
          pixels.set(color, 3 * (steep ? x * w + y : y * w + x))
      }
    }
  }
}
export function* frames(
  { header, strokes }: Pick<Log, 'header' | 'strokes'>,
  every = 1,
): Generator<[number, Buffer]> {
  if (!Number.isInteger(every) || every < 1 || every > chronicle.MAX_STROKES)
    throw Error('Use --every 1..10000')
  const { width: w, height: h } = header
  if (w * h * Math.ceil(strokes.length / every) > 500_000_000)
    throw Error('Frame budget exceeded. Increase --every or export a shorter log.')
  const n = header.track === 'studio' ? 0 : STUDY
  let span = 0
  for (const stroke of strokes.slice(n)) {
    const a = stroke.samples
    for (let i = 1; i < a.length; i++)
      span += Math.max(Math.abs(a[i][0] - a[i - 1][0]), Math.abs(a[i][1] - a[i - 1][1]))
  }
  if (span > 2_000_000) throw Error('Pen travel exceeds the local raster budget.')
  let current = paper(header)
  const render = header.surface ? studyRenderer(current, header.surface, strokes) : null
  for (let start = 0; start < strokes.length; start += every) {
    const stop = Math.min(strokes.length, start + every)
    if (render && start < n) current = render(start, Math.min(n, stop))
    for (let i = Math.max(start, n); i < stop; i++) hand(current, w, h, strokes[i])
    yield [stop, encodePng(current, w, h)]
  }
}
export function finalPNG(log: Pick<Log, 'header' | 'strokes'>): Buffer {
  for (const [, data] of frames(log, log.strokes.length)) return data
  throw Error('No frames')
}
export function exportFrames(log: Log, directory: string, every = 1) {
  const dest = resolve(directory)
  function ensureNew() {
    if (lstatSync(dest, { throwIfNoEntry: false }))
      throw Error('Choose a new directory for the frame sequence')
  }
  ensureNew()
  const list: { end_ms: number; file: string; sha256: string; through_stroke: number }[] = []
  const report = { chronicle_sha256: log.root, every, frames: list, schema: 'atelier.frames/v1' }
  const temp = mkdtempSync(join(dirname(dest), '.atelier-'))
  try {
    for (const [count, data] of frames(log, every)) {
      const file = 'frame-' + String(list.length + 1).padStart(6, '0') + '.png'
      writeFileSync(join(temp, file), data, { flag: 'wx' })
      const last = log.strokes[count - 1],
        end_ms = last.t_ms + last.samples.at(-1)![2]
      list.push({
        end_ms,
        file,
        sha256: createHash('sha256').update(data).digest('hex'),
        through_stroke: count,
      })
    }
    writeFileSync(join(temp, 'frames.json'), JSON.stringify(report, null, 2) + '\n', { flag: 'wx' })
    ensureNew()
    renameSync(temp, dest)
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
  return report
}
