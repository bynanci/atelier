// The private notebook and PNG sequence are both STORE, with distinct
// profiles for timestamps, central directory attributes and member order.
const table = Uint32Array.from({ length: 256 }, (_, i) => {
  let n = i
  for (let bit = 0; bit < 8; bit++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1
  return n
})
export function crc32(bytes: Uint8Array) {
  let crc = 0xffffffff
  for (const byte of bytes) crc = table[(crc ^ byte) & 255] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}
export function fields(...items: (number | number[])[]) {
  const bytes = new Uint8Array(items.reduce<number>((n, x) => n + (Array.isArray(x) ? 4 : 2), 0))
  const view = new DataView(bytes.buffer)
  let at = 0
  for (const x of items) {
    if (Array.isArray(x)) {
      view.setUint32(at, x[0], true)
      at += 4
    } else {
      view.setUint16(at, x, true)
      at += 2
    }
  }
  return bytes
}
