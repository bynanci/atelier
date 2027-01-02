/** Single source of truth for master brushstroke grammars and palette classification. */

import { chromaOfHex, lumaOfHex, sum } from './math.js'

export interface GrammarWork {
  id: string
  palette?: { hex: string }[]
  physical_medium?: { medium_preset?: string }
}

export interface GrammarSpec {
  density: number
  strokeLen: number
  strokeWidth: number
  swirl: number
  contour: number
  glaze: number
  maReserve: number
  hatch: number
  relief: number
  labelZh: string
  labelEn: string
}

export interface SnakeGrammarSpec {
  density: number
  stroke_len: number
  stroke_w: number
  swirl: number
  contour: number
  glaze: number
  ma_reserve: number
  hatch: number
  relief: number
  label_zh: string
  label_en: string
}

export const PAINTING_GRAMMARS = {
  monumental_raindrop: {
    density: 0.92,
    strokeLen: 0.65,
    strokeWidth: 0.72,
    swirl: 0.08,
    contour: 0.45,
    glaze: 0.56,
    maReserve: 0.28,
    hatch: 0.58,
    relief: 0.14,
    labelZh: '巨碑雨點皴',
    labelEn: 'Monumental raindrop strokes',
  },
  splash_calligraphic: {
    density: 0.52,
    strokeLen: 1.38,
    strokeWidth: 1.05,
    swirl: 0.22,
    contour: 0.34,
    glaze: 0.48,
    maReserve: 0.56,
    hatch: 0.18,
    relief: 0.05,
    labelZh: '潑墨飛白寫意',
    labelEn: 'Splashed calligraphic ink & feibai',
  },
  rinpa_tarashikomi: {
    density: 0.58,
    strokeLen: 0.95,
    strokeWidth: 1.35,
    swirl: 0.18,
    contour: 0.26,
    glaze: 0.72,
    maReserve: 0.46,
    hatch: 0.05,
    relief: 0.12,
    labelZh: '銀箔垂込滴色',
    labelEn: 'Silver-foil tarashikomi pooling',
  },
  ukiyoe_bokashi: {
    density: 0.76,
    strokeLen: 1.24,
    strokeWidth: 0.92,
    swirl: 0.12,
    contour: 0.96,
    glaze: 0.38,
    maReserve: 0.3,
    hatch: 0.12,
    relief: 0.08,
    labelZh: '木版暈染與刻線',
    labelEn: 'Woodblock bokashi & carved keylines',
  },
  fresco_geometry: {
    density: 0.68,
    strokeLen: 0.88,
    strokeWidth: 1.15,
    swirl: 0.04,
    contour: 0.62,
    glaze: 0.32,
    maReserve: 0.34,
    hatch: 0.1,
    relief: 0.16,
    labelZh: '濕壁粉質色面',
    labelEn: 'Matte fresco mineral planes',
  },
  chiaroscuro_impasto: {
    density: 0.82,
    strokeLen: 0.92,
    strokeWidth: 1.22,
    swirl: 0.16,
    contour: 0.42,
    glaze: 0.84,
    maReserve: 0.18,
    hatch: 0.24,
    relief: 0.78,
    labelZh: '明暗罩染厚塗',
    labelEn: 'Chiaroscuro glaze & lit impasto',
  },
  swirling_impasto: {
    density: 0.95,
    strokeLen: 1.48,
    strokeWidth: 1.12,
    swirl: 0.92,
    contour: 0.52,
    glaze: 0.66,
    maReserve: 0.14,
    hatch: 0.15,
    relief: 0.88,
    labelZh: '流向旋動厚塗',
    labelEn: 'Directional swirling impasto',
  },
  broken_taches: {
    density: 0.88,
    strokeLen: 0.78,
    strokeWidth: 1.06,
    swirl: 0.38,
    contour: 0.28,
    glaze: 0.74,
    maReserve: 0.24,
    hatch: 0.22,
    relief: 0.62,
    labelZh: '碎色並置筆塊',
    labelEn: 'Broken chromatic taches',
  },
  north_window_matte: {
    density: 0.66,
    strokeLen: 0.84,
    strokeWidth: 0.95,
    swirl: 0.06,
    contour: 0.32,
    glaze: 0.52,
    maReserve: 0.38,
    hatch: 0.16,
    relief: 0.24,
    labelZh: '北窗柔光啞面',
    labelEn: 'Hushed north-window matte',
  },
  charcoal_lithograph: {
    density: 0.84,
    strokeLen: 1.05,
    strokeWidth: 0.85,
    swirl: 0.14,
    contour: 0.82,
    glaze: 0.28,
    maReserve: 0.36,
    hatch: 0.95,
    relief: 0.22,
    labelZh: '石版炭筆排線',
    labelEn: 'Lithograph charcoal & hatching',
  },
  raking_bas_relief: {
    density: 0.78,
    strokeLen: 0.72,
    strokeWidth: 1.08,
    swirl: 0.05,
    contour: 0.72,
    glaze: 0.16,
    maReserve: 0.22,
    hatch: 0.38,
    relief: 0.98,
    labelZh: '斜光淺浮雕',
    labelEn: 'Raking-light bas-relief',
  },
} as const satisfies Record<string, GrammarSpec>

