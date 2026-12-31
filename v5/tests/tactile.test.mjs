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

// Versioned v5.1.0 references, including trailing newlines.
test('the installed CLI retains deterministic public study and edition outputs', () => {
  const fixtures = {
    json: '3fda0aeb27385f07fe28714256347bf1f2db6a6c87b9ccd645c41f2177542526',
    css: '6ad6b7c2d4428c8d2d4f3e69a3d2f599bd3783897638e4f7dc7a916a61fbf086',
    svg: '89a6cf3e834b0678236c96f2544e4fcef7c619a5bb3c0a1a4d60dc970d174c11',
    markdown: '97a0b5eeefcebddc9fbff88c7fc54a5eb55045ae4e44bcd7b75d3a1d0b80478f',
    stages: '6233275fbc54f2f667e9d7c4b4990ba29a9a7c710771ef787998893cdcbacbdd',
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
  assert.equal(hash(report), 'd7d9338aee387c6bbe84133a37f7ca3d4100177d3960a648c6ea8b8bb760170e')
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
