// The core decoders stay local. Only otherwise unsupported image formats use
// the same optional Pillow adapter as the v4 CLI.
import { spawnSync } from "node:child_process"
import { closeSync, constants, fstatSync, lstatSync, openSync, readSync, readdirSync, realpathSync } from "node:fs"
import { dirname, isAbsolute, join } from "node:path"
import { inflateSync } from "node:zlib"
import { crc32 } from "../core/zip.js"
import { compress } from "../core/zlib.js"
import { round } from "./physics.js"

export type Frame = [rgb: Uint8Array, width: number, height: number]
const PNG = Buffer.from("89504e470d0a1a0a", "hex")
const MiB = 1024 * 1024
const MAX_FILE = 24 * MiB
const MAX_PIXELS = 16_000_000
type Budget = { bytes: number; pixels: number }

// Check the opened file too. Never block on a pipe, follow a final symlink,
// or allocate more than the size checked before reading.
export function readMediaFile(path: string, limit = MAX_FILE): Buffer {
  if (!lstatSync(path).isFile()) throw Error("Expected a regular media file without symlinks")
  const fd = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW)
  try {
    const file = fstatSync(fd), size = file.size
    if (!file.isFile() || !size || size > limit) throw Error("Invalid media file or byte budget exceeded")
    const data = Buffer.alloc(size)
    for (let offset = 0; offset < size;) {
      const read = readSync(fd, data, offset, size - offset, null)
      if (!read) throw Error("Media file changed during read")
      offset += read
    }
    if (fstatSync(fd).size !== size) throw Error("Media file changed during read")
    return data
  } finally {
    closeSync(fd)
  }
}

function checkPixels(width: number, height: number, limit: number) {
  if (!width || !height || width * height > limit) throw Error("Invalid image dimensions or pixel budget exceeded")
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c
  const da = Math.abs(p - a), db = Math.abs(p - b), dc = Math.abs(p - c)
  return da <= db && da <= dc ? a : db <= dc ? b : c
}

export function decodePng(bytes: Uint8Array, pixels = MAX_PIXELS): Frame {
  if (bytes.length > MAX_FILE) throw Error("PNG byte budget exceeded")
  const data = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (!data.subarray(0, 8).equals(PNG)) throw Error("Not a valid PNG file")
  let width = 0, height = 0, type = 0, ended = false
  let palette: Uint8Array = new Uint8Array(), alpha: Uint8Array = new Uint8Array()
  const streams: Uint8Array[] = []
  for (let pos = 8; pos + 12 <= data.length;) {
    const size = data.readUInt32BE(pos)
    const name = data.toString("latin1", pos + 4, pos + 8)
    if (size > data.length - pos - 12 || (!width && name !== "IHDR")) throw Error("Malformed PNG data")
    if (crc32(data.subarray(pos + 4, pos + 8 + size)) !== data.readUInt32BE(pos + 8 + size))
      throw Error("PNG chunk CRC mismatch")
    const chunk = data.subarray(pos + 8, pos + 8 + size)
    pos += 12 + size
    if (name === "IHDR") {
      if (width || size !== 13 || chunk[8] !== 8 || chunk[10] || chunk[11] || chunk[12])
        throw Error("Only 8-bit non-interlaced PNG supported in pure stdlib")
      width = chunk.readUInt32BE(0)
      height = chunk.readUInt32BE(4)
      checkPixels(width, height, Math.min(MAX_PIXELS, pixels))
      type = chunk[9]
    } else if (name === "PLTE") palette = chunk
    else if (name === "tRNS") alpha = chunk
    else if (name === "IDAT") {
      if (streams.length >= 65536) throw Error("Too many PNG chunks")
      streams.push(chunk)
    } else if (name === "IEND") {
      ended = size === 0 && pos === data.length
      break
    } else if (!/^[a-z]/.test(name)) throw Error("Unknown critical PNG chunk")
  }
  if (!ended || !streams.length) throw Error("Malformed PNG data")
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

function decodePnm(data: Buffer, pixels: number): Frame {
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
    if (pos - start > 16) throw Error("Malformed PNM header")
    tokens.push(data.toString("latin1", start, pos))
  }
  const [magic, w, h, max] = tokens, width = Number(w), height = Number(h)
  if (!/^P[56]$/.test(magic) || !/^\d+$/.test(w) || !/^\d+$/.test(h) || max !== "255" || !whitespace(data[pos]))
    throw Error(`Unsupported PNM format b'${magic}'`)
  checkPixels(width, height, pixels)
  // Consume precisely one header separator. The first pixel may itself be whitespace.
  const n = width * height * (magic === "P6" ? 3 : 1)
  const payload = data.subarray(pos + 1, pos + 1 + n)
  if (payload.length !== n) throw Error("Invalid RGB raster dimensions")
  if (magic === "P6") return [payload, width, height]
  const rgb = new Uint8Array(n * 3)
  for (let i = 0; i < n; i++) rgb.fill(payload[i], i * 3, i * 3 + 3)
  return [rgb, width, height]
}

