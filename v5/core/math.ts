/** Deterministic numeric and sRGB hex helpers shared by CLI and browser modules. */

export type RGB = [number, number, number]

export function clamp(v: number, lo = 0, hi = 1): number {
  return Math.min(hi, Math.max(lo, v))
}

/** Compensated Neumaier summation matching Python 3.12 sum() for binary64 inputs. */
export function sum(values: ArrayLike<number>): number {
  let total = 0
  let compensation = 0
  for (let i = 0; i < values.length; i++) {
    const x = values[i]
    const next = total + x
    compensation += Math.abs(total) >= Math.abs(x) ? total - next + x : x - next + total
    total = next
  }
  return total + compensation
}

/** Deterministic 32-bit integer hash mapped to [0, 1] (bit-identical across CLI/Web/engine). */
export function hash01(x: number, y: number, seed: number): number {
  let n = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041)) >>> 0
  n = Math.imul(n ^ (n >>> 13), 1274126177)
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295
}

export function hexToRgb(hex: string): RGB {
  const clean = (hex || '#808080').replace('#', '')
  return [
    parseInt(clean.slice(0, 2), 16) || 0,
    parseInt(clean.slice(2, 4), 16) || 0,
    parseInt(clean.slice(4, 6), 16) || 0,
  ]
}

export function lumaOfHex(hex: string): number {
  const [r, g, b] = hexToRgb(hex)
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255
}

export function chromaOfHex(hex: string): number {
  const [r, g, b] = hexToRgb(hex)
  return (Math.max(r, g, b) - Math.min(r, g, b)) / 255
}
