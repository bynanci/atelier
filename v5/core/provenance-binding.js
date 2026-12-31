/** @typedef {{algorithm:'dHash-64',digest:string,width:number,height:number,queryUriTemplate?:string}} SoftBinding */
/**
 * Offline deterministic provider boundary. Receives a local RGBA raster only;
 * it does not fetch, upload, normalize, or alter any source layer.
 * @typedef {{fingerprint(rgba:Uint8Array,width:number,height:number):SoftBinding}} SoftBindingProvider
 */
function luma(rgba, width, height, x, y) {
  const sx = Math.max(0, Math.min(width - 1, Math.floor((x + 0.5) * width / 9)))
  const sy = Math.max(0, Math.min(height - 1, Math.floor((y + 0.5) * height / 8)))
  const i = 4 * (sy * width + sx)
  return 0.2126 * rgba[i] + 0.7152 * rgba[i + 1] + 0.0722 * rgba[i + 2]
}

/** @type {SoftBindingProvider} */
export const dhash64 = {
  fingerprint(rgba, width, height) {
    if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1 ||
        width > 16_777_216 || height > 16_777_216 || rgba.length !== width * height * 4)
      throw new RangeError('Expected bounded RGBA pixels and positive dimensions')
    let bits = 0n
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++)
      if (luma(rgba, width, height, x, y) > luma(rgba, width, height, x + 1, y))
        bits |= 1n << BigInt(y * 8 + x)
    return { algorithm: 'dHash-64', digest: bits.toString(16).padStart(16, '0'), width, height }
  },
}

/** @param {SoftBinding} binding @param {string} queryUriTemplate @returns {SoftBinding} */
export function withQueryTemplate(binding, queryUriTemplate) {
  if (!/^https:\/\//i.test(queryUriTemplate) || !queryUriTemplate.includes('{digest}') ||
      /[\r\n]/.test(queryUriTemplate)) throw new TypeError('Query URI must be HTTPS and contain {digest}')
  return { ...binding, queryUriTemplate }
}