export function decodeImage(path: string, budget?: Budget): Frame {
  const raw = readMediaFile(path, Math.min(MAX_FILE, budget?.bytes ?? MAX_FILE))
  const pixels = Math.min(MAX_PIXELS, budget?.pixels ?? MAX_PIXELS)
  const frame = raw.subarray(0, 8).equals(PNG) ? decodePng(raw, pixels)
    : ["P5", "P6"].includes(raw.toString("latin1", 0, 2)) ? decodePnm(raw, pixels)
      : decodeOptional(raw, pixels)
  if (budget) {
    budget.bytes -= raw.length
    budget.pixels -= frame[1] * frame[2]
  }
  return frame
}

function decodeOptional(raw: Buffer, pixels: number): Frame {
  const adapter = [
    "import io,struct,sys",
    "from PIL import Image",
    "with Image.open(io.BytesIO(sys.stdin.buffer.read()), formats=['JPEG', 'WEBP']) as source:",
    "    if source.width * source.height > int(sys.argv[1]): sys.exit(3)",
    "    image=source.convert('RGB')",
    "    sys.stdout.buffer.write(struct.pack('>II', *image.size)+image.tobytes())",
  ].join("\n")
  const proc = spawnSync("python3", ["-I", "-c", adapter, String(pixels)],
    { input: raw, maxBuffer: pixels * 3 + 8, timeout: 30_000 })
  if (proc.status === 3) throw Error("Image pixel budget exceeded")
  if (proc.error || proc.status !== 0 || proc.stdout.length < 8)
    throw Error("Unsupported image format without optional Pillow (use PNG or PPM/PGM)")
  const width = proc.stdout.readUInt32BE(0), height = proc.stdout.readUInt32BE(4)
  checkPixels(width, height, pixels)
  if (proc.stdout.length !== width * height * 3 + 8) throw Error("Invalid image payload")
  return [proc.stdout.subarray(8), width, height]
}

export function decodeWav(path: string): [Float64Array, number] {
  const raw = readMediaFile(path)
  if (raw.toString("latin1", 0, 4) !== "RIFF" || raw.toString("latin1", 8, 12) !== "WAVE")
    throw Error("Invalid WAV file")
  let samples = Buffer.alloc(0) as Buffer, channels = 0, size = 0, rate = 0
  for (let i = 12; i + 8 <= raw.length;) {
    const tag = raw.toString("latin1", i, i + 4), len = raw.readUInt32LE(i + 4)
    if (len > raw.length - i - 8) throw Error("Truncated WAV chunk")
    const chunk = raw.subarray(i + 8, i + 8 + len)
    if (tag === "fmt ") {
      if (len < 16) throw Error("Truncated WAV format")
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

// A descriptor names files beneath its own directory. Reject traversal before
// normalization, including Windows paths on Unix and links in subdirectories.
function framePath(directory: string, name: string): string {
  const parts = name.split("/")
  if (!name || isAbsolute(name) || /[\\:\0]/.test(name) || parts.includes("..") || parts.length > 64)
    throw Error("Frame path must be relative to the descriptor directory")
  let path = directory
  for (const part of parts) {
    path = join(path, part)
    if (lstatSync(path).isSymbolicLink()) throw Error("Frame path must not contain a symlink")
  }
  return path
}

export function decodeVideoFrames(path: string): Frame[] {
  const budget = { bytes: 64 * MiB, pixels: 32_000_000 }
  if (lstatSync(path).isDirectory()) {
    const names = readdirSync(path).filter(name => /\.(png|ppm|pgm)$/i.test(name)).sort()
    if (names.length < 2) throw Error("Video frame directory must contain at least 2 images")
    return names.slice(0, 12).map(name => decodeImage(join(path, name), budget))
  }
  if (/\.json$/i.test(path)) {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(readMediaFile(path, MiB))
    const names: unknown = JSON.parse(text)?.frames
    if (!Array.isArray(names) || names.length < 2 || names.some(name => typeof name !== "string"))
      throw Error("Video descriptor JSON must list at least 2 frames")
    const dir = realpathSync(dirname(path))
    return names.slice(0, 12).map(name => framePath(dir, name)).map(file => decodeImage(file, budget))
  }
  throw Error("Provide a directory of frames or a JSON descriptor for --video-frames")
}
