#!/usr/bin/env node
// Release-only contract checks; this file is not included in the Skill ZIP.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { inflateRawSync } from 'node:zlib'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'

const root = resolve(fileURLToPath(new URL('..', import.meta.url)))
const read = (path) => readFileSync(resolve(root, path), 'utf8')
const json = (path) => JSON.parse(read(path))
const semverFrom = (path) => {
  const match = read(path).match(/^version\s*=\s*"([0-9]+\.[0-9]+\.[0-9]+)"/m)
  if (!match) throw Error(`${path}: missing package version`)
  return match[1]
}
const skillVersion = (text) => text.match(/^metadata:\s*\n\s+version:\s*"([^"]+)"/m)?.[1]
const channel = (path) => read(path).match(/^channel\s*=\s*"([^"]+)"/m)?.[1]
const fail = (message) => { throw Error(message) }

function zipEntries(path) {
  const bytes = readFileSync(resolve(root, path))
  let end = -1
  const lower = Math.max(0, bytes.length - 65557)
  for (let i = bytes.length - 22; i >= lower; i--) {
    if (bytes.readUInt32LE(i) === 0x06054b50) { end = i; break }
  }
  if (end < 0) fail(`${path}: ZIP end record missing`)
  const count = bytes.readUInt16LE(end + 10)
  let cursor = bytes.readUInt32LE(end + 16)
  const files = new Map()
  for (let i = 0; i < count; i++) {
    if (bytes.readUInt32LE(cursor) !== 0x02014b50) fail(`${path}: invalid central directory`)
    const method = bytes.readUInt16LE(cursor + 10)
    const compressed = bytes.readUInt32LE(cursor + 20)
    const size = bytes.readUInt32LE(cursor + 24)
    const nameSize = bytes.readUInt16LE(cursor + 28)
    const extraSize = bytes.readUInt16LE(cursor + 30)
    const commentSize = bytes.readUInt16LE(cursor + 32)
    const local = bytes.readUInt32LE(cursor + 42)
    const name = bytes.subarray(cursor + 46, cursor + 46 + nameSize).toString('utf8')
    const localName = bytes.readUInt16LE(local + 26)
    const localExtra = bytes.readUInt16LE(local + 28)
    const dataStart = local + 30 + localName + localExtra
    const packed = bytes.subarray(dataStart, dataStart + compressed)
    const data = method === 0 ? packed : method === 8 ? inflateRawSync(packed) : fail(`${path}: unsupported ZIP method ${method}`)
    if (data.length !== size) fail(`${path}: bad uncompressed length for ${name}`)
    if (files.has(name)) fail('Duplicate ZIP member ' + name)
    if (/\.(?:mjs|license)$/i.test(name)) fail('Unsupported deployed suffix ' + name)
    if (name.endsWith('.js') && data.includes('import.meta.dirname')) fail('Needs Node >18: ' + name)
    files.set(name, data)
    cursor += 46 + nameSize + extraSize + commentSize
  }
  return files
}

