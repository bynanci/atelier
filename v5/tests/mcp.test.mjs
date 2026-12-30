import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import chronicle from '../../gallery/chronicle.js'

const root = fileURLToPath(new URL('../../dist/v5/', import.meta.url))
const server = join(root, 'mcp/atelier_mcp.mjs')
const query = join(root, 'skills/atelier/scripts/query_canon.mjs')
const iiif = join(root, 'skills/atelier/scripts/export_iiif.mjs')
const run = (entry, args, input = '') => execFileSync(process.execPath, [entry, ...args], { input, encoding: 'utf8' })
const hash = (text, format = 'hex') => createHash('sha256').update(text).digest(format)
const request = (method, params = {}, id = 1) => JSON.stringify({ jsonrpc: '2.0', method, params, id })
const exchange = frames => run(server, [], frames.join('\n') + '\n').trimEnd().split('\n')
const capabilities = { extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: ['text/html;profile=mcp-app'] } } }

// Recorded from query_canon.py at v4.1.1.
test('canon formatting, bilingual balancing, optional note and token byte parity', () => {
  for (const [args, digest] of [
    [['--emotion', 'solitude_distance', '--lang', 'both', '--limit', '3'], '4c53495bcf92f02b4cc0c19f01158c09aec02c486b990d05adae69ddc8a61e1f'],
    [['--describe', '媽媽的聲音是一顆紅色方塊。', '--format', 'json'], 'ae210f2f9bd2f54b7a2c27246fe46717cc91380dd6ab7a8d88d0461a37947ea7'],
    [['--format', 'dtcg', '--dtcg-compat', 'hex'], '93e38df650923c77ab2c552ce8d563048c7f67939484333838df564e92a7ff62'],
    [['--format', 'tailwind'], '51d1b50af68e6daabcec4b34fb32e19fa1967fcb61cb1d4d0fd9e35482fb2b97'],
  ]) assert.equal(hash(run(query, args)), digest)
  assert.equal(run(query, ['--describe', '-', '--format', 'json'], 'not lonely'), '[]\n')
  assert.equal(spawnSync(process.execPath, [query, '--describe', '-'], { input: '💭'.repeat(4097) }).status, 2)
})

test('stdio recovers after rejected frames and preserves integer syntax', () => {
  const id = '9'.repeat(4300)
  const ping = token => `{"jsonrpc":"2.0","method":"ping","id":${token}}`
  const args = '{"name":"atelier_query_canon","arguments":{"limit":1.0}}'
  const lines = exchange([
    '', '{"jsonrpc":"2.0","method":"notifications/initialized"}',
    'NaN', '1e999', ping(id + '0'), '['.repeat(129) + ']'.repeat(129),
    '{"jsonrpc":"2.0","id":1e999,"id":1,"method":"ping"}',
    ping('1e0'), ping('1.0'), ping('null'), ping('true'),
    `{"jsonrpc":"2.0","id":1,"method":"tools/call","params":${args}}`,
    request('ping', { quoted: ('{"\\').repeat(200) }, 0), ping(id),
  ])
  assert.equal(lines.pop(), `{"jsonrpc":"2.0","id":${id},"result":{}}`)
  const replies = lines.map(line => JSON.parse(line))
  assert.deepEqual(replies.slice(0, 9).map(r => r.error.code), Array(5).fill(-32700).concat(Array(4).fill(-32600)))
  assert.equal(replies[9].result.isError, true)
  assert.deepEqual(replies[10], { jsonrpc: '2.0', id: 0, result: {} })
})

test('MCP Apps use static CSP, public studies only and per-request modern opt-in', () => {
  const _meta = { 'io.modelcontextprotocol/clientCapabilities': capabilities }
  const uri = 'ui://atelier/studio'
  const description = '媽媽的聲音像紅色方塊，收據編號 353981'
  const lines = exchange([
    request('resources/read', { uri, _meta }),
    request('tools/call', { name: 'atelier_query_canon', arguments: { description }, _meta }),
    request('resources/read', { uri }),
    request('initialize', { capabilities }),
    request('tools/list'),
    request('tools/list', { _meta: { 'io.modelcontextprotocol/protocolVersion': '2026-07-28' } }),
    request('server/discover'),
    request('tools/list'),
  ])
  const replies = lines.map(line => JSON.parse(line))
  const html = replies[0].result.contents[0].text
  const program = html.match(/<script>(.*?)<\/script>/s)[1]
  assert.ok(html.includes(`script-src 'sha256-${hash(program, 'base64')}'`))
  assert.doesNotMatch(program, /AtelierV5|WebAssembly/)
  assert.doesNotMatch(lines[1], /353981|vts_entry_question/)
  assert.equal(replies[1].result._meta['dev.bynanci.atelier/works'].length, 1)
  assert.equal(replies[2].error.code, -32602)
  assert.deepEqual([4, 5, 7].map(index => replies[index].result.tools.length), [5, 4, 4])
})

test('IIIF exports supplied bytes and explicit hand vertices once, rejecting reuse', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'atelier-iiif-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const dest = join(dir, 'result'), hand = join(dir, 'hand.jsonl'), video = join(dir, 'film.webm')
  const image = join(root, 'skills/atelier/assets/seal.png')
  const log = chronicle.studio(128, 128)
  chronicle.appendMarks(log, [{ startMs: 0, samples: [[1, 2.25, 0, 0, 0, 0], [2, 4, 25, 256, 0, 0]] }], '#661242')
  writeFileSync(hand, await chronicle.serialize(log))
  writeFileSync(video, Buffer.from([26, 69, 223, 163]))
  const args = [dest, '--base', 'https://example.org/sheet', '--visible', image, '--include-hand', hand,
    '--video', video, '960', '540', '2', '--segment', '0.002', '1.125', '轉入暗處']
  run(iiif, args)
  assert.deepEqual(readFileSync(join(dest, 'visible.png')), readFileSync(image))
  assert.match(readFileSync(join(dest, 'marks.svg'), 'utf8'), /points="1,2\.25 2,4"/)
  const manifest = readFileSync(join(dest, 'manifest.json'), 'utf8')
  assert.doesNotMatch(manifest, /seal\.png/)
  assert.match(manifest, /film#t=0\.002,1\.125/)
  assert.equal(spawnSync(process.execPath, [iiif, ...args]).status, 2)
})
