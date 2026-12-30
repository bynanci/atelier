import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../dist/v5/skills/atelier/', import.meta.url))
const cli = (...args) => execFileSync(process.execPath, [join(root, 'scripts/media_transfer.mjs'), ...args])
const hash = bytes => createHash('sha256').update(bytes).digest('hex')

test('v4.1-compatible media transfer CLI preserves exact PNG, SVG, JSON and bilingual note bytes', t => {
  const dir = mkdtempSync(join(tmpdir(), 'atelier-media-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const args = ['--image', join(root, 'assets/seal.png'), '--edition', '3', '--artist', 'hokusai-great-wave-1831',
    '--width', '84', '--height', '48', '--format']
  // Recorded from the pre-migration Python 3.12 implementation.
  const json = cli(...args, 'json')
  assert.equal(hash(json), 'ece6c47fead765e7d9c33560f2b941a4751def4504f8cfb0e22518983a03befd')
  assert.equal(hash(cli(...args, 'markdown')), 'd7e8c822ef38d6cd54495110223667b5251ddbd43143f7cb06319d03bddfd923')
  assert.equal(hash(cli(...args, 'svg')), '62cdb883cb663b8ed03e21e6db55b00695fb31b6e244b56ccc5096931138e27c')
  const png = join(dir, 'output.png')
  cli(...args, 'png', '--output', png)
  assert.equal(hash(readFileSync(png)), JSON.parse(json).sha256)
  const svg = join(dir, 'source.svg')
  const hand = '<g id="your-marks" data-owner="human">\n<g><path d="M1.5 6L37 42"/></g><g/>\n</g>'
  writeFileSync(svg, '<svg><g/>' + hand + '<g/></svg>')
  assert.ok(cli(...args, 'svg', '--preserve-marks', svg).includes(hand))
})

test('all three media types, five distinct rendering styles, aspect and hand-layer controls', () => {
  assert.match(cli('--self-test').toString(), /Ma=0\.16, motion=0\.10/)
})
