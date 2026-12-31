import { createHash } from "node:crypto"
import { clamp, round, hash01, MEDIUM_PRESETS, kubelkaMunkMix as mix } from "./physics.js"
import { encodePng } from "./media-codecs.js"
import { BrushRandom, Sheet, poisson, type Point } from "./media-brush.js"
import { rgb, pigmentMapper, styleProfile, type RGB, type Style, type Work } from "./media-style.js"
import type { Media } from "./media-analysis.js"

function sample(data: Float64Array, cols: number, rows: number, u: number, v: number) {
  const x = clamp(u) * (cols - 1), y = clamp(v) * (rows - 1)
  const x0 = Math.trunc(x), y0 = Math.trunc(y), x1 = Math.min(cols - 1, x0 + 1), y1 = Math.min(rows - 1, y0 + 1)
  const tx = x - x0, ty = y - y0, ix = 1 - tx, iy = 1 - ty
  return data[y0 * cols + x0] * ix * iy + data[y0 * cols + x1] * tx * iy
    + data[y1 * cols + x0] * ix * ty + data[y1 * cols + x1] * tx * ty
}

function targetRaster(media: Media, style: Style, width: number, height: number) {
  const { cols, rows, luma, r, g, b } = media, { palette: p, grammar } = style
  const n = cols * rows, grid = [new Float64Array(n), new Float64Array(n), new Float64Array(n)]
  if (grammar === "raking_bas_relief") {
    const elevation = 22 * (Math.PI / 180), azimuth = 26 * (Math.PI / 180)
    const lx = Math.cos(elevation) * Math.cos(azimuth), ly = Math.cos(elevation) * Math.sin(azimuth), lz = Math.sin(elevation)
    const light = [244, 238, 224], dark = [91, 81, 70]
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      const dx = (luma[y * cols + Math.min(cols - 1, x + 1)] - luma[y * cols + Math.max(0, x - 1)]) * 4.5
      const dy = (luma[Math.min(rows - 1, y + 1) * cols + x] - luma[Math.max(0, y - 1) * cols + x]) * 4.5
      const norm = 1 / Math.sqrt(dx * dx + dy * dy + 1)
      const shade = clamp(clamp(-dx * norm * lx - dy * norm * ly + norm * lz) * 1.15 - 0.15)
      for (let c = 0; c < 3; c++) grid[c][y * cols + x] = dark[c] + (light[c] - dark[c]) * shade
    }
  } else {
    const map = pigmentMapper(style), ink = rgb(p.ink), highlights: RGB[] = []
    for (let i = 0; i < n; i++) {
      const lum = luma[i]
      let value = map(grammar === "ukiyoe_bokashi" ? round(lum * 4) / 4 : lum, r[i], g[i], b[i])
      if (grammar === "chiaroscuro_impasto") {
        if (lum < 0.44) value = value.map((v, c) => Math.floor((ink[c] + v) / 2)) as RGB
        else {
          const q = Math.trunc(clamp((lum - 0.44) * 1.5) * 15 + 0.5)
          value = highlights[q] ??= rgb(mix(p.mid, p.light, q / 15))
        }
      }
      for (let c = 0; c < 3; c++) grid[c][i] = value[c]
    }
  }
  const data = new Uint8Array(width * height * 3), iw = 1 / (width - 1), ih = 1 / (height - 1)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    for (let c = 0; c < 3; c++) data[(y * width + x) * 3 + c] = clamp(sample(grid[c], cols, rows, x * iw, y * ih), 0, 255)
  }
  return data
}

type Direction = { swirl?: number, angle?: number, bias?: number, maxDiff?: number }
class Flow {
  readonly reserve?: Uint8Array
  readonly cos2: Float64Array
  readonly sin2: Float64Array
  readonly target: Uint8Array
  readonly iw: number
  readonly ih: number

