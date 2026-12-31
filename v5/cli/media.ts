/** Local multimodal transfer through the 48-work canon. */
import { writeFileSync } from "node:fs"
import { parseArgs } from "node:util"
import { canon } from "../core/files.js"
import { MEDIUM_PRESETS } from "./physics.js"
import { decodeImage, decodeWav, decodeVideoFrames, readMediaFile, type Frame } from "./media-codecs.js"
import { analyzeImage, analyzeAudio, analyzeLegacyAudio, analyzeVideo, matchMaster, type Media } from "./media-analysis.js"
import { transfer, type Transfer } from "./media-render.js"
import type { Work } from "./media-style.js"

export { transfer }

const shapes = new Set("g path polyline polygon line circle ellipse rect text tspan title desc".split(" "))
const geometry = new Set(("d points x y dx dy x1 x2 y1 y2 r rx ry cx cy width height transform " +
  "opacity stroke-linecap stroke-linejoin stroke-width stroke-miterlimit stroke-dasharray stroke-dashoffset " +
  "stroke-opacity fill-opacity fill-rule vector-effect font-size font-weight text-anchor").split(" "))
// Only the discarded background may contain the embedded PNG and paper filter
// produced by prior Atelier exports. They never enter a hand layer.
const background = new Set("svg image defs filter feTurbulence feColorMatrix clipPath".split(" "))
const settings = new Set("viewBox role preserveAspectRatio type baseFrequency numOctaves seed values".split(" "))
function unsafe(): never {
  throw Error("Invalid or unsupported SVG marks. Use passive vector shapes and inline presentation attributes.")
}
function safeAttribute(tag: string, key: string, value: string, outside: boolean) {
  if (key === "id") return /^[^&\s]+$/.test(value)
  if (/^(?:data|aria)-[\w-]+$/.test(key)) return !/&(?!(?:amp|lt|gt|apos|quot|#x27);)/.test(value)
  if (key === "fill" || key === "stroke" || key === "color")
    return /^(?:#[a-f0-9]{3,8}|[a-z]+|(?:rgba?|hsla?)\([0-9.,% +\/-]+\))$/i.test(value.trim())
  if (geometry.has(key) || (outside && settings.has(key)))
    return /^[a-zA-Z0-9.,+%() \t\r\n-]*$/.test(value) && !/url\s*\(/i.test(value)
  if (!outside) return false
  if (tag === "svg" && key === "xmlns") return value === "http://www.w3.org/2000/svg"
  if (tag === "image" && key === "href") return /^data:image\/png;base64,[a-zA-Z0-9+/]+={0,2}$/.test(value)
  return (key === "style" && value === "mix-blend-mode:multiply") ||
    (key === "filter" && value === "url(#paper-tooth)") || (key === "clip-path" && value === "url(#reserve)")
}

// Recognize a small, passive XML subset. Every token must start at the cursor,
// including in discarded layers. No DTDs, processing instructions or namespaces
// in the preserved bytes. Never normalize or serialize the user's coordinates.
export function extractMarks(svg: string): string | null {
  if (/[\0-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/.test(svg)) unsafe()
  const open = /<([A-Za-z][a-zA-Z0-9]*)/y
  const attribute = /[ \t\n\r]+([A-Za-z][\w.-]*)[ \t\n\r]*=[ \t\n\r]*(?:"([^"<]*)"|'([^'<]*)')/y
  const end = /[ \t\r\n]*(\/?)>/y
  const close = /<\/([A-Za-z][a-zA-Z0-9]*)[ \r\n\t]*>/y
  const stack: string[] = []
  let pos = 0, count = 0, document = false, start = -1, depth = -1, marks: string | null = null
  while (pos < svg.length) {
    if (svg[pos] !== "<") {
      const next = svg.indexOf("<", pos)
      const text = svg.slice(pos, next === -1 ? svg.length : next)
      if (!/^[ \r\t\n]*$/.test(text) && (!["text", "tspan", "title", "desc"].includes(stack.at(-1) ?? "") ||
          text.includes("]]>") || /&(?!(?:amp|lt|gt|apos|quot|#x27);)/.test(text))) unsafe()
      pos += text.length
      continue
    }
    if (svg.startsWith("</", pos)) {
      close.lastIndex = pos
      const match = close.exec(svg)
      if (!match || stack.pop() !== match[1]) unsafe()
      pos = close.lastIndex
      if (stack.length === depth) {
        marks = svg.slice(start, pos)
        depth = -1
      }
      continue
    }
    open.lastIndex = pos
    const match = open.exec(svg)
    if (!match || stack.length >= 128 || ++count > 100_000 || (document && !stack.length)) unsafe()
    const tag = match[1], offset = pos
    if (tag === "svg") {
      if (count !== 1) unsafe()
      document = true
    }
    pos = open.lastIndex
    const attrs = new Map<string, string>()
    for (;;) {
      attribute.lastIndex = pos
      const pair = attribute.exec(svg)
      if (!pair) break
      if (attrs.has(pair[1]) || attrs.size >= 64) unsafe()
      attrs.set(pair[1], pair[2] ?? pair[3])
      pos = attribute.lastIndex
    }
    end.lastIndex = pos
    const finish = end.exec(svg)
    if (!finish) unsafe()
    pos = end.lastIndex
    if (attrs.get("id") === "your-marks") {
      if (tag !== "g" || start !== -1) unsafe()
      start = offset
      depth = stack.length
    }
    const outside = document && depth === -1
    if (!shapes.has(tag) && !(outside && background.has(tag))) unsafe()
    for (const [key, value] of attrs) if (!safeAttribute(tag, key, value, outside)) unsafe()
    if (!finish[1]) stack.push(tag)
    else if (depth === stack.length && start === offset) {
      marks = svg.slice(start, pos)
      depth = -1
    }
  }
  if (stack.length || !count || (document && !marks)) unsafe()
  return marks
}

function prepareMarks(existing?: string) {
  if (existing === undefined) return '<g id="your-marks"/>'
  return extractMarks(existing) ?? `<g id="your-marks">${existing}</g>`
}

export function formatSvg(result: Transfer, work: Work, existing?: string) {
  return composeSvg(result, work, prepareMarks(existing))
}

function composeSvg(result: Transfer, work: Work, marks: string) {
  const { width: w, height: h } = result
  const title = `${work.artist} — ${work.title} (${work.year}) · ${result.media_kind} transfer`
    .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#x27;")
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
  const rate = 16000, length = rate
  const lowTone = Float64Array.from({ length }, (_, i) => 0.4 * Math.sin(2 * Math.PI * 440 * i / rate))
  const highTone = Float64Array.from({ length }, (_, i) => 0.4 * Math.sin(2 * Math.PI * 5200 * i / rate))
  const noise = new Float64Array(length)
  let random = 0x12345678
  for (let i = 0; i < length; i++) {
    random = (Math.imul(random, 1664525) + 1013904223) >>> 0
    noise[i] = ((random >>> 8) / 0xffffff - 0.5) * 0.8
  }
  const pause = lowTone.slice()
  pause.fill(0, 0, Math.floor(length * 0.6))
  const pulses = Float64Array.from({ length }, (_, i) => {
    const frame = Math.floor(i / (length / 32))
    return frame % 8 === 2 ? 0.4 * Math.sin(2 * Math.PI * 900 * i / rate) : 0
  })
  const lowAnalysis = analyzeAudio(lowTone, rate), highAnalysis = analyzeAudio(highTone, rate)
  const noiseAnalysis = analyzeAudio(noise, rate), pauseAnalysis = analyzeAudio(pause, rate)
  const pulseAnalysis = analyzeAudio(pulses, rate)
  const longer = analyzeAudio(Float64Array.from({length: 6 * rate}, (_,i) => pulses[i % rate]), rate)
  if (highAnalysis.centroid <= lowAnalysis.centroid + 0.5 ||
      noiseAnalysis.spectral_flatness <= lowAnalysis.spectral_flatness + 0.2 ||
      Math.abs(pauseAnalysis.ma_ratio - 0.6) > 0.03 ||
      Math.abs(lowAnalysis.spectral_centroid - 440) > 12 || lowAnalysis.onset_rate !== 0 ||
      pulseAnalysis.onset_rate !== 4 || longer.onset_rate !== 4)
    throw Error("STFT audio regression: centroid, flatness, pause or onset separation failed")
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
  console.log(`OK: media_transfer self-test passed (5 distinct masters, 3 modalities, STFT centroid ${lowAnalysis.centroid.toFixed(2)}→${highAnalysis.centroid.toFixed(2)}, flatness ${lowAnalysis.spectral_flatness.toFixed(2)}→${noiseAnalysis.spectral_flatness.toFixed(2)}, pause Ma=${pauseAnalysis.ma_ratio.toFixed(2)}, onset ${pulseAnalysis.onset_rate.toFixed(2)}/s, hand-layer bytes unchanged).`)
  return 0
}

const help = `Usage: media_transfer [--image FILE | --audio FILE | --video-frames PATH] [options]
  --image FILE          Local PNG/PPM/PGM or JPEG/WebP with optional atelier-decode
  --audio FILE          Local PCM WAV (Hann STFT, centroid in Hz and onsets/s)
  --legacy-audio        Reproduce the v5.0.1 nine-frequency WAV renderer
  --video-frames PATH   Ordered directory of frames or JSON descriptor
  --artist ID           Canon artwork ID or auto (default)
  --format FORMAT       png, svg, json (default), markdown
  --output FILE         Output path (required for png)
  --preserve-ma         Keep low-energy paper and silent columns free of all simulated marks
  --preserve-marks SVG  Preserve a passive your-marks group or raw vector shapes verbatim
  Limits                24 MiB per file, 16 MP per image, 64 MiB / 32 MP across up to 12 frames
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
    "preserve-ma": { type: "boolean" }, "legacy-audio": { type: "boolean" }, "self-test": { type: "boolean" }, help: { type: "boolean", short: "h" },
  } })
  const integer = (key: "width" | "height" | "edition") => {
    const s = values[key]
    if (s === undefined) return
    if (!/^[+-]?\d+$/.test(s) || !Number.isSafeInteger(Number(s))) throw Error(`argument --${key}: invalid int value: '${s}'`)
    return Number(s)
  }
  const sources = [values.image, values.audio, values["video-frames"]].filter(x => x !== undefined)
  if (values["legacy-audio"] && !values.audio) throw Error("--legacy-audio requires --audio")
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
  const source = opts["preserve-marks"]
  const marks = prepareMarks(source === undefined ? undefined :
    new TextDecoder("utf-8", { fatal: true }).decode(readMediaFile(source)))
  const media: Media = opts.image ? analyzeImage(...decodeImage(opts.image)) : opts.audio
    ? (opts["legacy-audio"] ? analyzeLegacyAudio : analyzeAudio)(...decodeWav(opts.audio)) : analyzeVideo(decodeVideoFrames(opts["video-frames"]!))
  const artist = opts.artist ?? "auto"
  const work = artist === "auto" ? works.find(w => w.id === matchMaster(media)) ?? works[0] : works.find(w => w.id === artist)
  if (!work) {
    console.error(`ERROR: Unknown artist ID '${artist}'`)
    return 1
  }
  const result = transfer(media, work, opts.width, opts.height, opts.edition, opts["preserve-ma"])
  if (opts.format === "png") {
    writeFileSync(opts.output!, result.png)
    console.log(`Wrote ${opts.output} (${result.png.length} bytes, sha256=${result.sha256.slice(0, 16)}...)`)
    return 0
  }
  const output = opts.format === "svg" ? composeSvg(result, work, marks)
    : opts.format === "markdown" ? formatMarkdown(result, work, opts.lang) : formatJson(result, work)
  if (opts.output) writeFileSync(opts.output, output, "utf8")
  else console.log(output)
  return 0
}