export type GrammarKey = keyof typeof PAINTING_GRAMMARS

export function snakeGrammar(key: GrammarKey): SnakeGrammarSpec {
  const s = PAINTING_GRAMMARS[key]
  return {
    density: s.density,
    stroke_len: s.strokeLen,
    stroke_w: s.strokeWidth,
    swirl: s.swirl,
    contour: s.contour,
    glaze: s.glaze,
    ma_reserve: s.maReserve,
    hatch: s.hatch,
    relief: s.relief,
    label_zh: s.labelZh,
    label_en: s.labelEn,
  }
}

export function grammarForWork(work: GrammarWork | null): GrammarKey {
  if (!work) return 'splash_calligraphic'
  const id = work.id || ''
  const preset = work.physical_medium?.medium_preset || ''
  if (preset === 'plaster_bas_relief' || id.startsWith('huang-tu-shui-')) return 'raking_bas_relief'
  if (preset === 'lithograph_laid_paper' || id.startsWith('kathe-kollwitz-')) return 'charcoal_lithograph'
  if (preset === 'silver_foil_tarashikomi' || id.startsWith('sakai-hoitsu-')) return 'rinpa_tarashikomi'
  if (preset === 'woodblock_bokashi' || /^(hokusai|hiroshige)-/.test(id)) return 'ukiyoe_bokashi'
  if (preset === 'buon_fresco_plaster' || id.startsWith('fra-angelico-')) return 'fresco_geometry'
  if (/^(fan-kuan|guo-xi|li-tang|jeong-seon)-/.test(id)) return 'monumental_raindrop'
  if (/^(rembrandt|caravaggio|georges-de-la-tour|chardin|millet)-/.test(id)) return 'chiaroscuro_impasto'
  if (/^(van-gogh|munch|chen-cheng-po|turner)-/.test(id)) return 'swirling_impasto'
  if (/^(monet|berthe-morisot|mary-cassatt|cezanne|corot|bruegel|friedrich)-/.test(id)) return 'broken_taches'
  if (/^(vermeer|uemura-shoen|hishida-shunso)-/.test(id) || preset === 'chalk_matte_oil') return 'north_window_matte'
  return 'splash_calligraphic'
}

export interface WorkPalette {
  ground: string
  light: string
  mid: string
  accent: string
  ink: string
  swatches: string[]
  isMonochrome: boolean
  meanLuma: number
  colorSpan: number
}

export function analyzeWorkPalette(work: GrammarWork | null, fallbackGround = '#F1E9D7'): WorkPalette {
  const raw = (work?.palette || []).map((sw) => sw.hex.toUpperCase())
  if (!raw.length) {
    const g = (fallbackGround || '#F1E9D7').toUpperCase()
    return {
      ground: g,
      light: g,
      mid: '#8B8170',
      accent: '#B8472F',
      ink: '#1E2B36',
      swatches: ['#1E2B36', '#8B8170', '#B8472F', g],
      isMonochrome: false,
      meanLuma: 0.55,
      colorSpan: 0.5,
    }
  }
  const swatches = raw.slice().sort((a, b) => lumaOfHex(a) - lumaOfHex(b))
  const ink = swatches[0]
  const light = swatches[swatches.length - 1]
  const mid = swatches.length > 2 ? swatches[1] : ink
  const accent = swatches.reduce((a, b) => (chromaOfHex(b) > chromaOfHex(a) ? b : a))
  const preset = work?.physical_medium?.medium_preset || ''
  const isMonochrome =
    preset === 'lithograph_laid_paper' ||
    preset === 'plaster_bas_relief' ||
    (chromaOfHex(accent) < 0.22 && (preset === 'raw_xuan_ink' || preset === 'sized_silk_ink'))
  const ground =
    preset === 'plaster_bas_relief'
      ? '#E6DDC9'
      : preset === 'lithograph_laid_paper'
        ? '#EDE6D9'
        : lumaOfHex(light) < 0.45
          ? ink
          : light
  return {
    ground,
    light,
    mid,
    accent,
    ink,
    swatches,
    isMonochrome,
    meanLuma: sum(swatches.map(lumaOfHex)) / swatches.length,
    colorSpan: lumaOfHex(light) - lumaOfHex(ink),
  }
}
