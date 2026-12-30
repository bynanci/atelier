import { reference } from '../core/files.js'
import {
  MEDIUM_PRESETS as presets,
  seedFromId,
  hash01,
  round,
  clamp,
  channels,
  kubelkaMunkMix as mix,
  srgbLinearMix,
  bristles,
  gesture,
  relief,
  capillary,
  kuwahara,
} from './physics.js'

interface Medium {
  support: string
  pigment_and_binder: string
  tactile_signature: string
}
export interface Work {
  id: string
  artist: string
  artist_years: string
  title: string
  year: string
  collection: string
  region: string
  rights: { status: string }
  physical_medium: Medium & { medium_preset: string }
  en: { physical_medium: Medium }
  palette: { name: string; hex: string }[]
}
type Directions = Record<string, Record<string, string[]>>
type MaterialData = { presets: Directions; works: Directions; cues: Record<string, string> }
let directions: MaterialData | undefined
function materials(): MaterialData {
  return (directions ??= JSON.parse(reference('material-directions.json')))
}
let matcher: { pattern: RegExp; cues: Map<string, string> } | undefined
function compileMatcher() {
  const cues = new Map<string, string>()
  for (const [preset, terms] of Object.entries(materials().cues))
    for (const w of terms.split('|')) cues.set(w, preset)
  const alternatives = Array.from(cues.keys())
    .sort((a, b) => b.length - a.length)
    .map((w) => {
      const word = w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      return /^[\x00-\x7f]*$/.test(w) ? '(?<![a-z])' + word + '(?![a-z])' : word
    })
  return { pattern: new RegExp(alternatives.join('|'), 'g'), cues }
}
const negation =
  /(?:不要|不用|別|不想|不是|拒絕|沒有|避免)(?:再)?(?:用|使用|畫|做成|以)?\s*$|(?<![a-z0-9_])(?:no|not|without|avoid|never|don't|do not)(?: want| use| using| in| a| an| any| the)*\s+$/
const joined = /^\s*(?:或是|或者|和|跟|與|或|及|、|(?:or|and|nor)(?: an?)?)\s*$/
export function chooseMaterial(text: string, work?: Work | null): [string, string | null] | null {
  const normalized = text.normalize('NFKC').toLowerCase().replaceAll('’', "'").trim().split(/\s+/u).join(' ')
  const { pattern, cues } = (matcher ??= compileMatcher())
  let choices: string[] = [],
    end = 0,
    excluded = false
  for (const token of normalized.matchAll(pattern)) {
    const name = cues.get(token[0])!,
      between = normalized.slice(end, token.index)
    excluded = negation.test(Array.from(between).slice(-40).join('')) || (excluded && joined.test(between))
    end = token.index! + token[0].length
    if (excluded) choices = choices.filter((c) => c !== name)
    else choices.push(name)
  }
  if (!end) return work ? [work.physical_medium.medium_preset, work.id] : null
  const last = choices.at(-1)
  return last && last !== 'other' ? [last, null] : null
}
function layers(preset: string, lang: string, workId?: string | null) {
  const d = materials()
  return ((workId && d.works[workId]) || d.presets[preset])[lang]
}
export function materialBrief(preset: string, lang: string, workId?: string | null) {
  const list = layers(preset, lang, workId)
  return lang === 'zh' ? list.join('。') + '。' : list.join('. ') + '.'
}
function notes(item: Work, lang: string) {
  const [a, b, c, d] = layers(item.physical_medium.medium_preset, lang, item.id)
  return lang === 'zh'
    ? [
        `先看底色。${a}。`,
        `先鋪一片寬的色面，讓外緣淡下來。${b}。`,
        `轉彎時放慢，落點變深。${c}。`,
        `短短一筆帶出邊緣就收手。${d}。右邊那一段留給你，也可以讓它空著。`,
      ]
    : [
        `Begin with the ground. ${a}.`,
        `Lay a broad plane, losing the far edge. ${b}.`,
        `The stroke slows and deepens at a turn. ${c}.`,
        `Lift after a short touch. ${d}. The right margin is yours to mark or leave open.`,
      ]
}
const quietWorks = new Set(['ma-yuan-angler-1195', 'hishida-shunso-fallen-leaves-1909'])
export const studyStages = ['paper', 'wash', 'edge', 'lift']
const studyStroke = (item: Work, seed: number) =>
  bristles(presets[item.physical_medium.medium_preset], 9, 72, seed, {
    tremor: quietWorks.has(item.id) ? 0.65 : 1,
  })
type Stroke = ReturnType<typeof studyStroke>
function lines(sim: Stroke, shade: number[][] | null, [x0, y0, w, h]: number[], weight: number) {
  return sim.polylines.map((line, index) => {
    const light = shade?.[round((index * (shade.length - 1)) / (sim.polylines.length - 1))]
    return line.flatMap(([x, y, a], i) => {
      const tone = light ? 1 + 1.42 * (0.78 - light[round((i * (light.length - 1)) / (line.length - 1))]) : 1
      return [round(x0 + x * w), round(y0 + y * h), round(255 * clamp(weight * a * tone))]
    })
  })
}
const clock = (stroke: Stroke) =>
  stroke.motion.map((m) => [
    round(m.time * 1000),
    round(m.pressure * 255),
    round(m.taper * 255),
    round(m.dwell * 1000),
  ])
export function studyPacket(item: Work, edition = 0, includeMotion = false) {
  if (!Number.isInteger(edition) || edition < 0 || edition > 9999) throw Error('Edition must be in 0..9999')
  const preset = item.physical_medium.medium_preset,
    p = presets[preset],
    seed = seedFromId(item.id) + 997 * edition
  const light = (hex: string) => {
    const [r, g, b] = channels(hex)
    return r * 0.299 + g * 0.587 + b * 0.114
  }
  const palette = item.palette.map((c) => c.hex).sort((x, y) => light(x) - light(y))
  let paper = palette.at(-1)!,
    ink = palette[0],
    accent = palette.length > 2 ? palette[1] : ink
  if (light(paper) - light(ink) < 78) paper = '#E9E3D3'
  if (light(paper) - light(accent) < 80) accent = mix(accent, ink, 0.55)
  if (preset === 'plaster_bas_relief') [paper, ink, accent] = ['#E6DDC9', '#827668', '#B0A796']
  const quiet = quietWorks.has(item.id)
  const stroke = studyStroke(item, seed),
    motion = stroke.motion,
    side = 32
  const deposits = motion
    .filter((_, i) => i >= 4 && i <= 56 && i % 4 === 0)
    .map((m): [number, number, number] => [6 + 17 * m.x, 9 + 13 * m.y, 2.5 + 4.2 * m.pressure])
  const wet = capillary(p, side, 9, seed, deposits).pigment
  const anchor = motion.reduce((a, m) => (m.dwell > a.dwell ? m : a))
  const flat = kuwahara(
    wet,
    3,
    [(6 + 17 * anchor.x) / side, (9 + 13 * anchor.y) / side],
    p.edge_softness_ratio,
  )
  const peak = Math.max(...flat.flat()) || 1
  const wash = flat.flatMap((row, y) =>
    row.map((v, x) => round((95 + 51 * hash01(x, y, seed)) * clamp(v / peak) ** 0.63)),
  )
  const shade = relief(p, 24, seed, motion).shade
  const ghostPath = gesture(seed, p.tooth_pattern)
    .filter((_, i) => i >= 2 && i < 34 && i % 2 === 0)
    .map(([x, y], i): [number, number] => [
      x + 0.026 * (hash01(i, 11, seed) - 0.35),
      y + 0.034 * (hash01(i, 17, seed) - 0.48),
    ])
  const ghost = bristles(p, 3, 16, seed + 41, {
    path: ghostPath,
    pace: 1.22,
    tremor: 1.25,
    pause: 0.45,
    charge: 0.42 + 0.25 * p.feibai_threshold,
  })
  const tip = bristles(p, 5, 32, seed + 83, {
    path: gesture(seed + 83, p.tooth_pattern).slice(12, 63),
    pace: 1.03,
    charge: 1.1 + 0.55 * p.feibai_threshold,
  })
  const body = quiet ? [62, 125, 270, 106] : [52, 48, 482, 192],
    end = quiet ? [229, 199, 148, 58] : [329, 165, 236, 96]
  return {
    preset,
    seed,
    size: [640, 288],
    grain: p.svg_grain_opacity,
    dry: round(255 * p.feibai_threshold),
    smudge: round(255 * p.charcoal_bloom),
    rough: round(255 * p.edge_roughness),
    glaze: round(255 * p.layer_glaze),
    colors: [paper, mix(paper, accent, 0.72), ink, accent],
    wash,
    field: side,
    washBox: quiet ? [165, 177, 197, 90] : [274, 139, 294, 150],
    ghost: lines(ghost, null, body, quiet ? 0.26 : 0.34),
    broad: lines(stroke, shade, body, quiet ? 0.64 : 1),
    fine: lines(tip, null, end, 0.91),
    radii: [quiet ? 1.65 : round(3.12 + 2 * p.impasto_height, 2), quiet ? 1.35 : 1.58],
    notes: { zh: notes(item, 'zh'), en: notes(item, 'en') },
    ...(includeMotion ? { motion: { ghost: clock(ghost), broad: clock(stroke), fine: clock(tip) } } : {}),
  }
}
export type StudyPacket = ReturnType<typeof studyPacket>
export function buildProcessProvenance(item: Work, edition = 0, p = studyPacket(item, edition)) {
  const edge = p.ghost.length + p.broad.length,
    lift = p.fine.length
  return {
    schema: 'atelier.process-provenance/v1',
    artwork_id: item.id,
    medium_preset: p.preset,
    edition,
    source: 'procedural',
    stages: studyStages,
    stroke_count: edge + lift,
    stage_strokes: { paper: 0, wash: 1, edge, lift },
    ai_scope: 'provisional_procedural_study_90pct',
    human_reserved_fraction: 0.1,
    human_layer_id: 'your-marks',
  }
}
function paletteMixes(colors: Work['palette']) {
  const n = colors.length
  const pairs: [number, number, string][] = [
    [0, n - 1, 'ground_x_ink'],
    [0, 1, 'ground_x_midtone'],
    [1, n >= 4 ? n - 2 : n - 1, 'midtone_x_accent'],
  ]
  return pairs.map(([i, j, role]) => {
    const from = colors[i],
      to = colors[j],
      a = from.hex,
      b = to.hex
    return {
      role,
      from,
      to,
      km_25: mix(a, b, 0.25),
      km_50: mix(a, b, 0.5),
      km_75: mix(a, b, 0.75),
      srgb_50_naive: srgbLinearMix(a, b),
    }
  })
}
export function buildTactilityProfile(item: Work) {
  const {
    id,
    title,
    artist,
    artist_years,
    year,
    collection,
    physical_medium: { medium_preset, support, pigment_and_binder, tactile_signature },
  } = item
  const { label_zh, label_en, anti_photo_rule_zh, anti_photo_rule_en, ...p } = presets[medium_preset]
  const seed = seedFromId(id),
    stroke = studyStroke(item, seed)
  return {
    id,
    title,
    artist,
    artist_years,
    year,
    collection,
    medium_preset,
    preset_label: { zh: label_zh, en: label_en },
    physical_medium: { zh: { support, pigment_and_binder, tactile_signature }, en: item.en.physical_medium },
    algorithm_parameters: p,
    kubelka_munk_mixes: paletteMixes(item.palette),
    simulation_telemetry: {
      capillary_diffusion: capillary(presets[medium_preset], 20, 10, seed).stats,
      bristle_feibai: stroke.stats,
      impasto_raking_light: relief(presets[medium_preset], 24, seed, stroke.motion).stats,
    },
    anti_photorealism_rule: { zh: anti_photo_rule_zh, en: anti_photo_rule_en },
    credit_line: `${artist} (${artist_years}), ${title} (${year}). ${collection}. ${item.rights.status}.`,
  }
}
// Keep decimal-valued parameters distinct from integer dimensions in text exports.
export function profileJSON(item: Work) {
  return JSON.stringify(buildTactilityProfile(item), null, 2).replace(
    /^(\s+)(?:(?!"(?:grid_size|steps|bristle_count|samples)")("[^"]+": ))?(\d+)(,?)$/gm,
    '$1$2$3.0$4',
  )
}
export function formatTactileCSS(item: Work) {
  const key = item.physical_medium.medium_preset,
    p = presets[key],
    ground = item.palette[0].hex,
    ink = item.palette.at(-1)!.hex
  const seed = (seedFromId(item.id) % 97) + 1
  const grain = `<svg xmlns='http://www.w3.org/2000/svg' width='220' height='220'><filter id='g'><feTurbulence type='fractalNoise' baseFrequency='${p.svg_turbulence_freq}' numOctaves='3' seed='${seed}' stitchTiles='stitch'/><feColorMatrix type='saturate' values='0'/></filter><rect width='100%' height='100%' filter='url(#g)' opacity='${p.svg_grain_opacity.toFixed(2)}'/></svg>`
  const uri =
    'data:image/svg+xml;utf8,' +
    grain.replace(/[^a-zA-Z0-9_.~,:;=/()-]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase())
  return `/* atelier Physical Media & Tactile Surface — ${item.artist} (${item.artist_years}), ${item.title} (${item.year}) */
/* Medium Preset: ${key} (${p.label_en}) */
/* Anti-Photorealism Rule: ${p.anti_photo_rule_en} */
:root {
  --atelier-tactile-preset: '${key}';
  --atelier-km-ground: ${ground};
  --atelier-km-wash-25: ${mix(ground, ink, 0.25)}; /* Kubelka-Munk 25% subtractive mix */
  --atelier-km-wash-50: ${mix(ground, ink, 0.5)}; /* Kubelka-Munk 50% subtractive mix */
  --atelier-km-wash-75: ${mix(ground, ink, 0.75)}; /* Kubelka-Munk 75% subtractive mix */
  --atelier-km-ink: ${ink};
  --atelier-tooth-grain: url("${uri}");
  --atelier-absorbency: ${p.absorbency};
  --atelier-drying-rate: ${p.drying_rate};
  --atelier-seepage-rate: ${p.seepage_rate};
  --atelier-charcoal-bloom: ${p.charcoal_bloom};
  --atelier-edge-roughness: ${p.edge_roughness};
  --atelier-feibai-threshold: ${p.feibai_threshold};
  --atelier-impasto-height: ${p.impasto_height};
}

.atelier-tactile-surface {
  background-color: var(--atelier-km-ground);
  background-image: var(--atelier-tooth-grain);
  background-repeat: repeat;
  background-size: 220px 220px;
  color: var(--atelier-km-ink);
}`
}