  constructor(readonly media: Media, style: Style, readonly width: number, readonly height: number, preserveMa: boolean) {
    this.cos2 = media.theta.map(a => Math.cos(2 * a))
    this.sin2 = media.theta.map(a => Math.sin(2 * a))
    this.target = targetRaster(media, style, width, height)
    this.iw = 1 / (width - 1)
    this.ih = 1 / (height - 1)
    if (preserveMa) {
      // One immutable support mask for candidates, traces, stamp footprints,
      // seams, contour accents, sound trails and final grain. Never touch SVG.
      const level = 0.04 + 0.30 * style.stroke_style.ma_reserve
      const mask = this.reserve = new Uint8Array(width * height)
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const i = y * width + x
        if (media.kind === "audio") {
          const column = Math.floor((x + 0.5) * media.windows / width)
          if (media.bands.rms[column] < 0.015) mask[i] = 1
        } else {
          const energy = 1 - this.value(media.luma, x, y) + 1.5 * this.value(media.mag, x, y) +
            (media.motion ? this.value(media.motion, x, y) : 0)
          if (energy < level) mask[i] = 1
        }
      }
    }
  }

  value(data: Float64Array, x: number, y: number) {
    return sample(data, this.media.cols, this.media.rows, x * this.iw, y * this.ih)
  }

  angle(x: number, y: number) {
    // Doubling before interpolation preserves the axis at the ±π boundary.
    return 0.5 * Math.atan2(this.value(this.sin2, x, y), this.value(this.cos2, x, y))
  }

  color(x: number, y: number): RGB {
    const offset = (Math.trunc(y) * this.width + Math.trunc(x)) * 3
    return [this.target[offset], this.target[offset + 1], this.target[offset + 2]]
  }

  // Follow the local tangent in both directions using a midpoint step. Stop
  // at the edge of the page or a large change in reference pigment.
  trace(sx: number, sy: number, length: number, step: number,
    { swirl = 0, angle, bias = 0, maxDiff = 78 }: Direction = {}): Point[] {
    const [r, g, b] = this.color(sx, sy), steps = Math.max(1, Math.trunc(length * 0.5 / Math.max(1, step)))
    const direction = (x: number, y: number): Point => {
      let a = this.angle(x, y)
      // Strongly coherent edges should dominate the preset's decorative bias.
      const freedom = this.reserve ? 1 - 0.9 * this.value(this.media.aniso, x, y) : 1
      if (swirl > 0) a += freedom * swirl * Math.sin(x * 0.042 + y * 0.036)
      let tx = Math.cos(a), ty = Math.sin(a)
      if (angle === undefined || bias <= 0) return [tx, ty]
      const bx = Math.cos(angle), by = Math.sin(angle)
      if (tx * bx + ty * by < 0) { tx = -tx; ty = -ty }
      const blend = bias * freedom
      const dx = tx * (1 - blend) + bx * blend, dy = ty * (1 - blend) + by * blend
      const norm = Math.hypot(dx, dy) || 1
      return [dx / norm, dy / norm]
    }
    const [ux, uy] = direction(sx, sy)
    const outside = (x: number, y: number) => x < 0 || x >= this.width || y < 0 || y >= this.height ||
      this.reserve?.[Math.trunc(y) * this.width + Math.trunc(x)]
    const march = (sign: number) => {
      const points: Point[] = []
      let x = sx, y = sy, vx = ux * sign, vy = uy * sign
      for (let j = 0; j < steps; j++) {
        const mx = x + vx * step * 0.5, my = y + vy * step * 0.5
        if (outside(mx, my)) break
        let [dx, dy] = direction(mx, my)
        if (dx * vx + dy * vy < 0) { dx = -dx; dy = -dy }
        x += dx * step
        y += dy * step
        if (outside(x, y)) break
        const [cr, cg, cb] = this.color(x, y)
        if (Math.sqrt((cr - r) ** 2 + (cg - g) ** 2 + (cb - b) ** 2) > maxDiff) break
        points.push([x, y])
        vx = dx
        vy = dy
      }
      return points
    }
    return [...march(-1).reverse(), [sx, sy], ...march(1)]
  }
}

function outputSize(media: Media, w?: number, h?: number): Point {
  const { cols, rows } = media
  if (w === undefined && h === undefined) {
    if (cols >= rows) w = 260
    else h = 260
  }
  return [Math.max(16, w ?? round(h! * cols / rows)), Math.max(16, h ?? round(w! * rows / cols))]
}

