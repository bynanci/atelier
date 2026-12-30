import { clamp, round, seedFromId, kubelkaMunkMix as mix } from "./physics.js"
import { sum } from "./media-analysis.js"

export type Work = {
  id: string, artist: string, title: string, year: string, artist_years: string,
  physical_medium: { medium_preset: string }, palette: { hex: string }[],
  collection: string, rights: { status: string }
}
export type RGB = [number, number, number]
export function rgb(hex: string): RGB {
  const n = parseInt(hex.slice(1), 16)
  return [n >>> 16, n >> 8 & 255, n & 255]
}

const grammars = {
  monumental_raindrop: {
    density: 0.92, stroke_len: 0.65, stroke_w: 0.72, swirl: 0.08, contour: 0.45,
    glaze: 0.56, ma_reserve: 0.28, hatch: 0.58, relief: 0.14,
    label_zh: "巨碑雨點皴", label_en: "Monumental raindrop strokes",
  },
  splash_calligraphic: {
    density: 0.52, stroke_len: 1.38, stroke_w: 1.05, swirl: 0.22, contour: 0.34,
    glaze: 0.48, ma_reserve: 0.56, hatch: 0.18, relief: 0.05,
    label_zh: "潑墨飛白寫意", label_en: "Splashed calligraphic ink & feibai",
  },
  rinpa_tarashikomi: {
    density: 0.58, stroke_len: 0.95, stroke_w: 1.35, swirl: 0.18, contour: 0.26,
    glaze: 0.72, ma_reserve: 0.46, hatch: 0.05, relief: 0.12,
    label_zh: "銀箔垂込滴色", label_en: "Silver-foil tarashikomi pooling",
  },
  ukiyoe_bokashi: {
    density: 0.76, stroke_len: 1.24, stroke_w: 0.92, swirl: 0.12, contour: 0.96,
    glaze: 0.38, ma_reserve: 0.3, hatch: 0.12, relief: 0.08,
    label_zh: "木版暈染與刻線", label_en: "Woodblock bokashi & carved keylines",
  },
  fresco_geometry: {
    density: 0.68, stroke_len: 0.88, stroke_w: 1.15, swirl: 0.04, contour: 0.62,
    glaze: 0.32, ma_reserve: 0.34, hatch: 0.1, relief: 0.16,
    label_zh: "濕壁粉質色面", label_en: "Matte fresco mineral planes",
  },
  chiaroscuro_impasto: {
    density: 0.82, stroke_len: 0.92, stroke_w: 1.22, swirl: 0.16, contour: 0.42,
    glaze: 0.84, ma_reserve: 0.18, hatch: 0.24, relief: 0.78,
    label_zh: "明暗罩染厚塗", label_en: "Chiaroscuro glaze & lit impasto",
  },
  swirling_impasto: {
    density: 0.95, stroke_len: 1.48, stroke_w: 1.12, swirl: 0.92, contour: 0.52,
    glaze: 0.66, ma_reserve: 0.14, hatch: 0.15, relief: 0.88,
    label_zh: "流向旋動厚塗", label_en: "Directional swirling impasto",
  },
  broken_taches: {
    density: 0.88, stroke_len: 0.78, stroke_w: 1.06, swirl: 0.38, contour: 0.28,
    glaze: 0.74, ma_reserve: 0.24, hatch: 0.22, relief: 0.62,
    label_zh: "碎色並置筆塊", label_en: "Broken chromatic taches",
  },
  north_window_matte: {
    density: 0.66, stroke_len: 0.84, stroke_w: 0.95, swirl: 0.06, contour: 0.32,
    glaze: 0.52, ma_reserve: 0.38, hatch: 0.16, relief: 0.24,
    label_zh: "北窗柔光啞面", label_en: "Hushed north-window matte",
  },
  charcoal_lithograph: {
    density: 0.84, stroke_len: 1.05, stroke_w: 0.85, swirl: 0.14, contour: 0.82,
    glaze: 0.28, ma_reserve: 0.36, hatch: 0.95, relief: 0.22,
    label_zh: "石版炭筆排線", label_en: "Lithograph charcoal & hatching",
  },
  raking_bas_relief: {
    density: 0.78, stroke_len: 0.72, stroke_w: 1.08, swirl: 0.05, contour: 0.72,
    glaze: 0.16, ma_reserve: 0.22, hatch: 0.38, relief: 0.98,
    label_zh: "斜光淺浮雕", label_en: "Raking-light bas-relief",
  },
}

function grammarFor(work: Work): keyof typeof grammars {
  const id = work.id, p = work.physical_medium.medium_preset
  if (p === "plaster_bas_relief" || id.startsWith("huang-tu-shui-")) return "raking_bas_relief"
  if (p === "lithograph_laid_paper" || id.startsWith("kathe-kollwitz-")) return "charcoal_lithograph"
  if (p === "silver_foil_tarashikomi" || id.startsWith("sakai-hoitsu-")) return "rinpa_tarashikomi"
  if (p === "woodblock_bokashi" || /^(hokusai|hiroshige)-/.test(id)) return "ukiyoe_bokashi"
  if (p === "buon_fresco_plaster" || id.startsWith("fra-angelico-")) return "fresco_geometry"
  if (/^(fan-kuan|guo-xi|li-tang|jeong-seon)-/.test(id)) return "monumental_raindrop"
  if (/^(rembrandt|caravaggio|georges-de-la-tour|chardin|millet)-/.test(id)) return "chiaroscuro_impasto"
  if (/^(van-gogh|munch|chen-cheng-po|turner)-/.test(id)) return "swirling_impasto"
  if (/^(monet|berthe-morisot|mary-cassatt|cezanne|corot|bruegel|friedrich)-/.test(id)) return "broken_taches"
  if (/^(vermeer|uemura-shoen|hishida-shunso)-/.test(id) || p === "chalk_matte_oil") return "north_window_matte"
  return "splash_calligraphic"
}

function luma(hex: string) {
  const [r, g, b] = rgb(hex)
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255
}

function chroma(hex: string) {
  const values = rgb(hex)
  return (Math.max(...values) - Math.min(...values)) / 255
}

export function styleProfile(work: Work) {
  const { id, artist, title, year } = work
  const grammar = grammarFor(work), preset = work.physical_medium.medium_preset
  const swatches = work.palette.map(sw => sw.hex.toUpperCase()).sort((a, b) => luma(a) - luma(b))
  const ink = swatches[0], light = swatches[swatches.length - 1], mid = swatches.length > 2 ? swatches[1] : ink
  const accent = swatches.reduce((a, b) => chroma(b) > chroma(a) ? b : a)
  const mono = preset === "lithograph_laid_paper" || preset === "plaster_bas_relief"
    || (chroma(accent) < 0.22 && (preset === "raw_xuan_ink" || preset === "sized_silk_ink"))
  const ground = preset === "plaster_bas_relief" ? "#E6DDC9" : preset === "lithograph_laid_paper" ? "#EDE6D9"
    : luma(light) < 0.45 ? ink : light
  return {
    id, artist, title, year, preset, grammar, stroke_style: grammars[grammar],
    palette: {
      ground, light, mid, accent, ink, swatches, is_monochrome: mono,
      mean_luma: round(sum(swatches.map(luma)) / swatches.length, 4),
      color_span: round(luma(light) - luma(ink), 4),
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
