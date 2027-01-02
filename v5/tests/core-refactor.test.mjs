import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const root = fileURLToPath(new URL('../../', import.meta.url))

async function loadCore(t) {
  const folder = mkdtempSync(join(tmpdir(), 'atelier-core-refactor-'))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  const outfile = join(folder, 'core.mjs')
  await build({
    platform: 'node',
    target: 'node18',
    format: 'esm',
    bundle: true,
    loader: { '.wasm': 'binary' },
    outfile,
    stdin: {
      resolveDir: root,
      contents: `
        export * as math from './v5/core/math.ts'
        export * as cues from './v5/core/material-cues.ts'
        export * as grammars from './v5/core/grammars.ts'
        export * as engine from './v5/core/engine.ts'
        export { canon, reference } from './v5/core/files.ts'
      `,
    },
  })
  process.env.ATELIER_ROOT = root
  return import(pathToFileURL(outfile).href)
}

test('core/math matches compensated summation and deterministic hash across signed/unsigned domains', async (t) => {
  const { math } = await loadCore(t)
  assert.equal(math.clamp(-2), 0)
  assert.equal(math.clamp(2.5), 1)
  assert.equal(math.clamp(5, 2, 4), 4)
  assert.equal(math.sum([1e16, 1, -1e16]), 1)
  assert.equal(math.sum(new Float64Array([0.1, 0.2, 0.3])), math.sum([0.1, 0.2, 0.3]))
  // Verify bit-for-bit parity with legacy `| 0` variant across negative and large seeds.
  const legacyHash = (x, y, seed) => {
    let n = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041)) | 0
    n = Math.imul(n ^ (n >>> 13), 1274126177)
    return ((n ^ (n >>> 16)) >>> 0) / 4294967295
  }
  for (const seed of [0, 42, -7, 0x7fffffff, 0xffffffff]) {
    for (const x of [-17, -1, 0, 1, 639]) {
      for (const y of [-9, 0, 144, 287]) {
        assert.equal(math.hash01(x, y, seed), legacyHash(x, y, seed))
      }
    }
  }
  assert.deepEqual(math.hexToRgb('#1b3a8a'), [0x1b, 0x3a, 0x8a])
  assert.deepEqual(math.hexToRgb(''), [0x80, 0x80, 0x80])
  assert.ok(math.lumaOfHex('#FFFFFF') > 0.99 && math.lumaOfHex('#000000') === 0)
  assert.equal(math.chromaOfHex('#808080'), 0)
})

test('core/material-cues unifies negation, conjunction chaining, offsets, and regex escaping', async (t) => {
  const { cues, reference } = await loadCore(t)
  const directions = JSON.parse(reference('material-directions.json'))
  const matcher = cues.compileMaterialCues(directions.cues)

  assert.deepEqual(cues.resolveMaterialChoice('改用生宣水墨畫一座山', matcher), {
    mentioned: true,
    choice: 'raw_xuan_ink',
  })
  assert.deepEqual(cues.resolveMaterialChoice('不要水墨或油畫', matcher), {
    mentioned: true,
    choice: undefined,
  })
  assert.deepEqual(cues.resolveMaterialChoice('no woodcut or oil paint, use fresco', matcher), {
    mentioned: true,
    choice: 'buon_fresco_plaster',
  })
  // Verify exact UTF-16 slice offsets for subject stripping.
  const text = 'no woodcut, quiet mountain'
  const hits = Array.from(cues.materialMentions(text, matcher))
  assert.equal(hits.length, 1)
  assert.equal(hits[0].excluded, true)
  assert.equal(text.slice(hits[0].start, hits[0].end), 'no woodcut')

  // Escapes regex metacharacters cleanly so literal cues never act as wildcards.
  const custom = cues.compileMaterialCues({ special: 'c++|a.b' })
  assert.equal(cues.resolveMaterialChoice('try axb', custom).mentioned, false)
  assert.equal(cues.resolveMaterialChoice('try a.b', custom).choice, 'special')
})

test('core/grammars maps all 48 canon works consistently between camelCase and snake_case', async (t) => {
  const { grammars, canon } = await loadCore(t)
  const works = canon()
  assert.equal(works.length, 48)
  for (const work of works) {
    const key = grammars.grammarForWork(work)
    const camel = grammars.PAINTING_GRAMMARS[key]
    const snake = grammars.snakeGrammar(key)
    assert.ok(camel && snake)
    assert.equal(snake.density, camel.density)
    assert.equal(snake.stroke_len, camel.strokeLen)
    assert.equal(snake.stroke_w, camel.strokeWidth)
    assert.equal(snake.ma_reserve, camel.maReserve)
    assert.equal(snake.label_zh, camel.labelZh)
    assert.equal(snake.label_en, camel.labelEn)

    const pal = grammars.analyzeWorkPalette(work)
    assert.equal(pal.swatches.length, work.palette.length)
    assert.ok(pal.colorSpan >= 0 && pal.meanLuma >= 0 && pal.meanLuma <= 1)
  }
  const fallback = grammars.analyzeWorkPalette(null, '#efe6d2')
  assert.equal(fallback.ground, '#EFE6D2')
  assert.equal(grammars.grammarForWork(null), 'splash_calligraphic')
})

test('core/engine preserves color casing contracts, releases closed canvasField, and validates strand rows', async (t) => {
  const { engine } = await loadCore(t)
  assert.match(engine.mix('#1b3a8a', '#e8c547', 0.5), /^#[0-9A-F]{6}$/)
  assert.match(engine.legacyMix('#1b3a8a', '#e8c547', 0.5), /^#[0-9A-F]{6}$/)
  assert.match(engine.glaze('#F4E9D0', '#6C3455', 0.5), /^#[0-9a-f]{6}$/)

  const field = engine.canvasField({ w: 4, h: 4, rate: 0.4, seep: 0.3 })
  field.step(new Uint8Array(4 * 4 * 4))
  assert.equal(field.read().length, 64)
  field.close()
  assert.throws(() => field.read(), /closed/)
  assert.throws(() => field.step(new Uint8Array(64)), /closed/)
  assert.throws(() => field.reset(), /closed/)

  const motion = [
    { x: 0, y: 0, nx: 0, ny: 1, pressure: 0.8, s: 0, taper: 0.5, turn: 0, speed: 0.5 },
    { x: 1, y: 0, nx: 0, ny: 1, pressure: 0.9, s: 0.5, taper: 1, turn: 0.1, speed: 0.5 },
    { x: 2, y: 0, nx: 0, ny: 1, pressure: 0.6, s: 1, taper: 0.5, turn: 0, speed: 0.4 },
  ]
  const bundle = engine.bristleBundle(motion, [[0.5, 0.6, 0.5]], 42, 0.5, 0.4, 0.1, 1, 1)
  assert.equal(bundle.strands.length, 1)
  assert.equal(bundle.strands[0].length, 3)

  const hair = engine.projectHair(
    [
      [0, 0, 0, 200],
      [6, 0, 10, 200],
      [12, 0, 20, 200],
    ],
    [0.8, 0.9, 0.7],
    0.5,
    0.2,
    42,
  )
  assert.equal(hair.length, 3)
  assert.equal(hair[0].length, 4)
  assert.throws(
    () => engine.projectHair([[0, 0, 0], [1, 0, 10], [2, 0, 20]], [0.5, 0.5, 0.5], 0.5, 0, 1),
    RangeError,
  )
})
