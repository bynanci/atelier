/** Timestamping is opt-in. Parsing pending receipts never invokes a calendar. */
import { createHash } from 'node:crypto'
import { existsSync, lstatSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { parseArgs } from 'node:util'
import { maxReceipt, readReceipt, rootBytes } from '../core/receipt.js'

export type State = 'INTERNAL_CHAIN_ONLY' | 'OTS_PENDING_RECEIPT' | 'OTS_CONFIRMED_AT_BLOCK'
const digest = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest()
function bounded(file: string, limit = maxReceipt) {
  const stat = lstatSync(file)
  if (!stat.isFile() || stat.size < 1 || stat.size > limit) throw Error('Expected a bounded regular file.')
  const data = readFileSync(file)
  if (data.length !== stat.size) throw Error('Receipt changed while reading.')
  return data
}
function invoke(binary: string, args: string[], cwd: string) {
  const result = spawnSync(binary, args, { cwd, encoding: 'utf8', timeout: 120_000, maxBuffer: 1024 * 1024 })
  if (result.error || result.status !== 0)
    throw Error('OpenTimestamps CLI unavailable or unsuccessful. Check your proof and Bitcoin node.')
  return `${result.stdout ?? ''}\n${result.stderr ?? ''}`
}
function withRoot<T>(root: string, run: (dir: string, source: string) => T) {
  const dir = mkdtempSync(join(tmpdir(), 'atelier-ots-'))
  try {
    const source = join(dir, 'chronicle-root.sha256')
    writeFileSync(source, rootBytes(root), { mode: 0o600, flag: 'wx' })
    return run(dir, source)
  } finally { rmSync(dir, { recursive: true, force: true }) }
}
function confirm(output: string, heights: Set<number>): State {
  // opentimestamps-client 0.7.2 logs success on stderr. Merely mentioning
  // "Bitcoin block" also occurs on verification errors and manual instructions.
  const lines = [...output.matchAll(/^Success! Bitcoin block (\d+) attests existence as of \d{4}-\d{2}-\d{2} [^\r\n]+$/gm)]
  if (lines.length !== 1 || !heights.has(Number(lines[0][1])))
    throw Error('No matching verified Bitcoin block in the OTS client response.')
  return 'OTS_CONFIRMED_AT_BLOCK'
}
function verify(root: string, proof: Buffer, binary: string): State {
  const { heights } = readReceipt(proof, digest(rootBytes(root)))
  if (!heights.size) return 'OTS_PENDING_RECEIPT'
  return withRoot(root, (dir, source) => {
    writeFileSync(source + '.ots', proof, { mode: 0o600, flag: 'wx' })
    return confirm(invoke(binary, ['verify', source + '.ots'], dir), heights)
  })
}
// A valid pending proof is just a calendar commitment. A one-byte change to
// an otherwise legal calendar URI can only be detected with a retained digest.
export function checkReceiptDigest(path: string, proof: Uint8Array, expected?: string): boolean {
  const actual = digest(proof).toString('hex')
  const pin = path + '.sha256'
  if (expected !== undefined && expected !== actual)
    throw Error('Receipt SHA-256 differs from the independent digest.')
  if (lstatSync(pin, {throwIfNoEntry:false})) {
    if (bounded(pin, 66).toString('utf8').replace(/\r?\n$/, '') !== actual)
      throw Error('Receipt SHA-256 differs from its companion digest.')
    return true
  }
  return expected !== undefined
}
export function verifyReceipt(root: string, path: string, binary = 'ots', expected?: string): State {
  const proof = bounded(path)
  const pinned = checkReceiptDigest(path, proof, expected)
  const state = verify(root, proof, binary)
  if (!pinned && state === 'OTS_PENDING_RECEIPT')
    throw Error('Pending receipt needs its .sha256 file or --expected-ots-sha256 from a trusted copy.')
  if (!pinned) console.error('Block verified. Supply a trusted digest for byte-for-byte receipt integrity.')
  return state
}

export async function main(args: string[]) {
  const { values: v } = parseArgs({ args, options: {
    root: { type: 'string' }, 'anchor-ots': { type: 'boolean' }, ots: { type: 'string' },
    out: { type: 'string' }, 'ots-bin': { type: 'string' }, 'self-test': { type: 'boolean' },
    'expected-ots-sha256': { type: 'string' }, help: { type: 'boolean', short: 'h' },
  } })
  if (v.help) {
    console.log('anchor_chronicle --root SHA256 --anchor-ots --out FILE.ots [--ots-bin PATH] | --root SHA256 --ots FILE.ots [--expected-ots-sha256 DIGEST] [--ots-bin PATH] | --self-test')
    return 0
  }
  if (v['self-test'] && args.length === 1) {
    const root = 'a'.repeat(64)
    const sample = Buffer.concat([
      Buffer.from('004f70656e54696d657374616d7073000050726f6f6600bf89e2e884e892940108', 'hex'),
      digest(rootBytes(root)), Buffer.from('0083dfe30d2ef90c8e020161', 'hex'),
    ])
    if (verify(root, sample, '') !== 'OTS_PENDING_RECEIPT' ||
        confirm('Success! Bitcoin block 900000 attests existence as of 2025-06-05 UTC', new Set([900000])) !== 'OTS_CONFIRMED_AT_BLOCK')
      throw Error('OpenTimestamps state regression')
    for (const reject of [
      () => rootBytes('x'.repeat(64)), () => verify('0'.repeat(64), sample, ''),
      () => verify(root, sample.subarray(0, -1), ''), () => confirm('Bitcoin block 900000 not found', new Set([900000])),
    ]) {
      try { reject() } catch { continue }
      throw Error('Invalid OpenTimestamps evidence accepted')
    }
    console.log('PASS OpenTimestamps v1 structure, pending, matched-block and root checks (offline fixtures)')
    return 0
  }
  const root = v.root, output = v.out, receipt = v.ots, pinned = v['expected-ots-sha256']
  if (!root || v['self-test'] || (v['anchor-ots'] ? !output || receipt !== undefined || pinned !== undefined : !receipt || output !== undefined))
    throw Error('Choose either --anchor-ots --out FILE.ots or --ots FILE.ots, with --root.')
  const binary = v['ots-bin'] || 'ots'
  if (output) {
    if (!output.endsWith('.ots') || existsSync(output) || existsSync(output + '.sha256'))
      throw Error('Choose new .ots and .ots.sha256 output paths.')
    const proof = withRoot(root, (dir, source) => {
      invoke(binary, ['stamp', source], dir)
      return bounded(source + '.ots')
    })
    const state = verify(root, proof, binary)
    const pin = digest(proof).toString('hex')
    writeFileSync(output, proof, { mode: 0o600, flag: 'wx' })
    try { writeFileSync(output + '.sha256', pin + '\n', { mode: 0o600, flag: 'wx' }) }
    catch (error) { rmSync(output, { force: true }); throw error }
    console.log(`${state} · SHA-256 ${pin}\nKeep a separate copy of this digest. Only a commitment derived from the 32-byte root was submitted.`)
    return 0
  }
  console.log(verifyReceipt(root, receipt!, binary, pinned))
  return 0
}
