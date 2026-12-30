import { crc32 } from '../core/zip.js'
import { compress } from '../core/zlib.js'
import { studyMask } from './frames.js'
import { MEDIUM_PRESETS } from './physics.js'
import {
  buildTactilityProfile,
  studyPacket,
  studyStages,
  buildProcessProvenance,
  type StudyPacket,
  type Work,
} from './study.js'

function alphaImage(mask: Uint8Array, w: number, h: number, color: string) {
  function chunk(name: string, data: Uint8Array) {
    const out = Buffer.alloc(12 + data.length)
    out.writeUInt32BE(data.length)
    out.write(name, 4, 'ascii')
    out.set(data, 8)
    out.writeUInt32BE(crc32(out.subarray(4, -4)), out.length - 4)
    return out
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(w)
  header.writeUInt32BE(h, 4)
  header.set([8, 3], 8)
  const rows = Buffer.alloc(h * (w + 1))
  for (let y = 0; y < h; y++) rows.set(mask.subarray(y * w, (y + 1) * w), y * (w + 1) + 1)
  const palette = Buffer.alloc(768, Buffer.from(color.slice(1), 'hex'))
  const png = Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', header),
    chunk('PLTE', palette),
    chunk(
      'tRNS',
      Uint8Array.from({ length: 256 }, (_, i) => i),
    ),
    chunk('IDAT', compress(rows)),
    chunk('IEND', new Uint8Array()),
  ])
  return 'data:image/png;base64,' + png.toString('base64')
}
function studyLayers(p: StudyPacket) {
  const [w, h] = p.size,
    [paper, wash, ink, accent] = p.colors,
    [cx, cy, rx, ry] = p.washBox
  const image = alphaImage(Uint8Array.from(p.wash), p.field, p.field, wash)
  const layers = [
    `<rect width="${w}" height="${h}" fill="${paper}"/><rect width="${w}" height="${h}" filter="url(#paper-tooth)" opacity="${p.grain}"/>`,
    `<image x="${cx - rx}" y="${cy - ry}" width="${2 * rx}" height="${2 * ry}" preserveAspectRatio="none" href="${image}"/>`,
  ]
  for (const name of ['broad', 'fine'] as const) {
    const uri = alphaImage(studyMask(p, name), w, h, name === 'broad' ? ink : accent)
    const blend = name === 'fine' && p.glaze >= 100 ? ' style="mix-blend-mode:multiply"' : ''
    layers.push(`<image width="${w}" height="${h}"${blend} href="${uri}"/>`)
  }
  return layers
}
function escape(text: string) {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#x27;')
}
type Language = 'zh' | 'en' | 'both'
function svg(item: Work, p: StudyPacket, layers: string[], stage: number, lang: 'zh' | 'en') {
  if (!Number.isInteger(stage) || stage < 1 || stage > 4) throw Error('Use a study stage from 1 to 4')
  const [w, h] = p.size,
    title = escape(`${item.artist} — ${item.title} (${item.year}) · ${p.preset}`),
    desc = escape(p.notes[lang][stage - 1])
  const freq = MEDIUM_PRESETS[p.preset].svg_turbulence_freq
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img">`,
    `<title>${title}</title><desc>${desc}</desc>`,
    `<defs><filter id="paper-tooth"><feTurbulence type="fractalNoise" baseFrequency="${freq}" numOctaves="3" seed="${(p.seed % 97) + 1}"/><feColorMatrix type="saturate" values="0"/></filter>`,
    `<clipPath id="reserve"><rect width="${Math.floor((w * 9) / 10)}" height="${h}"/></clipPath></defs>`,
    `<g id="paper">${layers[0]}</g>`,
    '<g id="bristle-kinematics" clip-path="url(#reserve)">',
    ...studyStages.slice(1, stage).map((name, i) => `<g id="${name}">${layers[i + 1]}</g>`),
    '</g>',
    '<g id="your-marks"/>',
    '</svg>',
  ].join('\n')
}
export function formatSVG(item: Work, stage = 4, edition = 0, lang: Language = 'zh') {
  const p = studyPacket(item, edition)
  return svg(item, p, studyLayers(p), stage, lang === 'both' ? 'zh' : lang)
}
export function formatStages(item: Work, edition = 0, lang: Language = 'both') {
  const p = studyPacket(item, edition),
    layers = studyLayers(p)
  const langs: ('zh' | 'en')[] = lang === 'both' ? ['zh', 'en'] : [lang]
  return {
    id: item.id,
    edition,
    source: 'procedural',
    reserved_right: 0.1,
    process_provenance: buildProcessProvenance(item, edition, p),
    frames: studyStages.map((stage, i) => ({
      step: i + 1,
      stage,
      note: Object.fromEntries(langs.map((code) => [code, p.notes[code][i]])),
      svg: svg(item, p, layers, i + 1, langs[0]),
    })),
  }
}
// Single-line JSON used by the cumulative SVG export keeps spaces between tokens.
export function stagesJSON(item: Work, edition: number, lang: Language) {
  return JSON.stringify(formatStages(item, edition, lang)).replace(/"(?:[^"\\]|\\.)*"|[:,]/g, (token) =>
    token.length === 1 ? token + ' ' : token,
  )
}
const decimal = (x: number) => (Number.isInteger(x) ? x.toFixed(1) : String(x))
export function formatMarkdown(item: Work, lang: Language = 'both') {
  const t = buildTactilityProfile(item),
    p = t.algorithm_parameters,
    s = t.simulation_telemetry
  const { zh, en } = t.physical_medium
  const lines = [
    `### Physical Media & Painting Tactility — ${item.title} (${item.artist}, ${item.year})`,
    `- **Medium Preset**: \`${t.medium_preset}\` — ${t.preset_label.zh} / ${t.preset_label.en}`,
  ]
  if (lang !== 'en')
    lines.push(
      '#### 物理媒材與手繪觸感 (zh-TW)',
      `- **載體與底紋 (Support)**: ${zh.support}`,
      `- **顏料與介質 (Pigment & Binder)**: ${zh.pigment_and_binder}`,
      `- **手繪觸感特徵 (Tactile Signature)**: ${zh.tactile_signature}`,
      `- **反過度寫實原則**: ${t.anti_photorealism_rule.zh}`,
    )
  if (lang !== 'zh')
    lines.push(
      '#### Physical Media & Hand-Painted Tactility (en)',
      `- **Support & Tooth**: ${en.support}`,
      `- **Pigment & Binder**: ${en.pigment_and_binder}`,
      `- **Tactile Signature**: ${en.tactile_signature}`,
      `- **Anti-Photorealism Rule**: ${t.anti_photorealism_rule.en}`,
    )
  lines.push('#### Subtractive Pigment Mixing (Kubelka–Munk `K/S` vs. Naive sRGB)')
  for (const m of t.kubelka_munk_mixes)
    lines.push(
      `- **${m.from.name} (\`${m.from.hex}\`) × ${m.to.name} (\`${m.to.hex}\`)**: KM 25% \`${m.km_25}\` · KM 50% \`${m.km_50}\` · KM 75% \`${m.km_75}\` *(naive sRGB 50%: \`${m.srgb_50_naive}\`)*`,
    )
  lines.push(
    '#### Procedural Painting Algorithm Parameters & Telemetry',
    `- **Support, Drying & Seepage Physics**: pattern=\`${p.tooth_pattern}\`, absorbency=\`${p.absorbency}\`, drying_rate=\`${p.drying_rate}\`, seepage_rate=\`${p.seepage_rate}\`, bleed=\`${p.capillary_bleed}\`, granulation=\`${p.pigment_granulation}\` → simulated spread=\`${decimal(s.capillary_diffusion.water_spread_ratio)}x\`, edge_granulation=\`${decimal(s.capillary_diffusion.edge_granulation_index)}\``,
    `- **Bristle Kinematics, Taper & Overshoot**: threshold=\`${p.feibai_threshold}\`, taper=\`${p.entry_taper}/${p.exit_taper}\`, corner_overshoot=\`${p.corner_overshoot}\`, charcoal_bloom=\`${p.charcoal_bloom}\`, edge_roughness=\`${p.edge_roughness}\`, layer_glaze=\`${p.layer_glaze}\` → simulated dry-skip ratio=\`${decimal(s.bristle_feibai.feibai_skip_ratio)}\`, max_overshoot=\`${decimal(s.bristle_feibai.max_overshoot)}\``,
    `- **Impasto / Relief Heightfield**: height=\`${p.impasto_height}\`, raking_light=\`[${p.raking_light_deg.map(decimal).join(', ')}]°\`, binder_specular=\`${decimal(p.binder_specular)}\` → raking_contrast=\`${decimal(s.impasto_raking_light.raking_contrast)}\``,
    `- **Edge Economy & Bare Ground**: edge_softness_ratio=\`${p.edge_softness_ratio}\`, bare_ground_target=\`${p.bare_ground_target}\``,
    `- **Credit Line**: ${t.credit_line}`,
  )
  return lines.join('\n')
}