// Choose all the candidate points against the same pre-layer raster. A later
// stroke must never influence which other candidates get into this layer.
function residuals(flow: Flow, sheet: Sheet, spacing: number, threshold: number, layer: number, seed: number) {
  const { width, height, target } = flow, { pixels } = sheet
  const accepted: [number, number, number][] = []
  const radius = Math.max(2, Math.trunc(spacing * 0.65)), step = Math.max(1, Math.floor(radius / 2))
  const scale = 1 / (255 * Math.sqrt(3))
  for (const [x, y] of poisson(width, height, spacing, seed + 101 + layer * 37)) {
    const cx = Math.trunc(x), cy = Math.trunc(y)
    if (sheet.reserve?.[cy * width + cx]) continue
    let total = 0, count = 0, max = -1, bx = cx, by = cy
    for (let j = Math.max(0, cy - radius); j <= Math.min(height - 1, cy + radius); j += step) {
      for (let i = Math.max(0, cx - radius); i <= Math.min(width - 1, cx + radius); i += step) {
        if (sheet.reserve?.[j * width + i]) continue
        const k = (j * width + i) * 3
        const dr = target[k] - pixels[k], dg = target[k + 1] - pixels[k + 1], db = target[k + 2] - pixels[k + 2]
        const diff = Math.sqrt(dr * dr + dg * dg + db * db) * scale
        count++
        total += diff
        if (diff > max) { max = diff; bx = i; by = j }
      }
    }
    if (count === 0) continue
    let error = total / count
    if (layer === 2) error *= 1 + 0.9 * flow.value(flow.media.mag, bx, by)
    if (error > threshold) accepted.push([bx + 0.5, by + 0.5, error])
  }
  new BrushRandom(seed + 503 + layer * 71).shuffle(accepted)
  return accepted
}

function paintLayer(flow: Flow, sheet: Sheet, style: Style, seed: number, layer: number,
  size: number, multiplier: number, threshold: number) {
  const { grammar: gr, stroke_style: g, palette: p } = style, { media } = flow
  const ink = rgb(p.ink), accent = rgb(p.accent), highlight = rgb(mix(p.accent, p.light, 0.6))
  const preset = MEDIUM_PRESETS[style.preset], dry = preset.feibai_threshold, glaze = preset.layer_glaze >= 0.52
  const points = residuals(flow, sheet, Math.max(2.2, size * multiplier), threshold, layer, seed)
  for (const [i, [x, y, error]] of points.entries()) {
    const v = y * flow.ih, lum = flow.value(media.luma, x, y), tone = 1 - lum
    const mag = flow.value(media.mag, x, y), a = flow.value(media.aniso, x, y)
    if (gr === "monumental_raindrop" && v > 0.62 && v < 0.73 && hash01(Math.trunc(x), Math.trunc(y), seed + layer) < 0.68) continue
    if (tone < g.ma_reserve * 0.42 && mag < 0.14 && error < threshold * 1.8) continue
    if (hash01(Math.trunc(x) + 3, Math.trunc(y) + 5, seed + layer * 19) > clamp(g.density * (0.62 + tone * 0.55 + mag * 0.55), 0.25, 1)) continue

    const color = flow.color(x, y), id = seed + i
    let radius = size * (1.12 - 0.36 * a)
    let length = size * g.stroke_len * (1.85 + 2.65 * a) * (0.85 + 0.35 * tone)
    let alpha = clamp((0.46 + 0.36 * tone + 0.22 * error) * (layer === 0 ? 0.78 : 0.92), 0.24, 0.92)
    if (layer === 2) {
      radius *= 1 - 0.28 * mag
      length *= 1 - 0.36 * mag
      alpha += (0.94 - alpha) * 0.74 * mag
    }
    const step = Math.max(1.1, radius * 0.65)
    const trace = (scale: number, direction?: Direction) => flow.trace(x, y, length * scale, step, direction)
    if (gr === "monumental_raindrop") {
      sheet.curve(trace(0.85, { angle: Math.PI * 0.5, bias: 0.72 }), Math.max(0.75, radius * 0.68), color, alpha, { dry: dry * 0.55, seed: id })
    } else if (gr === "charcoal_lithograph") {
      const points = trace(1.15, { angle: -0.58, bias: 0.58 - 0.32 * a })
      sheet.curve(points, Math.max(0.75, radius * 0.72), tone > 0.35 ? ink : color, alpha * 0.85, { dry, seed: id })
      if (tone > 0.42 && layer >= 1) {
        const cross = trace(0.8, { angle: 0.68, bias: 0.68 })
        sheet.curve(cross, Math.max(0.65, radius * 0.52), ink, alpha * 0.52, { dry: dry * 0.8, seed: id + 5 })
      }
    } else if (gr === "swirling_impasto") {
      const points = trace(1.28, { swirl: g.swirl * (0.48 - 0.22 * a) })
      sheet.curve(points, radius * 0.88, color, Math.min(0.94, alpha * 1.08), { seed: id })
      if (lum > 0.56 && layer >= 1 && points.length >= 2)
        sheet.curve(points.map(([x, y]) => [x + 0.8, y - 0.8]), Math.max(0.65, radius * 0.42), highlight, 0.52, { seed: id + 9 })
    } else if (gr === "chiaroscuro_impasto") {
      sheet.curve(trace(lum < 0.44 ? 0.95 : 1.12), radius * (lum < 0.44 ? 1.05 : 0.82), color, alpha, { multiply: lum < 0.44, seed: id })
    } else if (gr === "broken_taches") {
      sheet.curve(trace(0.85, { swirl: 0.22 }), radius * 0.86, i % 4 === 0 && layer >= 1 ? accent : color, alpha,
        { multiply: glaze && layer === 0, seed: id })
    } else if (gr === "raking_bas_relief") {
      sheet.curve(trace(0.95, { angle: -0.42, bias: 0.35 - 0.25 * a }), radius * 0.88, color, Math.min(0.92, alpha * 1.05), { seed: id })
    } else {
      const wood = gr === "ukiyoe_bokashi"
      sheet.curve(trace(1), radius * 0.9, color, alpha,
        { dry: dry * (wood ? 0.12 : 0.55), seed: id, multiply: glaze && layer === 0 && !wood })
    }
  }
}

