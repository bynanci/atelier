// Run after installing the selected Rust workers in the assembled toolkit.
// Use a separate working directory and an empty PATH for all user commands.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const kit = resolve(fileURLToPath(new URL('.', import.meta.url)), '../../dist/v5')
const cwd = mkdtempSync(join(tmpdir(), 'Atelier 測試 '))
const scripts = 'skills/atelier/scripts/'
const voice = 'optional/voice/voice.js'
const sign = 'optional/c2pa/sign_draft.js'
const env = { ...process.env, PATH: '' }
delete env.NODE_OPTIONS
delete env.ATELIER_ROOT

function run(entry, args, ok = true) {
  const r = spawnSync(process.execPath, [join(kit, entry), ...args], { cwd, env, timeout: 90_000 })
  assert.ifError(r.error)
  assert.notEqual(r.status, null)
  assert.equal(r.status === 0, ok, entry + ' ' + r.stderr)
  if (!ok) assert.equal(r.stdout.length, 0)
  return r.stdout
}

function transcript() {
  const input = join(cwd, '草稿.txt')
  const words = '媽媽的聲音是一顆紅色方塊。'
  writeFileSync(input, '\uFEFF' + words + '\r\n')
  const args = ['describe', input, '--lang', 'both']
  assert.deepEqual(
    run(voice, args),
    run(scripts + 'query_canon.js', ['--describe', words + '\n', '--lang', 'both']),
  )
  run(voice, [...args, '--query=bad.js'], false)
  assert.equal(readFileSync(input, 'utf8'), '\uFEFF' + words + '\r\n')
  console.log('PASS editable transcript, local launcher and stdin query')
}

function decode() {
  const image = join(cwd, 'raw.ppm')
  const render = (path) =>
    run(scripts + 'media_transfer.js', [
      '--image',
      path,
      '--width',
      '48',
      '--height',
      '32',
      '--format',
      'json',
    ])
  for (const file of ['baseline.jpg', 'progressive.jpg', 'alpha.webp', 'cmyk.jpg', 'animated.webp']) {
    const fixtures = join(kit, 'optional/decode/tests/fixtures')
    const pixels = file.split('.')[0].replace('progressive', 'baseline') + '.rgb'
    writeFileSync(
      image,
      Buffer.concat([Buffer.from('P6\n17 13\n255\n'), readFileSync(join(fixtures, pixels))]),
    )
    const expected = render(image)
    assert.match(JSON.parse(expected).sha256, /^[0-9a-f]{64}$/)
    assert.deepEqual(render(join(fixtures, file)), expected, file)
  }
  console.log('PASS 5 JPEG/WebP transfers including rendered PNG hashes against raw v4 pixels')
}

function certificates() {
  // An ephemeral, untrusted chain only. Never load the user's certificate store.
  const ssl = (...args) => execFileSync('openssl', args, { cwd, stdio: 'pipe' })
  const key = ['-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes']
  ssl(
    'req',
    '-new',
    '-x509',
    ...key,
    '-keyout',
    'root.key',
    '-days',
    '1',
    '-subj',
    '/O=Atelier/CN=Test Root',
    '-addext',
    'basicConstraints=critical,CA:TRUE',
    '-addext',
    'keyUsage=critical,keyCertSign,cRLSign',
    '-addext',
    'subjectKeyIdentifier=hash',
    '-out',
    'root.pem',
  )
  ssl('req', '-new', ...key, '-keyout', 'key.pem', '-subj', '/O=Atelier/CN=Test Leaf', '-out', 'test.csr')
  writeFileSync(
    join(cwd, 'extensions'),
    [
      'basicConstraints=critical,CA:FALSE',
      'keyUsage=critical,digitalSignature',
      'extendedKeyUsage=emailProtection',
      'subjectKeyIdentifier=hash',
      'authorityKeyIdentifier=keyid',
      '',
    ].join('\n'),
  )
  ssl(
    'x509',
    '-req',
    '-in',
    'test.csr',
    '-CA',
    'root.pem',
    '-CAkey',
    'root.key',
    '-days',
    '1',
    '-extfile',
    'extensions',
    '-out',
    'leaf.pem',
  )
  writeFileSync(
    join(cwd, 'chain.pem'),
    Buffer.concat(['leaf.pem', 'root.pem'].map((f) => readFileSync(join(cwd, f)))),
  )
}

function provenance() {
  certificates()
  const flags = ['--cert', 'chain.pem', '--key', 'key.pem']
  const jpeg = join(kit, 'optional/decode/tests/fixtures/baseline.jpg')
  const draft = [jpeg, '--out', 'draft.png', ...flags]
  run(sign, draft, false)
  assert.equal(existsSync(join(cwd, 'draft.png')), false)
  run(sign, ['--provisional-ai-draft', ...draft])
  const png = readFileSync(join(cwd, 'draft.png'))
  assert.ok(png.includes('c2pa.ai-disclosure') && !png.includes('eXIf'))
  const log = join(cwd, '試筆.jsonl')
  const input = run(scripts + 'tactile_paint.js', [
    '--id',
    'fan-kuan-travelers-1000',
    '--format',
    'chronicle',
  ])
  writeFileSync(log, input)
  const args = ['--chronicle', log, '--out', 'replay.png', ...flags]
  assert.match(String(run(sign, args)), /trust unverified/)
  run(sign, args, false)
  const verify = scripts + 'verify_chronicle_chain.js'
  assert.match(String(run(verify, [log, '--signed', 'replay.png'])), /OK 19 strokes/)
  run(verify, [log, '--signed', 'draft.png'], false)
  for (const [provider, label, policy] of [
    ['dhash64', 'dev.bynanci.atelier.soft-binding', 'allowed'],
    ['iscc', 'c2pa.soft-binding', 'constrained'],
  ]) {
    const name = provider + '.png'
    const command = ['--chronicle', log, '--out', name, ...flags, '--soft-binding', provider, '--tdm-policy', policy]
    if (policy === 'constrained') {
      run(sign, command, false)
      assert.equal(existsSync(join(cwd, name)), false)
      command.push('--tdm-constraint', '請先取得作者的書面授權')
    }
    assert.match(String(run(sign, command)), /no DRM/)
    const file = readFileSync(join(cwd, name))
    assert.ok(file.includes(label) && file.includes('cawg.training-mining') && !file.includes('cawg.identity'))
    const verified = String(run(verify, [log, '--signed', name]))
    assert.ok(verified.includes('CAWG TDM ' + policy) && verified.includes('signer trust unverified'))
  }
  const changed = readFileSync(join(cwd, 'replay.png'))
  const i = changed.indexOf('algorithmicMedia')
  assert.ok(i > 0)
  changed[i] ^= 1
  writeFileSync(join(cwd, 'changed.png'), changed)
  run(verify, [log, '--signed', 'changed.png'], false)
  assert.deepEqual(readFileSync(log), input)
  console.log('PASS offline AI draft, replay, CAWG policies, dHash and ISCC, untrusted chain, tamper and overwrite rejection')
}

try {
  const cases = new Map([
    ['decode', decode],
    ['voice', transcript],
    ['c2pa', provenance],
  ])
  const selected = process.argv.slice(2)
  for (const name of selected.length ? selected : cases.keys()) {
    assert.ok(cases.has(name), 'Unknown worker: ' + name)
    cases.get(name)()
  }
} finally {
  rmSync(cwd, { recursive: true, force: true })
}
