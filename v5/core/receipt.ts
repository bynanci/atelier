/** Bounded OpenTimestamps detached v1 reader. Calendar promises have no
 * signature. Only an independent Bitcoin verifier can attest a block. */
const magic = '004f70656e54696d657374616d7073000050726f6f6600bf89e2e884e89294'
const hex = (v: Uint8Array) => Array.from(v, b => b.toString(16).padStart(2, '0')).join('')
export const maxReceipt = 1024 * 1024

export function rootBytes(root: string) {
  if (!/^[0-9a-f]{64}$/.test(root)) throw Error('Expected a lowercase 64-character chronicle SHA-256 root.')
  return Uint8Array.from(root.match(/../g)!, b => parseInt(b, 16))
}

export function readReceipt(bytes: Uint8Array, rootDigest: Uint8Array) {
  let at = 0, nodes = 0, pending = 0
  const heights = new Set<number>()
  function check(ok: boolean) {
    if (!ok) throw Error('Malformed or unsupported OpenTimestamps v1 receipt.')
  }
  function take(size: number) {
    check(size > 0 && at + size <= bytes.length)
    const start = at
    at += size
    return bytes.subarray(start, at)
  }
  function byte() {
    check(at < bytes.length)
    return bytes[at++]
  }
  function integer(max: number) {
    let n = 0
    for (let scale = 1; scale <= max; scale *= 128) {
      const b = byte()
      n += (b & 127) * scale
      check(n <= max)
      if (b < 128) {
        check(scale === 1 || b !== 0)
        return n
      }
    }
    throw Error('Invalid OpenTimestamps integer.')
  }
  function tree(size: number, depth: number) {
    check(size <= 4096 && depth < 256)
    let more: boolean
    do {
      check(++nodes <= 16384)
      let tag = byte()
      more = tag === 0xff
      if (more) tag = byte()
      if (tag === 0) {
        const kind = hex(take(8))
        const length = integer(8192)
        const end = at + length
        if (kind === '83dfe30d2ef90c8e') {
          const uri = String.fromCharCode(...take(integer(1000)))
          check(/^[A-Za-z0-9._/:\-]+$/.test(uri))
          pending++
        } else if (kind === '0588960d73d71901') {
          check(size === 32)
          heights.add(integer(0xffffffff))
        } else throw Error('Unsupported OpenTimestamps attestation.')
        check(at === end)
      } else {
        // Only sizes are needed here. The OTS client evaluates operations and
        // checks the actual Merkle root against a verified Bitcoin header.
        let next = size
        if (tag === 0xf0 || tag === 0xf1) next += take(integer(4096)).length
        else if (tag === 0xf3) next *= 2
        else if (tag === 8) next = 32
        else check(tag === 0xf2)
        tree(next, depth + 1)
      }
    } while (more)
  }
  check(bytes.length <= maxReceipt && hex(take(magic.length / 2)) === magic)
  check(integer(1) === 1 && byte() === 8)
  if (rootDigest.length !== 32 || hex(take(32)) !== hex(rootDigest))
    throw Error('OpenTimestamps receipt belongs to a different chronicle root.')
  tree(32, 0)
  check(at === bytes.length && (pending > 0 || heights.size > 0))
  return { pending, heights }
}
