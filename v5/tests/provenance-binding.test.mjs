import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dhash64, withQueryTemplate } from '../core/provenance-binding.js'

test('local dHash soft binding is deterministic and rejects malformed raster shapes', () => {
  const pixels = new Uint8Array(9 * 8 * 4)
  for (let y = 0; y < 8; y++) for (let x = 0; x < 9; x++) {
    const i = (y * 9 + x) * 4, value = x < 4 ? 255 : 0
    pixels[i] = pixels[i + 1] = pixels[i + 2] = value; pixels[i + 3] = 255
  }
  const a = dhash64.fingerprint(pixels, 9, 8), b = dhash64.fingerprint(pixels, 9, 8)
  assert.deepEqual(a, b)
  assert.equal(a.digest, '0808080808080808')
  assert.throws(() => dhash64.fingerprint(pixels.subarray(1), 9, 8), /RGBA pixels/)
  assert.throws(() => withQueryTemplate(a, 'http://example.test/{digest}'), /HTTPS/)
  assert.throws(() => withQueryTemplate(a, 'https://example.test/query'), /{digest}/)
  assert.equal(withQueryTemplate(a, 'https://local.example/{digest}').queryUriTemplate,
    'https://local.example/{digest}')
})