function contours(flow: Flow, sheet: Sheet, style: Style, seed: number) {
  const { width, height } = sheet, { cols, rows, mag, aniso } = flow.media
  const wood = style.grammar === "ukiyoe_bokashi", ink = rgb(style.palette.ink)
  const dry = MEDIUM_PRESETS[style.preset].feibai_threshold * 0.35
  const candidates: number[] = [], visited = new Uint8Array(cols * rows)
  for (let y = 1; y < rows - 1; y++) for (let x = 1; x < cols - 1; x++) {
    const i = y * cols + x
    if (mag[i] >= (wood ? 0.18 : 0.24) && aniso[i] >= 0.3) candidates.push(i)
  }
  candidates.sort((a, b) => mag[b] - mag[a])
  const cw = width / cols, ch = height / rows, step = Math.max(1.2, Math.min(cw, ch) * 0.75)
  const max = Math.max(24, Math.floor((cols + rows) / 2)), length = Math.max(10, Math.min(width, height) * 0.14)
  let count = 0
  for (const i of candidates) {
    if (count >= max) break
    if (visited[i]) continue
    const pts = flow.trace((i % cols + 0.5) * cw, (Math.floor(i / cols) + 0.5) * ch, length, step, { maxDiff: 140 })
    if (pts.length < 3) continue
    for (const [x, y] of pts) {
      const cx = clamp(Math.trunc(x / cw), 0, cols - 1), cy = clamp(Math.trunc(y / ch), 0, rows - 1)
      for (let v = Math.max(0, cy - 1); v <= Math.min(rows - 1, cy + 1); v++)
        for (let u = Math.max(0, cx - 1); u <= Math.min(cols - 1, cx + 1); u++) visited[v * cols + u] = 1
    }
    sheet.curve(pts, wood ? 0.95 : 0.75, ink, clamp(mag[i] * 1.25, 0.3, 0.86), { dry, seed: seed + 901 + count++ })
  }
}

function trails(media: Media, sheet: Sheet, style: Style, seed: number, edition: number) {
  const { width: w, height: h } = sheet, { palette: p } = style
  const accent = rgb(p.accent)
  if (media.kind === "video") {
    for (const [i, t] of media.motion_trails.entries()) {
      const x = t.x * w, y = t.y * h, ex = x + t.dx * w * 1.4, ey = y + t.dy * h * 1.4
      const mid: Point = [(x + ex) * 0.5 - (ey - y) * 0.14, (y + ey) * 0.5 + (ex - x) * 0.14]
      sheet.curve([[x, y], mid, [ex, ey]], Math.max(0.8, 0.7 + t.energy * 1.1), accent, 0.42 + t.energy * 0.45,
        { seed: seed + 1400 + i })
    }
  } else if (media.kind === "audio") {
    const { rms, low, mid, high } = media.bands
    const cw = w / media.cols, ch = h / media.rows, dry = MEDIUM_PRESETS[style.preset].feibai_threshold
    for (let i = 0; i < media.windows; i++) {
      if (rms[i] < 0.08) continue
      const x = sheet.reserve ? w * (i + 0.5) / media.windows : w * (0.08 + 0.84 * i / (media.windows - 1))
      if (low[i] > 0.14) sheet.dab(x, h * 0.78, cw * 2.2, ch * 2, 0, rgb(p.ink), 0.28 + low[i] * 0.36, { seed: seed + i })
      if (mid[i] > 0.12) {
        const y = h * (0.48 + 0.08 * Math.sin(i * 0.42 + edition))
        sheet.dab(x, y, cw * 2.6, ch * 1.1, 0.25, rgb(p.mid), 0.36 + mid[i] * 0.42, { dry: dry * 0.5, seed: seed + i })
      }
      if (high[i] > 0.15) sheet.segment(x - 3, h * 0.2, x + 5, h * 0.14, accent, 0.48 + high[i] * 0.42, 1.1)
    }
  }
}

