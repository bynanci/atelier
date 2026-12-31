/** Candidate lookup only. No networking or modification of the raster. */
export interface SoftBinding {
  algorithm: 'dHash-64'
  digest: string
  width: number
  height: number
  queryUriTemplate?: string
}

export interface SoftBindingProvider {
  fingerprint(rgba: Uint8Array | Uint8ClampedArray, width: number, height: number): SoftBinding
}

function luma(rgba: Uint8Array | Uint8ClampedArray, width: number, height: number, x: number, y: number) {
  const sx = Math.max(0, Math.min(width - 1, Math.floor((x + 0.5) * width / 9)))
  const sy = Math.max(0, Math.min(height - 1, Math.floor((y + 0.5) * height / 8)))
  const i = 4 * (sy * width + sx)
  // Integer Rec.709 on white. Ignore hidden RGB under fully transparent pixels.
  const a = rgba[i + 3]
  return (2126 * rgba[i] + 7152 * rgba[i + 1] + 722 * rgba[i + 2]) * a + 2_550_000 * (255 - a)
}

export const dhash64: SoftBindingProvider = {
  fingerprint(rgba, width, height) {
    if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1 ||
        width * height > 16_777_216 ||
        !(rgba instanceof Uint8Array || rgba instanceof Uint8ClampedArray) || rgba.length !== width * height * 4)
      throw new RangeError('Expected bounded RGBA pixels and positive dimensions')
    let bits = 0n
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++)
      if (luma(rgba, width, height, x, y) > luma(rgba, width, height, x + 1, y))
        bits |= 1n << BigInt(y * 8 + x)
    return { algorithm: 'dHash-64', digest: bits.toString(16).padStart(16, '0'), width, height }
  },
}

export function withQueryTemplate(binding: SoftBinding, queryUriTemplate: string): SoftBinding {
  const url = new URL(queryUriTemplate)
  if (url.protocol !== 'https:' || url.username || url.password ||
      !queryUriTemplate.includes('{digest}') || /[\r\n]/.test(queryUriTemplate))
    throw new TypeError('Query URI must be HTTPS and contain {digest}')
  return { ...binding, queryUriTemplate }
}
