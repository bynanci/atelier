import { analyzeWorkPalette, grammarForWork, snakeGrammar } from "../core/grammars.js"
import { hexToRgb, type RGB } from "../core/math.js"
import { clamp, round, seedFromId, kubelkaMunkMix as mix } from "./physics.js"

export type Work = {
  id: string, artist: string, title: string, year: string, artist_years: string,
  physical_medium: { medium_preset: string }, palette: { hex: string }[],
  collection: string, rights: { status: string }
}
export type { RGB }
export const rgb = hexToRgb

export function styleProfile(work: Work) {
  const { id, artist, title, year } = work
  const grammar = grammarForWork(work), preset = work.physical_medium.medium_preset
  const p = analyzeWorkPalette(work)
  return {
    id, artist, title, year, preset, grammar, stroke_style: snakeGrammar(grammar),
    palette: {
      ground: p.ground, light: p.light, mid: p.mid, accent: p.accent, ink: p.ink,
      swatches: p.swatches, is_monochrome: p.isMonochrome,
      mean_luma: round(p.meanLuma, 4),
      color_span: round(p.colorSpan, 4),
    },
    seed: seedFromId(id),
  }
}
export type Style = ReturnType<typeof styleProfile>

export function pigmentMapper({ palette: p }: Style) {
  const colors = p.swatches.map(s => rgb(s).map(v => v / 255))
  const base: string[] = [], pairs = new Map<number, string>(), cache = new Map<number, RGB>()
  return (lum: number, r: number, g: number, b: number): RGB => {
    const q = Math.trunc(clamp(lum) * 63 + 0.5), t = clamp(1 - q / 63)
    if (p.is_monochrome) {
      const hit = cache.get(q)
      if (hit) return hit
      const value = rgb(t < 0.42 ? mix(p.ground, p.mid, t / 0.42) : mix(p.mid, p.ink, (t - 0.42) / 0.58))
      cache.set(q, value)
      return value
    }
    const s = clamp((Math.max(r, g, b) - Math.min(r, g, b) - 0.06) / 0.38)
    const sat = colors.length >= 3 ? Math.trunc(s * s * (3 - 2 * s) * 0.56 * 31 + 0.5) : 0
    let i0 = 0, i1 = 0, ratio = 0
    if (sat) {
      // Blend the two nearest swatches with inverse-distance weights.
      let w0 = -1, w1 = -1
      for (const [i, [sr, sg, sb]] of colors.entries()) {
        const w = 1 / ((sr - r) ** 2 + (sg - g) ** 2 + (sb - b) ** 2 + 0.035)
        if (w > w0) {
          i1 = i0
          w1 = w0
          i0 = i
          w0 = w
        } else if (w > w1) {
          i1 = i
          w1 = w
        }
      }
      if (i0 > i1) {
        [i0, i1] = [i1, i0]
        ;[w0, w1] = [w1, w0]
      }
      ratio = Math.trunc(w1 / Math.max(1e-9, w0 + w1) * 15 + 0.5)
    }
    const pair = (i0 * colors.length + i1) * 16 + ratio, key = (pair * 32 + sat) * 64 + q
    const hit = cache.get(key)
    if (hit) return hit
    base[q] ??= t < 0.35 ? mix(p.ground, p.mid, t / 0.35) : t < 0.72 ? mix(p.mid, p.accent, (t - 0.35) / 0.37)
      : mix(p.accent, p.ink, (t - 0.72) / 0.28)
    let color = base[q]
    if (sat) {
      let other = pairs.get(pair)
      if (!other) {
        other = mix(p.swatches[i0], p.swatches[i1], ratio / 15)
        pairs.set(pair, other)
      }
      color = mix(color, other, sat / 31)
    }
    const value = rgb(color)
    cache.set(key, value)
    return value
  }
}
