/** Local multimodal transfer through the 48-work canon. */
import { readFileSync, writeFileSync } from "node:fs"
import { parseArgs } from "node:util"
import { canon } from "../core/files.js"
import { MEDIUM_PRESETS } from "./physics.js"
import { decodeImage, decodeWav, decodeVideoFrames, type Frame } from "./media-codecs.js"
import { analyzeImage, analyzeAudio, analyzeVideo, matchMaster, type Media } from "./media-analysis.js"
import { transfer, type Transfer } from "./media-render.js"
import type { Work } from "./media-style.js"

export { transfer }

export function extractMarks(svg: string): string | null {
  const open = /<g\b[^>]*\bid=(["'])your-marks\1[^>]*?(\/)?>/i.exec(svg)
  if (!open) return null
  if (open[2]) return open[0]
  // A literal slice preserves whitespace, attribute order and nested groups.
  const groups = /<(\/?)g\b[^>]*?(\/)?>/gi
  groups.lastIndex = open.index + open[0].length
  let depth = 1
  for (let tag; (tag = groups.exec(svg));) {
    if (tag[1]) {
      if (--depth === 0) return svg.slice(open.index, groups.lastIndex)
    } else if (!tag[2]) depth++
  }
  throw Error('Unclosed <g id="your-marks"> group in existing_marks_svg')
}

export function formatSvg(result: Transfer, work: Work, existing?: string) {
  const { width: w, height: h } = result
  const title = `${work.artist} — ${work.title} (${work.year}) · ${result.media_kind} transfer`
    .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#x27;")
  const marks = existing ? extractMarks(existing) ?? `<g id="your-marks">${existing}</g>` : '<g id="your-marks"/>'
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img">`,
    `<title>${title}</title>`,
    `<g id="transferred-art"><image width="${w}" height="${h}" href="data:image/png;base64,${result.png.toString("base64")}"/></g>`,
    marks,
    "</svg>",
  ].join("\n")
}

export function formatMarkdown(result: Transfer, work: Work, lang = "both") {
  const { style: st } = result, p = MEDIUM_PRESETS[st.preset]
  const credit = `${work.artist} (${work.artist_years}), ${work.title} (${work.year})`
  const code = (value: number | string) => "`" + value + "`"
  const rates = (["drying_rate", "seepage_rate", "charcoal_bloom", "edge_roughness"] as const)
    .map(k => k + "=" + code(p[k])).join(", ")
  const lines = [
    `### Multimodal Art Transfer — ${credit}`,
    `- **Input Modality**: ${code(result.media_kind)} · **Brushwork Grammar**: ${code(st.grammar)} (${st.stroke_style.label_zh} / ${st.stroke_style.label_en})`,
    `- **Physical Medium**: ${code(st.preset)} — ${rates}`,
    `- **Palette Swatches**: ${st.palette.swatches.map(code).join(", ")}`,
  ]
  if (lang !== "en") lines.push(`- **物理原則 (zh-TW)**: ${p.anti_photo_rule_zh}`)
  if (lang !== "zh") lines.push(`- **Tactile Rule (en)**: ${p.anti_photo_rule_en}`)
  lines.push(`- **Credit Line**: ${credit}. ${work.collection}. ${work.rights.status}.`)
  return lines.join("\n")
}

export function formatJson(result: Transfer, work: Work) {
  const { id, artist, title } = work, { media_kind, width, height, sha256, media_stats: stats } = result
  const { grammar, preset, palette } = result.style
  const payload = { id, artist, title, media_kind, grammar, preset, width, height, sha256, stats, palette }
  // v4 writes float stats (including -0.0) but integer dimensions.
  const floats: Record<string, number> = { ...stats, mean_luma: palette.mean_luma, color_span: palette.color_span }
  return JSON.stringify(payload, null, 2).replace(/^(    "([a-z_]+)": )(-?\d+)(,?)$/gm,
    (line, prefix, name, value, comma) => Object.hasOwn(floats, name)
      ? prefix + (Object.is(floats[name], -0) ? "-0" : value) + ".0" + comma : line)
}

export function syntheticMedia() {
  const w = 64, h = 68, frames: Frame[] = []
  for (let f = 0; f < 4; f++) {
    const data = new Uint8Array(w * h * 3), sx = 18 + f * 9
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const color = (x - sx) ** 2 + (y - 18) ** 2 < 49 ? [212, 92, 58] : y < 26 ? [228, 220, 204]
        : y < 44 + Math.trunc(8 * Math.sin(x * 0.14)) ? [52, 66, 88] : [34, 78, 122]
      data.set(color, (y * w + x) * 3)
    }
    frames.push([data, w, h])
  }
  const samples = Float64Array.from({ length: 8000 }, (_, i) => {
    const t = i / 8000
    return t < 0.35 ? 0.75 * Math.sin(2 * Math.PI * 120 * t) : t < 0.55 ? 0 : 0.65 * Math.sin(2 * Math.PI * 2400 * t)
  })
  return [analyzeImage(...frames[0]), analyzeVideo(frames), analyzeAudio(samples, 8000)] as const
}

