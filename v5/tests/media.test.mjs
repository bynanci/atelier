import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../dist/v5/skills/atelier/', import.meta.url))
const entry = join(root, 'scripts/media_transfer.mjs')
const cli = (...args) => execFileSync(process.execPath, [entry, ...args])
const hash = bytes => createHash('sha256').update(bytes).digest('hex')
function reject(message, ...args) {
  const result = spawnSync(process.execPath, [entry, ...args], { encoding: 'utf8', timeout: 15000 })
  assert.equal(result.status, 2, result.error?.message ?? result.stderr)
  assert.match(result.stderr, message)
  assert.equal(result.stdout, '')
}

function temp(t) {
  const dir = mkdtempSync(join(tmpdir(), 'atelier-media-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

test('media transfer keeps v4 image bytes while adding deterministic STFT analysis', t => {
  const dir = temp(t)
  const args = ['--image', join(root, 'assets/seal.png'), '--edition', '3', '--artist', 'hokusai-great-wave-1831',
    '--width', '84', '--height', '48', '--format']
  // The image path stays byte-identical to the v4 reference; STFT is additive
  // for audio analysis and does not alter this image-only output.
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
  assert.match(cli('--self-test').toString(), /STFT centroid 0\.10→1\.00, flatness 0\.00→0\.85, pause Ma=0\.59, onset 128\.00\/s/)
})

test('existing SVG layers keep Unicode, CRLF, nested geometry and original attribute spelling', t => {
  const source = join(temp(t), 'marks.svg')
  const args = ['--image', join(root, 'assets/seal.png'), '--width', '48', '--height', '32',
    '--format', 'svg', '--preserve-marks', source]
  const fragment = "  <path d='M0,0 L11.20,42' fill='none' stroke='#131313'/>\r\n"
  const group = "<g data-note='風 > 雨 &amp; ☂' id = 'your-marks'>\r\n<g>" + fragment + '</g><g/>\r\n</g>'
  writeFileSync(source, '<svg xmlns="http://www.w3.org/2000/svg"><g/>' + group + '</svg>')
  const result = cli(...args)
  assert.ok(result.includes(group))
  writeFileSync(source, result)
  assert.deepEqual(cli(...args), result)
  writeFileSync(source, fragment)
  assert.ok(cli(...args).includes('<g id="your-marks">' + fragment + '</g>'))
})

test('reject active or ambiguous SVG before opening the image or creating output', t => {
  const dir = temp(t), source = join(dir, 'marks.svg'), dest = join(dir, 'transfer.svg')
  const group = body => '<g id="your-marks">' + body + '</g>'
  for (const markup of [
    '<script>1</script>', group('<path onload="1"/>'), group('<path style="fill:red"/>'),
    group('<image href="https://invalid.test/"/>'), group('<path fill="url(https://invalid.test/)"/>'),
    group('<path stroke="u&#114;l(#a)"/>'), '<svg>' + group('') + '<script>1</script></svg>',
    '<!DOCTYPE svg>' + group(''), group('<g>'), group('') + group(''),
  ]) {
    writeFileSync(source, markup)
    reject(/unsupported SVG marks/, '--image', join(dir, 'missing.png'), '--format', 'svg',
      '--preserve-marks', source, '--output', dest)
    assert.ok(!existsSync(dest))
  }
})

test('reject corrupt CRC, oversized dimensions and non-regular or oversized files', t => {
  const dir = temp(t), image = join(dir, 'large.png')
  const corrupt = readFileSync(join(root, 'assets/seal.png'))
  corrupt[corrupt.length - 1] ^= 1
  writeFileSync(image, corrupt)
  reject(/CRC mismatch/, '--image', image)
  // 4001 x 4000 IHDR with a valid CRC. Reject it before looking for data to inflate.
  writeFileSync(image, Buffer.from('89504e470d0a1a0a0000000d4948445200000fa100000fa008020000008edf1f6b', 'hex'))
  reject(/pixel budget/, '--image', image)
  writeFileSync(image, 'P5\n8000 8000\n255\n')
  reject(/pixel budget/, '--image', image)
  truncateSync(image, 24 * 1024 * 1024 + 1)
  reject(/byte budget/, '--audio', image)
  reject(/regular media file/, '--image', dir)
})

test('video input is confined to regular local frames with a shared byte budget', t => {
  const dir = temp(t), frames = join(dir, 'frames'), descriptor = join(dir, 'frames.json')
  mkdirSync(frames)
  const image = join(frames, 'frame.ppm')
  writeFileSync(image, 'P6\n1 1\n255\nabc')
  const frame = 'frames/frame.ppm', args = ['--video-frames', descriptor, '--width', '32', '--height', '32']
  const list = (...names) => writeFileSync(descriptor, JSON.stringify({ frames: names }))
  list(frame, frame)
  assert.equal(JSON.parse(cli(...args)).media_kind, 'video')
  for (const name of [image, '../frame.ppm', 'frames/../frames/frame.ppm', 'C:\\frame.ppm']) {
    list(frame, name)
    reject(/relative to the descriptor/, ...args)
  }
  if (process.platform !== 'win32') {
    symlinkSync(image, join(frames, 'link.ppm'))
    symlinkSync(frames, join(dir, 'linked'))
    for (const name of ['frames/link.ppm', 'linked/frame.ppm']) {
      list(frame, name)
      reject(/symlink/, ...args)
    }
    reject(/symlink/, '--video-frames', frames)
  }
  truncateSync(image, 23 * 1024 * 1024)
  list(frame, frame, frame)
  reject(/byte budget/, ...args)
})
