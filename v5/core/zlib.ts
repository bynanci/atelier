// Exact IDAT bytes matter to artwork hashes. Node distributions can ship
// incompatible deflate backends even when their compression levels match.
import codec from '../vendor/deflate.wasm'

interface Deflater extends WebAssembly.Exports {
  memory: WebAssembly.Memory
  start(): number
  encode(n: number, capacity: number, level: number, raw: number): number
}
let lib: Deflater | undefined
export function compress(data: Uint8Array, level = 6, raw = false): Uint8Array<ArrayBuffer> {
  if (data.length > 256 * 1024 * 1024 || !Number.isInteger(level) || level < -1 || level > 9)
    throw RangeError('Invalid deflate parameters')
  lib ??= new WebAssembly.Instance(new WebAssembly.Module(codec)).exports as Deflater
  const { memory } = lib,
    pos = lib.start(),
    n = data.length
  const cap = n + (n >>> 12) + (n >>> 14) + (n >>> 25) + 32
  const extra = pos + n + cap - memory.buffer.byteLength
  if (extra > 0) memory.grow(Math.ceil(extra / 65536))
  new Uint8Array(memory.buffer, pos, n).set(data)
  const written = lib.encode(n, cap, level, Number(raw))
  if (!written || written > cap) throw Error('Failed to compress image')
  return new Uint8Array(memory.buffer, pos + n, written).slice()
}
