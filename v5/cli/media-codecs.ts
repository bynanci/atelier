// The core decoders stay local. Only otherwise unsupported image formats use
// the same optional Pillow adapter as the v4 CLI.
import { spawnSync } from "node:child_process"
import { readFileSync, readdirSync, statSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { crc32, inflateSync } from "node:zlib"
import { compress } from "../core/zlib.js"
import { round } from "./physics.js"

export type Frame = [rgb: Uint8Array, width: number, height: number]
const PNG = Buffer.from("89504e470d0a1a0a", "hex")

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c
  const da = Math.abs(p - a), db = Math.abs(p - b), dc = Math.abs(p - c)
  return da <= db && da <= dc ? a : db <= dc ? b : c
}

export function decodePng(bytes: Uint8Array): Frame {
  const data = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (!data.subarray(0, 8).equals(PNG)) throw Error("Not a valid PNG file")
  let width = 0, height = 0, type = 0
  let palette: Uint8Array = new Uint8Array(), alpha: Uint8Array = new Uint8Array()
  const streams: Uint8Array[] = []
  for (let pos = 8; pos + 12 <= data.length;) {
    const size = data.readUInt32BE(pos)
    const name = data.toString("latin1", pos + 4, pos + 8)
    const chunk = data.subarray(pos + 8, pos + 8 + size)
    pos += 12 + size
    if (pos > data.length) throw Error("Malformed PNG data")
    if (name === "IHDR") {
      if (size !== 13 || chunk[8] !== 8 || chunk[12] !== 0)
        throw Error("Only 8-bit non-interlaced PNG supported in pure stdlib")
      width = chunk.readUInt32BE(0)
      height = chunk.readUInt32BE(4)
      type = chunk[9]
    } else if (name === "PLTE") palette = chunk
    else if (name === "tRNS") alpha = chunk
    else if (name === "IDAT") streams.push(chunk)
    else if (name === "IEND") break
  }
  if (!width || !height || !streams.length) throw Error("Malformed PNG data")
  const channels = [1, 0, 3, 1, 2, 0, 4][type]
  if (!channels) throw Error(`Unsupported PNG color type ${type}`)
  const stride = width * channels, expected = height * (stride + 1)
  const raw = inflateSync(Buffer.concat(streams), { maxOutputLength: expected })
  if (raw.length !== expected) throw Error("Truncated PNG image payload")
  const recon = new Uint8Array(height * stride)
  for (let y = 0; y < height; y++) {
    const start = y * (stride + 1), filter = raw[start]
    if (filter > 4) throw Error(`Unsupported PNG filter ${filter}`)
    for (let x = 0; x < stride; x++) {
      const i = y * stride + x
      const a = x >= channels ? recon[i - channels] : 0
      const b = y ? recon[i - stride] : 0
      const c = y && x >= channels ? recon[i - stride - channels] : 0
      recon[i] = raw[start + 1 + x] + (filter === 0 ? 0 : filter === 1 ? a : filter === 2 ? b
        : filter === 3 ? (a + b) >> 1 : paeth(a, b, c))
    }
  }
  if (type === 2) return [recon, width, height]
  const rgb = new Uint8Array(width * height * 3)
  const paper = [246, 244, 236]
  for (let i = 0; i < width * height; i++) {
    const j = i * channels, index = recon[j]
    const opacity = (type === 3 ? (alpha[index] ?? 255) : type === 0 ? 255 : recon[j + channels - 1]) / 255
    for (let k = 0; k < 3; k++) {
      const value = type === 3 ? palette[3 * index + k] : type === 6 ? recon[j + k] : index
      if (value === undefined) throw Error("Invalid PNG palette index")
      rgb[3 * i + k] = round(value * opacity + paper[k] * (1 - opacity))
    }
  }
  return [rgb, width, height]
}

export function encodePng(rgb: Uint8Array, width: number, height: number): Buffer {
  const stride = width * 3
  if (rgb.length !== height * stride) throw Error("RGB buffer size mismatch")
  function chunk(name: string, payload: Uint8Array) {
    const result = Buffer.alloc(payload.length + 12)
    result.writeUInt32BE(payload.length, 0)
    result.write(name, 4, "ascii")
    result.set(payload, 8)
    result.writeUInt32BE(crc32(result.subarray(4, -4)), result.length - 4)
    return result
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width)
  header.writeUInt32BE(height, 4)
  header.set([8, 2], 8)
  const rows = new Uint8Array((stride + 1) * height)
  for (let y = 0; y < height; y++)
    rows.set(rgb.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1)
  return Buffer.concat([PNG, chunk("IHDR", header), chunk("IDAT", compress(rows, 6)), chunk("IEND", Buffer.alloc(0))])
}

