import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, writeFileSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import chronicle from '../../gallery/chronicle.js'

const cli = fileURLToPath(new URL('../../dist/v5/skills/atelier/scripts/tactile_paint.mjs', import.meta.url))
const run = (...args) => execFileSync(process.execPath, [cli, ...args])
const hash = (data) => createHash('sha256').update(data).digest('hex')
const id = ['--id', 'fan-kuan-travelers-1000']

// V4.1.1 reference bytes remain stable; the explicit --mix operation uses the
// new 38-band spectral model and has separate color assertions below.
test('the installed CLI retains the public study and edition outputs', () => {
  const fixtures = {
    json: 'aebeaf6a1c54ef06d932f60059e3e45b4b856a0a979f4bf8fb88b1d6ccdfe62d',
    css: '1b140182e3ad1da5d5a6af0f8819e46ea44aaa541c52e448375b8d44a02b1636',
    svg: 'becdf365f41c80c6722a888ccacb07d86892186b2867254247617076e4bd4ee0',
    markdown: 'eeb48df27e1b6560ab105c417504ae2d2ef08214735ab4105a2d9a9c28058de2',
    stages: '1925fc59687a9988e64a88131ffd16a45c925fdeb84b452c1a4e2d49ef20eacb',
    chronicle: '2701c1269ea17be08c5216362749bc17a36638295adb7eeeb136e999cc704039',
  }
  for (const [format, digest] of Object.entries(fixtures))
    assert.equal(hash(run(...id, '--format', format)), digest, format)
  assert.equal(
    hash(run(...id, '--format', 'chronicle', '--edition', '777')),
    '8e7144df681c807bf001acd30a2baedc731bf9a94e39e0129b1682706fd2c7fa',
  )
  assert.deepEqual(JSON.parse(run('--mix', '#1B3A8A', '#E8C547')), {
    hex_a: '#1B3A8A',
    hex_b: '#E8C547',
    weight_b: 0.5,
    kubelka_munk_hex: '#639459',
    srgb_naive_hex: '#828068',
  })
  assert.deepEqual(JSON.parse(run('--mix', '000000', 'ff9933')), {
    hex_a: '000000',
    hex_b: 'FF9933',
    weight_b: 0.5,
    kubelka_munk_hex: '#8C783D',
    srgb_naive_hex: '#804C1A',
  })
  assert.equal(JSON.parse(run('--mix', '000000', 'ff9933', '--ratio', '1')).kubelka_munk_hex, 'FF9933')
  const frames = JSON.parse(run(...id, '--format', 'stages', '--edition', '4', '--lang', 'en')).frames
  assert.deepEqual(Object.keys(frames[0].note), ['en'])
  assert.equal(
    frames[2].svg,
    run(...id, '--format', 'svg', '--stage', '3', '--edition', '4', '--lang', 'en')
      .toString()
      .trimEnd(),
  )
  for (const [i, frame] of frames.entries()) {
    assert.match(frame.svg, /<g id="your-marks"\/>\n<\/svg>$/)
    assert.equal(frame.svg.split('data:image/png;base64,').length - 1, i)
  }
})

test('wash boundary, original hand overlay and no partial exports', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'atelier-tactile-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'marks.jsonl'),
    out = join(dir, 'frames')
  const log = await chronicle.deserialize(run(...id, '--format', 'chronicle').toString())
  const samples = [
    [5.251, 11.75, 0, 23, 0, 0],
    [5.251, 11.75, 12, 411, 7, -5],
    [599.2, 148.31, 38, 221, 8, 0],
  ]
  chronicle.appendMarks(log, [{ colour: '#924721', samples, startMs: 0 }])
  const raw = await chronicle.serialize(log)
  writeFileSync(file, raw)
  run('--chronicle', file, '--export-frames', out, '--every', '7')
  const report = readFileSync(join(out, 'frames.json'))
  assert.equal(hash(report), '367aa78672cb057b9458713c78eee59131bb752551f38b68c6de942f1f4e22ae')
  for (const record of JSON.parse(report).frames)
    assert.equal(hash(readFileSync(join(out, record.file))), record.sha256)
  assert.equal(readFileSync(file, 'utf8'), raw)
  const failed = (...args) => {
    const { status, stdout, stderr } = spawnSync(process.execPath, [cli, ...args])
    assert.equal(status, 2, stderr.toString())
    assert.equal(stdout.length, 0)
  }
  failed('--chronicle', file, '--export-frames', out)
  assert.deepEqual(readFileSync(join(out, 'frames.json')), report)
  const other = join(dir, 'other')
  failed('--chronicle', file, '--export-frames', other, '--every', '0')
  writeFileSync(file, raw.replace('924721', 'FF4721'))
  failed('--chronicle', file, '--export-frames', other)
  failed(...id, '--format', 'svg', '--stage', '0')
  failed(...id, '--format', 'stages', '--edition', '10000')
  assert.deepEqual(readdirSync(dir).sort(), ['frames', 'marks.jsonl'])
})
test('all nine material models meet the physical controls', () => {
  assert.match(run('--self-test').toString(), /all 48 works across 9 presets OK/)
})
