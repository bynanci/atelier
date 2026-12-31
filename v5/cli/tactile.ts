import assert from 'node:assert/strict'
import { parseArgs } from 'node:util'
import chronicle from '../core/chronicle.js'
import { canon, reference } from '../core/files.js'
import { mix } from '../core/engine.js'
import {
  MEDIUM_PRESETS as presets,
  channels,
  srgbLinearMix,
  capillary,
  bristles,
  relief,
  gesture,
  kinematics,
  kuwahara,
} from './physics.js'
import {
  materialBrief,
  formatTactileCSS,
  profileJSON,
  buildProcessProvenance,
  studyStages,
  type Work,
} from './study.js'
import { exportFrames, maxInkMask, readLog, studyLog } from './frames.js'
import { formatMarkdown, formatSVG, formatStages, stagesJSON } from './tactile-format.js'

const help = `Atelier tactile painting
  --id WORK [--format markdown|css|svg|json|brief|stages|provenance|chronicle]
            [--edition 0..9999] [--stage 1..4] [--lang zh|en|both]
  --id WORK | --chronicle LOG   --export-frames NEW_DIR [--every 1..10000]
  --mix HEX_A HEX_B [--ratio 0.5]
  --list-presets
  --self-test

Use a single SVG stage with --stage. A chronicle records the original stroke
samples. Frame export includes the last stroke even when skipping by stride.`