function selfTest(works: Work[]) {
  const [image, video, audio] = syntheticMedia()
  const artists = ["xu-wei-miscellaneous-flowers-1575", "van-gogh-almond-blossom-1890", "hokusai-great-wave-1831",
    "kathe-kollwitz-self-portrait-1915", "huang-tu-shui-water-buffalo-1930"].map(id => works.find(w => w.id === id)!)
  const results = artists.map(work => transfer(image, work, 96, 104))
  if (new Set(results.map(r => r.sha256)).size !== 5) throw Error("Masters must produce distinct transferred PNGs")
  for (const [i, r] of results.entries()) {
    if (r.png.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a" || !formatSvg(r, artists[i]).includes('<g id="your-marks"/>'))
      throw Error("Invalid transfer output")
    if (/8k|masterpiece|photorealistic|hyperrealistic|in the style of/i.test(formatMarkdown(r, artists[i])))
      throw Error("Invalid transfer note")
  }
  const digests = [image, video, audio].map(m => transfer(m, artists[0], 96, 104).sha256)
  if (new Set(digests).size !== 3 || audio.ma_ratio <= 0.1 || video.stats.motion_energy <= 0) throw Error("Media test failed")
  const marks = '<g id="your-marks" data-owner="human">\n<g id="sub-note"><polyline points="40,12 43,15 41,19"/></g>\n</g>'
  const first = formatSvg(results[0], artists[0], marks), second = formatSvg(results[1], artists[1], first)
  if (extractMarks(first) !== marks || extractMarks(second) !== marks) throw Error("Hand layer changed")
  for (const [w, h] of [[150, 100], [100, 150]]) {
    const m = analyzeImage(Buffer.alloc(w * h * 3, Buffer.from([180, 160, 140])), w, h)
    const result = transfer(m, artists[1])
    if (Math.abs(m.cols / m.rows - w / h) >= 0.03 || Math.abs(result.width / result.height - w / h) >= 0.03)
      throw Error("Invalid output aspect ratio")
  }
  console.log(`OK: media_transfer.py self-test passed (5 distinct masters, 3 modalities, adaptive 3:2 & 2:3 aspect & SVG your-marks round-trip OK, Ma=${audio.ma_ratio.toFixed(2)}, motion=${video.stats.motion_energy.toFixed(2)}).`)
  return 0
}

const help = `Usage: media_transfer [--image FILE | --audio FILE | --video-frames PATH] [options]
  --image FILE          Local PNG/PPM/PGM or JPEG/WebP with optional Pillow
  --audio FILE          Local PCM WAV
  --video-frames PATH   Ordered directory of frames or JSON descriptor
  --artist ID           Canon artwork ID or auto (default)
  --format FORMAT       png, svg, json (default), markdown
  --output FILE         Output path (required for png)
  --preserve-marks SVG  Preserve the original your-marks group verbatim
  --width N --height N  Output dimensions (omit either to preserve aspect)
  --edition N           Variation number (default 0)
  --lang LANG           zh, en, both (default)
  --self-test           Exercise all three input modalities`

function options(args: string[]) {
  const text = { type: "string" } as const
  const normalized: string[] = []
  for (let i = 0; i < args.length; i++) {
    if (/^--(width|height|edition)$/.test(args[i]) && /^-\d+$/.test(args[i + 1])) normalized.push(args[i] + "=" + args[++i])
    else normalized.push(args[i])
  }
  const { values } = parseArgs({ args: normalized, options: {
    image: text, audio: text, "video-frames": text, output: text, artist: text, "preserve-marks": text,
    format: text, width: text, height: text, edition: text, lang: text,
    "self-test": { type: "boolean" }, help: { type: "boolean", short: "h" },
  } })
  const integer = (key: "width" | "height" | "edition") => {
    const s = values[key]
    if (s === undefined) return
    if (!/^[+-]?\d+$/.test(s) || !Number.isSafeInteger(Number(s))) throw Error(`argument --${key}: invalid int value: '${s}'`)
    return Number(s)
  }
  const sources = [values.image, values.audio, values["video-frames"]].filter(x => x !== undefined)
  if (sources.length > 1) throw Error("Choose one of --image, --audio or --video-frames")
  const format = values.format ?? "json", lang = values.lang ?? "both"
  if (!["png", "svg", "json", "markdown"].includes(format)) throw Error("Invalid --format")
  if (!["zh", "en", "both"].includes(lang)) throw Error("Invalid --lang")
  if (!values.help && !values["self-test"]) {
    if (!sources.length) throw Error("Provide --image, --audio, --video-frames, or --self-test")
    if (format === "png" && !values.output) throw Error("--output is required for --format png")
  }
  return { ...values, format, lang, width: integer("width"), height: integer("height"), edition: integer("edition") ?? 0 }
}

export async function main(args: string[]): Promise<number> {
  let opts
  try {
    opts = options(args)
  } catch (err) {
    console.error("media_transfer: error:", err instanceof Error ? err.message : err)
    return 2
  }
  if (opts.help) { console.log(help); return 0 }
  const works: Work[] = canon()
  if (opts["self-test"]) return selfTest(works)
  const media: Media = opts.image ? analyzeImage(...decodeImage(opts.image)) : opts.audio
    ? analyzeAudio(...decodeWav(opts.audio)) : analyzeVideo(decodeVideoFrames(opts["video-frames"]!))
  const artist = opts.artist ?? "auto"
  const work = artist === "auto" ? works.find(w => w.id === matchMaster(media)) ?? works[0] : works.find(w => w.id === artist)
  if (!work) {
    console.error(`ERROR: Unknown artist ID '${artist}'`)
    return 1
  }
  const result = transfer(media, work, opts.width, opts.height, opts.edition)
  if (opts.format === "png") {
    writeFileSync(opts.output!, result.png)
    console.log(`Wrote ${opts.output} (${result.png.length} bytes, sha256=${result.sha256.slice(0, 16)}...)`)
    return 0
  }
  const marks = opts["preserve-marks"]
  const output = opts.format === "svg" ? formatSvg(result, work, marks ? readFileSync(marks, "utf8") : undefined)
    : opts.format === "markdown" ? formatMarkdown(result, work, opts.lang) : formatJson(result, work)
  if (opts.output) writeFileSync(opts.output, output, "utf8")
  else console.log(output)
  return 0
}
