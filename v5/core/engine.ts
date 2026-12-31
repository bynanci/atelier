import bytes from '../vendor/engine.wasm'

interface Engine extends WebAssembly.Exports {
  memory: WebAssembly.Memory
  abi(): number
  buffer(): number
  render(): void
  mix(a: number, b: number, w: number): number
  legacy_mix(a: number, b: number, w: number): number
  glaze(base: number, pigment: number, thickness: number): number
}
let cached: WebAssembly.Module | undefined
function compiled() {
  return (cached ??= new WebAssembly.Module(bytes))
}
let instance: Engine | undefined
function engine(): Engine {
  if (!instance) {
    const e = new WebAssembly.Instance(compiled()).exports as Engine
    if (e.abi() !== 1) throw Error('Incompatible Atelier engine')
    instance = e
  }
  return instance
}
const size = 640 * 288
export function texture(
  seed: number,
  dry: number,
  smudge: number,
  rough: number,
  base: Uint8Array,
): Uint8Array {
  if (
    base.length !== size ||
    !Number.isInteger(seed) ||
    seed < 0 ||
    seed > 0xffffffff ||
    ![dry, smudge, rough].every((v) => Number.isInteger(v) && v >= 0 && v <= 255)
  )
    throw RangeError('Invalid simulated coverage')
  const e = engine(),
    offset = e.buffer(),
    mem = e.memory.buffer
  const header = new DataView(mem, offset, 7)
  header.setUint32(0, seed, true)
  header.setUint8(4, dry)
  header.setUint8(5, smudge)
  header.setUint8(6, rough)
  new Uint8Array(mem, offset + 7, size).set(base)
  e.render()
  return new Uint8Array(e.memory.buffer, offset + 7 + size, size).slice()
}
export function mix(a: string, b: string, w = 0.5): string {
  if (![a, b].every((c) => /^#[0-9a-f]{6}$/i.test(c)) || !Number.isFinite(w))
    throw RangeError('Invalid pigment')
  return (
    '#' +
    engine()
      .mix(parseInt(a.slice(1), 16), parseInt(b.slice(1), 16), w)
      .toString(16)
      .padStart(6, '0')
      .toUpperCase()
  )
}
export function legacyMix(a: string, b: string, w = 0.5): string {
  if (![a, b].every((c) => /^#[0-9a-f]{6}$/i.test(c)) || !Number.isFinite(w))
    throw RangeError('Invalid pigment')
  return '#' + engine().legacy_mix(parseInt(a.slice(1), 16), parseInt(b.slice(1), 16), w)
    .toString(16).padStart(6, '0').toUpperCase()
}
export function glaze(base: string, pigment: string, thickness: number): string {
  if (!/^#[0-9a-f]{6}$/i.test(base) || !/^#[0-9a-f]{6}$/i.test(pigment) ||
      !Number.isFinite(thickness) || thickness < 0 || thickness > 16)
    throw RangeError('Invalid pigment glaze')
  const color = engine().glaze(parseInt(base.slice(1), 16), parseInt(pigment.slice(1), 16), thickness)
  return '#' + color.toString(16).padStart(6, '0')
}

interface Field extends WebAssembly.Exports {
  memory: WebAssembly.Memory
  field(w: number, h: number): number
  tick(w: number, rate: number, seep: number, phase: number): number
}
export function canvasField({ w, h, rate, seep }: { w: number; h: number; rate: number; seep: number }) {
  if (![w, h].every(Number.isSafeInteger) || w < 1 || h < 1 || w > 1920 || h > 1080)
    throw RangeError('Invalid paper dimensions')
  const field = new WebAssembly.Instance(compiled()).exports as Field
  const offset = field.field(w, h),
    n = w * h * 4
  if (!offset) throw Error('Invalid paper field')
  let phase = 0,
    closed = false
  const view = (plane: number) => {
    if (closed) throw Error('This study was closed')
    return new Uint8Array(field.memory.buffer, offset + plane * n, n)
  }
  return {
    name: 'canvas2d',
    step(input: Uint8Array) {
      if (input.byteLength !== n) throw RangeError('Invalid paper input')
      view(0).set(input)
      if (field.tick(w, rate, seep, phase) !== 0) throw Error('Invalid transport coefficients')
      phase ^= 1
    },
    read: () => view(phase + 1).slice(),
    reset() {
      view(phase + 1).fill(0)
    },
    close() {
      closed = true
    },
  }
}

// One packed strand at a time. Numeric simulation only, with no file or log access.
interface Engine {
  strand_buffer(samples: number): number
  strand_dynamics(wet: number, side: number): number
  strand(
    index: number,
    count: number,
    seed: number,
    drying: number,
    seepage: number,
    threshold: number,
    pause: number,
    charge: number,
  ): number
}
interface Contact {
  x: number
  y: number
  nx: number
  ny: number
  pressure: number
  s: number
  taper: number
  turn: number
  speed: number
}
export function bristleBundle(
  motion: Contact[],
  tooth: number[][],
  seed: number,
  drying: number,
  seepage: number,
  threshold: number,
  pause: number,
  charge: number,
) {
  const n = motion.length,
    count = tooth.length
  if (n < 3 || n > 4096 || count < 1 || count > 64 || tooth.some((row) => row.length !== n))
    throw RangeError('Invalid brush dimensions')
  const e = engine(),
    offset = e.strand_buffer(n)
  if (!offset) throw RangeError('Invalid brush length')
  const rows = new Float64Array(e.memory.buffer, offset, 10 * n)
  let skipped = 0
  const strands = tooth.map((field, index) => {
    for (let i = 0; i < n; i++) {
      const { x, y, nx, ny, pressure, s, taper, turn, speed } = motion[i]
      rows.set([x, y, nx, ny, pressure, s, taper, turn, speed, field[i]], 10 * i)
    }
    const dry = e.strand(index, count, seed, drying, seepage, threshold, pause, charge)
    if (dry < 0) throw RangeError('Invalid brush settings')
    skipped += dry
    return motion.map((_, i): [number, number, number] => [rows[10 * i], rows[10 * i + 1], rows[10 * i + 2]])
  })
  return { strands, skipped }
}

interface Engine {
  tensor_buffer(width: number, height: number): number
  tensor_blur(width: number, height: number): number
}

/** Operate on one derived tensor component. Do not retain a user's analysis grid. */
export function blurTensor(data: Float64Array, width: number, height: number) {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    width > 128 ||
    height > 128 ||
    data.length !== width * height
  )
    throw RangeError('Invalid analysis grid')
  const e = engine(),
    offset = e.tensor_buffer(width, height)
  if (!offset) throw RangeError('Unable to allocate analysis grid')
  const scratch = new Float64Array(e.memory.buffer, offset, 2 * data.length)
  try {
    scratch.set(data)
    if (!e.tensor_blur(width, height)) throw RangeError('Invalid tensor field')
    return scratch.slice(0, data.length)
  } finally {
    scratch.fill(0)
  }
}

/** Display-only projection. Each input row belongs to a simulated strand.
 * The caller passes pressure separately from deposited opacity. */
export function projectHair(line: number[][], force: number[], wet: number, side: number, seed: number) {
  const n = line.length
  if (n < 3 || n > 4096 || force.length !== n) throw RangeError('Invalid simulated strand')
  const e = engine(), offset = e.strand_buffer(n)
  if (!offset) throw RangeError('Invalid brush length')
  const rows = new Float64Array(e.memory.buffer, offset, n * 10)
  for (let i = 0; i < n; i++) {
    const a = line[Math.max(0, i - 1)], b = line[Math.min(i + 1, n - 1)]
    const dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy)
    const speed = Math.min(1, d / Math.max(1, b[2] - a[2]))
    // Lean is a simulation cue inferred from travel. The archive contains no
    // pressure or tilt observation from a historical painter.
    const lean = dy / (d || 1)
    const tooth = (Math.imul((seed ^ i) + 37, 0x45d9f3b) >>> 24) / 255
    rows.set([...line[i], dx / (d || 1), lean, force[i], lean, speed, tooth], 10 * i)
  }
  if (e.strand_dynamics(wet, side) !== 0) throw RangeError('Invalid simulated contact')
  return line.map((_, i) => Array.from(rows.subarray(10 * i, 10 * i + 4)))
}