function main() {
  const version = json('package.json').version
  if (!/^\d+\.\d+\.\d+$/.test(version ?? '')) fail('package.json: strict semver required')
  const lock = json('package-lock.json')
  const checks = new Map([
    ['npm lock', lock.version],
    ['npm workspace lock', lock.packages[''].version],
    ['npm app lock', lock.packages.v5.version],
    ['harness/acceptance.json', json('harness/acceptance.json').atelier_version],
    ['package.json', version],
    ['v5/package.json', json('v5/package.json').version],
    ['engine/Cargo.toml', semverFrom('engine/Cargo.toml')],
    ['v5/optional/c2pa/Cargo.toml', semverFrom('v5/optional/c2pa/Cargo.toml')],
    ['v5/optional/decode/Cargo.toml', semverFrom('v5/optional/decode/Cargo.toml')],
    ['v5/optional/voice/Cargo.toml', semverFrom('v5/optional/voice/Cargo.toml')],
    ['skills/atelier/SKILL.md', skillVersion(read('skills/atelier/SKILL.md'))],
    ['plugin.json', json('plugin.json').version],
    ['.claude-plugin/plugin.json', json('.claude-plugin/plugin.json').version],
    ['gemini-extension.json', json('gemini-extension.json').version],
    ['server.json', json('server.json').version],
    ['mcp/atelier_mcp.py', read('mcp/atelier_mcp.py').match(/SERVER_INFO\s*=\s*\{[^}]*"version"\s*:\s*"([^"]+)"/)?.[1]],
    ['v5/core/files.ts', read('v5/core/files.ts').match(/export const version = '([^']+)'/)?.[1]],
    ['v5/pack.py', read('v5/pack.py').match(/^VERSION = "([^"]+)"/m)?.[1]],
  ])
  for (const name of ['voice', 'decode', 'c2pa']) {
    const path = 'v5/optional/' + name + '/Cargo.lock'
    const spec = read('v5/optional/' + name + '/Cargo.toml').match(/^name\s*=\s*"([^"]+)"/m)?.[1]
    const entry = read(path).split('[[package]]').find(s => s.includes('name = "' + spec + '"\n'))
    checks.set(path, entry?.match(/^version = "([^"]+)"/m)?.[1])
  }
  for (const [file, found] of checks) {
    if (found !== version) fail(`${file}: ${found ?? 'missing'} != ${version}`)
    console.log(`OK version ${file}: ${found}`)
  }
  if (channel('rust-toolchain.toml') !== '1.91.1' ||
      channel('v5/optional/c2pa/rust-toolchain.toml') !== '1.96.0')
    fail('Rust toolchains must remain split: core 1.91.1, optional C2PA 1.96.0')
  if (!read('Cargo.lock').includes('name = "atelier-engine"\nversion = "' + version + '"'))
    fail('Cargo.lock engine version drift')
  console.log('OK Rust toolchains: core 1.91.1, optional C2PA 1.96.0')
  const server = json('server.json')
  const pkg = server.packages?.find((x) => x.registryType === 'mcpb')
  if (!pkg || !pkg.identifier?.endsWith(`/v${version}/atelier.mcpb`) || !/^[a-f0-9]{64}$/.test(pkg.fileSha256 ?? ''))
    fail('server.json: MCPB URL or SHA-256 is invalid')

  const dir = 'dist/v5/'
  const toolkit = 'atelier-' + version + '.zip'
  const kit = zipEntries(dir + toolkit)
  const files = zipEntries(dir + 'atelier-skill.zip')
  const bundle = zipEntries(dir + 'atelier.mcpb')
  const launch = 'mcp/atelier_mcp.js'
  const manifest = JSON.parse(bundle.get('manifest.json'))
  if (manifest.version !== version || manifest.server.entry_point !== launch ||
      manifest.server.mcp_config.args[0] !== '$' + '{__dirname}/' + launch ||
      !bundle.get(launch)?.equals(kit.get(launch))) fail('Node MCP launcher drift')
  const license = Buffer.from(read('engine/SPECTRAL-LICENSE.txt').replace(/\r\n?/g, '\n'))
  for (const [label, zip, prefix, esm] of [
    ['kit', kit, '', ['optional', 'optional/semantic-lint', 'skills/atelier/scripts', 'mcp']],
    ['Skill', files, 'atelier/', ['atelier/scripts']],
    ['MCP', bundle, '', ['mcp']],
  ]) {
    if (!zip.get(prefix + 'SPECTRAL-LICENSE.txt')?.equals(license)) fail('Spectral license: ' + label)
    for (const folder of esm)
      if (JSON.parse(zip.get(folder + '/package.json')).type !== 'module') fail('ESM package: ' + folder)
  }
  for (const [name, data] of files)
    if (name.startsWith('atelier/scripts/') && !data.equals(kit.get('skills/' + name)))
      fail('Standalone / toolkit mismatch: ' + name)
  for (const name of ['atelier.html','atelier-skill.zip','atelier.mcpb','server.json'])
    if (!kit.get(name)?.equals(readFileSync(resolve(root, dir + name)))) fail('Toolkit mismatch: ' + name)
  for (const name of ['device-bench.html', 'hardware-matrix.json']) {
    const file = 'docs/quiet-studio/v6/' + name
    if (!kit.get(file)?.equals(readFileSync(resolve(root, file)))) fail('Device evidence mismatch: ' + name)
  }
  if (!kit.get('server.json').equals(readFileSync(resolve(root, 'server.json')))) fail('Registry manifest drift')
  if (!kit.get('atelier.html').includes(license)) fail('Single HTML missing Spectral license')
  const sums = [toolkit, 'atelier-skill.zip', 'atelier.mcpb', 'atelier.html', 'server.json']
    .map(name => awaitHash(readFileSync(resolve(root, dir + name))) + '  ' + name + '\n').join('')
  if (read(dir + 'SHA256SUMS.txt') !== sums) fail('Release digest inventory mismatch')
  console.log('OK toolkit, standalone Skill, HTML, MCPB, license notices and SHA256SUMS')
  const packagedSkill = files.get('atelier/SKILL.md')?.toString('utf8')
  if (!packagedSkill || skillVersion(packagedSkill) !== version) fail('Packaged SKILL.md version drift')
  if (!files.get('atelier/SKILL.md').equals(Buffer.from(read('skills/atelier/SKILL.md'))))
    fail('Packaged SKILL.md differs from the repository source byte-for-byte')
  const mcpb = readFileSync(resolve(root, 'dist/v5/atelier.mcpb'))
  if (mcpb.length >= 256000) fail('MCPB exceeds the 256,000 byte limit')
  const digest = awaitHash(mcpb)
  if (digest !== pkg.fileSha256) fail(`server.json MCPB SHA-256 mismatch: ${digest}`)
  const wasm = readFileSync(resolve(root, 'v5/vendor/engine.wasm'))
  if (wasm.length > 96 * 1024) fail(`Wasm engine exceeds 96 KiB: ${wasm.length} bytes`)
  console.log(`OK Skill ZIP: ${files.size} entries, byte-identical SKILL.md, no blocked suffixes, Node 18 ESM paths`)
  console.log(`OK Rust/Wasm: ${wasm.length} bytes; MCPB SHA-256 ${digest}`)
}

function awaitHash(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}

try { main() } catch (error) { console.error(`ERROR: ${error.message}`); process.exitCode = 1 }