export function transfer(media: Media, work: Work, w?: number, h?: number, edition = 0, preserveMa = false) {
  const [width, height] = outputSize(media, w, h)
  if (!Number.isSafeInteger(width * height) || height * (3 * width + 1) > 256 * 1024 * 1024)
    throw RangeError("Raster exceeds the PNG encoder capacity")
  const style = styleProfile(work), { stroke_style: g, grammar: gr, palette: p } = style
  const preset = MEDIUM_PRESETS[style.preset], seed = style.seed + edition * 997
  const flow = new Flow(media, style, width, height, preserveMa)
  const sheet = new Sheet(width, height, rgb(p.ground), flow.reserve)
  const side = Math.min(width, height)

  // Underwash, followed by support-specific seams or sky bands.
  const wash = Math.max(5, side * (gr === "splash_calligraphic" || gr === "rinpa_tarashikomi" ? 0.095 : 0.082))
  for (const [i, [x, y]] of poisson(width, height, wash, seed + 11).entries()) {
    if (sheet.reserve?.[Math.trunc(y) * width + Math.trunc(x)]) continue
    const lum = flow.value(media.luma, x, y)
    if (lum > 0.92 - g.ma_reserve * 0.25 && flow.value(media.mag, x, y) < 0.14) continue
    sheet.dab(x, y, wash * 0.95, wash * 0.68, flow.angle(x, y) * 0.4, flow.color(x, y),
      (0.24 + (1 - lum) * 0.34) * (1 - g.ma_reserve * 0.32),
      { dry: preset.feibai_threshold * 0.28, seed: seed + i * 13, multiply: preset.layer_glaze >= 0.52, camber: 0.18 })
  }
  if (gr === "rinpa_tarashikomi") {
    const color = rgb(mix(p.ground, p.ink, 0.25)), dx = Math.floor(width / 4), dy = Math.floor(height / 4)
    for (let x = dx; x < width; x += Math.max(16, dx)) sheet.segment(x, 0, x, height - 1, color, 0.32)
    for (let y = dy; y < height; y += Math.max(16, dy)) sheet.segment(0, y, width - 1, y, color, 0.32)
  } else if (gr === "ukiyoe_bokashi") {
    for (let i = 0; i < 6; i++)
      sheet.dab(width * 0.5, height * (0.04 + i * 0.045), width * 0.55, height * 0.04, 0,
        rgb(p.accent), Math.max(0.05, 0.26 - i * 0.038), { camber: 0.02 })
  } else if (gr === "fresco_geometry") {
    const seam = rgb(mix(p.ground, p.ink, 0.22))
    sheet.segment(width * 0.37, 0, width * 0.365, height - 1, seam, 0.3)
    sheet.segment(0, height * 0.61, width - 1, height * 0.62, seam, 0.24)
  }

  // Coarse-to-fine residual painting, then contour and temporal passes.
  paintLayer(flow, sheet, style, seed, 0, Math.max(3.8, side * 0.058 * g.stroke_w), 1.42, 0.042)
  paintLayer(flow, sheet, style, seed, 1, Math.max(2.2, side * 0.032 * g.stroke_w), 1.42, 0.068)
  paintLayer(flow, sheet, style, seed, 2, Math.max(1.2, side * 0.017 * g.stroke_w), 1.48, 0.095)
  if (g.contour > 0.55) contours(flow, sheet, style, seed)
  trails(media, sheet, style, seed, edition)

  const tooth = 4 + 10 * preset.edge_roughness + 8 * preset.charcoal_bloom, pixels = sheet.pixels
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (sheet.reserve?.[y * width + x]) continue
    const delta = Math.trunc((hash01(x, y, seed + 91) - 0.5) * tooth)
    const offset = (y * width + x) * 3
    for (let c = 0; c < 3; c++) pixels[offset + c] = clamp(pixels[offset + c] + delta, 0, 255)
  }
  const png = encodePng(pixels, width, height)
  return {
    style, width, height, edition, rgb: pixels, png, sha256: createHash("sha256").update(png).digest("hex"),
    media_kind: media.kind, media_stats: sheet.reserve
      ? { ...media.stats, reserved_fraction: round(sheet.reserve.reduce((a,b) => a + b, 0) / sheet.reserve.length, 4) }
      : media.stats,
  }
}

export type Transfer = ReturnType<typeof transfer>