function decodePnm(data: Buffer): Frame {
  let pos = 0
  const tokens: string[] = []
  const whitespace = (b: number) => b === 32 || b === 9 || b === 13 || b === 10
  while (tokens.length < 4) {
    while (whitespace(data[pos])) pos++
    if (pos >= data.length) throw Error("Truncated PNM header")
    if (data[pos] === 35) {
      while (pos < data.length && data[pos] !== 10) pos++
      continue
    }
    const start = pos
    while (pos < data.length && !whitespace(data[pos]) && data[pos] !== 35) pos++
    tokens.push(data.toString("ascii", start, pos))
  }
  const [magic, w, h, max] = tokens, width = Number(w), height = Number(h)
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1 || Number(max) !== 255)
    throw Error(`Unsupported PNM format b'${magic}'`)
  // Consume precisely one header separator. The first pixel may itself be whitespace.
  const n = width * height * (magic === "P6" ? 3 : 1)
  const payload = data.subarray(pos + 1, pos + 1 + n)
  if (payload.length !== n) throw Error("Invalid RGB raster dimensions")
  if (magic === "P6") return [payload, width, height]
  const rgb = new Uint8Array(n * 3)
  for (let i = 0; i < n; i++) rgb.fill(payload[i], i * 3, i * 3 + 3)
  return [rgb, width, height]
}

export function decodeImage(path: string): Frame {
  const raw = readFileSync(path)
  if (raw.subarray(0, 8).equals(PNG)) return decodePng(raw)
  if (["P5", "P6"].includes(raw.toString("latin1", 0, 2))) return decodePnm(raw)
  const adapter = [
    "import io,struct,sys",
    "from PIL import Image",
    "with Image.open(io.BytesIO(sys.stdin.buffer.read())) as source:",
    "    image=source.convert('RGB')",
    "    sys.stdout.buffer.write(struct.pack('>II', *image.size)+image.tobytes())",
  ].join("\n")
  const proc = spawnSync("python3", ["-I", "-c", adapter], { input: raw, maxBuffer: 512 * 1024 * 1024 })
  if (proc.error || proc.status !== 0 || proc.stdout.length < 8)
    throw Error("Unsupported image format without optional Pillow (use PNG or PPM/PGM)")
  return [proc.stdout.subarray(8), proc.stdout.readUInt32BE(0), proc.stdout.readUInt32BE(4)]
}

export function decodeWav(path: string): [Float64Array, number] {
  const raw = readFileSync(path)
  if (raw.toString("latin1", 0, 4) !== "RIFF" || raw.toString("latin1", 8, 12) !== "WAVE")
    throw Error("Invalid WAV file")
  let samples = Buffer.alloc(0) as Buffer, channels = 0, size = 0, rate = 0
  for (let i = 12; i + 8 <= raw.length;) {
    const tag = raw.toString("latin1", i, i + 4), len = raw.readUInt32LE(i + 4)
    const chunk = raw.subarray(i + 8, i + 8 + len)
    if (tag === "fmt ") {
      const format = chunk.readUInt16LE()
      if (format !== 1 && !(format === 65534 && chunk.subarray(24, 40).toString("hex") === "0100000000001000800000aa00389b71"))
        throw Error("Only PCM WAV supported")
      channels = chunk.readUInt16LE(2)
      rate = chunk.readUInt32LE(4)
      size = Math.ceil(chunk.readUInt16LE(14) / 8)
      if (!size || size > 4) throw Error(`Unsupported WAV sample width ${size}`)
    } else if (tag === "data") {
      samples = chunk
      break
    }
    i += 8 + len + (len & 1)
  }
  const step = channels * size
  if (!step || !rate || samples.length < step) throw Error("Empty WAV file")
  const mono = new Float64Array(Math.floor(samples.length / step))
  const scale = 2 ** (size * 8 - 1)
  for (let i = 0; i < mono.length; i++) {
    let value = 0
    for (let c = 0; c < channels; c++) {
      const j = i * step + c * size
      value += (size === 1 ? samples[j] - 128 : samples.readIntLE(j, size)) / scale
    }
    mono[i] = value / channels
  }
  return [mono, rate]
}

export function decodeVideoFrames(path: string): Frame[] {
  if (statSync(path).isDirectory()) {
    const names = readdirSync(path).filter(name => /\.(png|ppm|pgm)$/i.test(name)).sort()
    if (names.length < 2) throw Error("Video frame directory must contain at least 2 images")
    return names.slice(0, 12).map(name => decodeImage(resolve(path, name)))
  }
  if (/\.json$/i.test(path)) {
    const names: unknown = JSON.parse(readFileSync(path, "utf8")).frames
    if (!Array.isArray(names) || names.length < 2 || names.some(name => typeof name !== "string"))
      throw Error("Video descriptor JSON must list at least 2 frames")
    return names.slice(0, 12).map(name => decodeImage(resolve(dirname(path), name)))
  }
  throw Error("Provide a directory of frames or a JSON descriptor for --video-frames")
}