function selfTest() {
  const a = '#1B3A8A',
    b = '#E8C547',
    green = mix(a, b),
    grey = srgbLinearMix(a, b)
  const isGreen = (c: string) => {
    const [r, g, b] = channels(c)
    return g > r && g > b
  }
  assert(isGreen(green) && !isGreen(grey))
  assert.equal(mix(a, b, 0), a)
  assert.equal(mix(a, b, 1), b)
  const raw = presets.raw_xuan_ink,
    litho = presets.lithograph_laid_paper,
    plaster = presets.plaster_bas_relief
  const xuan = capillary(raw, 20, 10, 42).stats
  assert(xuan.mass_conservation_ratio >= 0.9 && xuan.mass_conservation_ratio <= 1.05)
  assert(xuan.water_spread_ratio > capillary(litho, 20, 10, 42).stats.water_spread_ratio)
  assert(
    bristles(litho, 9, 28, 42).stats.feibai_skip_ratio > bristles(plaster, 9, 28, 42).stats.feibai_skip_ratio,
  )
  const contrast = (p: typeof raw) =>
    relief(p, 20, 17, kinematics(gesture(17, p.tooth_pattern), 20, 17)).stats.raking_contrast
  assert(contrast(plaster) > 5 * contrast(raw))
  const noisy = Array.from({ length: 12 }, (_, y) =>
    Array.from({ length: 12 }, (_, x) => (x < 6 ? 0.15 + ((x + y) % 2) * 0.08 : 0.85 - ((x + y) % 2) * 0.08)),
  )
  const smooth = kuwahara(noisy)[6]
  const variance = (row: number[]) => {
    const sample = row.slice(1, 5),
      avg = sample.reduce((s, x) => s + x) / 4
    return sample.reduce((s, x) => s + (x - avg) ** 2, 0) / 4
  }
  assert(variance(smooth) < variance(noisy[6]) && smooth[7] - smooth[4] > 0.55)
  const entries: Work[] = canon()
  assert.equal(entries.length, 48)
  const directions = JSON.parse(reference('material-directions.json'))
  const keys = Object.keys(presets)
  assert.deepEqual(new Set(Object.keys(directions.presets)), new Set(keys))
  assert.deepEqual(new Set(Object.keys(directions.cues)), new Set([...keys, 'other']))
  assert(Object.keys(directions.works).every((id) => entries.some((w) => w.id === id)))
  for (const kind of ['presets', 'works'])
    for (const card of Object.values<Record<string, string[]>>(directions[kind])) {
      for (const code of ['zh', 'en']) assert(card[code].length === 4 && card[code].every((s) => s.trim()))
    }
  const seen = new Set<string>()
  for (const item of entries) {
    seen.add(JSON.parse(profileJSON(item)).medium_preset)
    const css = formatTactileCSS(item),
      svg = formatSVG(item),
      md = formatMarkdown(item)
    assert(css.includes('--atelier-tooth-grain:') && css.includes('data:image/svg+xml'), item.id)
    assert(
      svg.startsWith('<svg ') &&
        svg.includes('paper-tooth') &&
        svg.includes('bristle-kinematics') &&
        svg.includes('<g id="your-marks"/>'),
      item.id,
    )
    assert(md.includes('Kubelka') && md.includes('Anti-Photorealism'), item.id)
  }
  const cross = [1, 1, 120, 7, 7, 120, 7, 1, 120, 1, 7, 120]
  assert.equal(maxInkMask([cross, cross], 9, 9, 1.5)[40], 120)
  assert.deepEqual(
    formatStages(entries[0]).frames.map((row) => row.stage),
    studyStages,
  )
  assert.deepEqual(seen, new Set(keys))
  console.log(
    `OK: tactile_paint self-test passed (Kubelka-Munk ${a}+${b} -> ${green} vs sRGB ${grey}; capillary, curved bristles, max coverage, relief, Kuwahara, four stages and all ${entries.length} works across ${seen.size} presets OK).`,
  )
}
function integer(text: string | undefined, defaultValue: number, flag: string) {
  if (text === undefined) return defaultValue
  if (!/^[+-]?\d+$/.test(text.trim()) || !Number.isSafeInteger(Number(text)))
    throw Error(flag + ' needs an integer')
  return Number(text)
}
function options(args: string[]) {
  const { values: o, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      id: { type: 'string' },
      format: { type: 'string', default: 'markdown' },
      lang: { type: 'string', default: 'both' },
      'list-presets': { type: 'boolean' },
      'self-test': { type: 'boolean' },
      mix: { type: 'string' },
      ratio: { type: 'string', default: '0.5' },
      stage: { type: 'string' },
      edition: { type: 'string' },
      'export-frames': { type: 'string' },
      chronicle: { type: 'string' },
      every: { type: 'string' },
    },
  })
  if (positionals.length !== (o.mix === undefined ? 0 : 1))
    throw Error('Use --mix HEX_A HEX_B or supply a single --id')
  const lang = o.lang
  if (lang !== 'en' && lang !== 'zh' && lang !== 'both') throw Error('Use --lang zh, en or both')
  const format = o.format,
    dir = o['export-frames'],
    other = o.mix || o['self-test'] || o['list-presets']
  const ratio = Number(o.ratio),
    edition = integer(o.edition, 0, '--edition'),
    stage = integer(o.stage, 4, '--stage'),
    every = integer(o.every, 1, '--every')
  if (!Number.isFinite(ratio) || !o.ratio.trim()) throw Error('--ratio needs a finite number')
  if (!['markdown', 'css', 'svg', 'json', 'brief', 'stages', 'provenance', 'chronicle'].includes(format))
    throw Error('Invalid --format')
  if (dir !== undefined) {
    if (
      !dir ||
      !!o.id === !!o.chronicle ||
      other ||
      o.stage !== undefined ||
      !['markdown', 'chronicle'].includes(format)
    )
      throw Error('--export-frames needs exactly one --id or --chronicle and no other output mode')
  } else if (o.chronicle !== undefined || o.every !== undefined)
    throw Error('--chronicle and --every need --export-frames')
  else if (format === 'chronicle' && (!o.id || other))
    throw Error('--format chronicle needs a single study with --id')
  if (o.stage !== undefined && (format !== 'svg' || stage < 1 || stage > 4))
    throw Error('--stage needs --format svg and an integer from 1 to 4')
  if (
    o.edition !== undefined &&
    ((!dir && !['svg', 'stages', 'provenance', 'chronicle'].includes(format)) ||
      edition < 0 ||
      edition > 9999)
  )
    throw Error('--edition needs --format svg, stages, provenance or chronicle and an integer from 0 to 9999')
  if ((o.edition !== undefined || o.stage !== undefined) && (!o.id || other))
    throw Error('--stage and --edition apply only to a study with --id')
  return { o, lang, format, edition, stage, every, ratio, dir, second: positionals[0] } as const
}
export async function main(args: string[]): Promise<number> {
  try {
    if (args.includes('--help') || args.includes('-h')) {
      console.log(help)
      return 0
    }
    const { o, lang, format, edition, stage, every, ratio, dir, second } = options(args)
    if (o['self-test']) {
      selfTest()
      return 0
    }
    if (o['list-presets']) {
      for (const [key, p] of Object.entries(presets))
        console.log(`${key.padEnd(24)} | ${p.label_zh} | ${p.label_en}`)
      return 0
    }
    if (o.mix) {
      const a = o.mix.toUpperCase(),
        b = second.toUpperCase()
      const json = JSON.stringify(
        {
          hex_a: a,
          hex_b: b,
          weight_b: ratio,
          kubelka_munk_hex:
            ratio <= 0
              ? a
              : ratio >= 1
                ? b
                : mix(a.startsWith('#') ? a : '#' + a, b.startsWith('#') ? b : '#' + b, ratio),
          srgb_naive_hex: srgbLinearMix(a, b, ratio),
        },
        null,
        2,
      )
      console.log(json.replace(/"weight_b": (-?\d+),/, '"weight_b": $1.0,'))
      return 0
    }
    if (!o.id && !o.chronicle)
      throw Error('pass --id <artwork_id>, --mix <HEX_A> <HEX_B>, --list-presets, or --self-test.')
    const item: Work | undefined = o.id ? canon().find((w) => w.id === o.id) : undefined
    if (dir) {
      if (!item && !o.chronicle) throw Error('Unknown study')
      const log = o.chronicle
        ? await readLog(o.chronicle)
        : await chronicle.deserialize(await studyLog(item!, edition))
      const report = exportFrames(log, dir, every)
      console.log(`${report.frames.length} PNG frames, SHA-256 records in frames.json`)
      return 0
    }
    if (!item) {
      console.error(`ERROR: Artwork ID '${o.id}' not found in references/canon.json.`)
      return 1
    }
    switch (format) {
      case 'brief':
        for (const code of ['zh', 'en'])
          if (lang === 'both' || lang === code)
            console.log(materialBrief(item.physical_medium.medium_preset, code, item.id))
        break
      case 'json':
        console.log(profileJSON(item))
        break
      case 'css':
        console.log(formatTactileCSS(item))
        break
      case 'svg':
        console.log(formatSVG(item, stage, edition, lang))
        break
      case 'stages':
        console.log(stagesJSON(item, edition, lang))
        break
      case 'chronicle':
        process.stdout.write(await studyLog(item, edition))
        break
      case 'provenance':
        console.log(JSON.stringify(buildProcessProvenance(item, edition), null, 2))
        break
      default:
        console.log(formatMarkdown(item, lang))
    }
    return 0
  } catch (error) {
    console.error('ERROR:', error instanceof Error ? error.message : String(error))
    return 2
  }
}
