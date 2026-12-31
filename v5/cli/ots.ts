/** Explicit OpenTimestamps bridge. No network call occurs unless --anchor-ots is present. */
import { existsSync, lstatSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { parseArgs } from 'node:util'

export type State = 'INTERNAL_CHAIN_ONLY' | 'OTS_PENDING_RECEIPT' | 'OTS_CONFIRMED_AT_BLOCK'
const rootBytes = (value: string) => {
  if (!/^[a-f0-9]{64}$/.test(value)) throw Error('Expected a lowercase 64-character chronicle SHA-256 root.')
  return Buffer.from(value, 'hex')
}
const stateFrom = (stdout: string, stderr: string): State => {
  const result = `${stdout}\n${stderr}`
  if (/bitcoin block|confirmed at block|timestamp is valid/i.test(result)) return 'OTS_CONFIRMED_AT_BLOCK'
  if (/pending|not yet|no timestamp|not confirmed/i.test(result)) return 'OTS_PENDING_RECEIPT'
  throw Error('OpenTimestamps returned no recognized verification state; refusing to infer one.')
}
function invoke(binary: string, args: string[], cwd: string) {
  const result = spawnSync(binary, args, { cwd, encoding: 'utf8', timeout: 120_000, maxBuffer: 1024 * 1024 })
  if (result.error || result.status !== 0)
    throw Error('OpenTimestamps CLI failed or is not installed; no receipt was accepted.')
  return { stdout: result.stdout ?? '', stderr: result.stderr ?? '' }
}
function privateRootFile(directory: string, root: string) {
  const source = join(directory, 'chronicle-root.sha256')
  writeFileSync(source, rootBytes(root), { mode: 0o600, flag: 'wx' })
  return source
}
function verify(root: string, receipt: string, binary: string): State {
  const directory = mkdtempSync(join(tmpdir(), 'atelier-ots-'))
  try {
    const source = privateRootFile(directory, root)
    const proof = source + '.ots'
    const stat = lstatSync(receipt)
    if (!stat.isFile() || stat.size < 1 || stat.size > 1024 * 1024) throw Error('Receipt is not a bounded regular file.')
    writeFileSync(proof, readFileSync(receipt), { mode: 0o600, flag: 'wx' })
    const info = readFileSync(proof)
    if (!info.length || info.length > 1024 * 1024) throw Error('Receipt is empty or exceeds 1 MiB.')
    const out = invoke(binary, ['verify', proof], directory)
    return stateFrom(out.stdout, out.stderr)
  } finally { rmSync(directory, { recursive: true, force: true }) }
}

/** Verify a receipt against the chronicle root. Passing a receipt is an explicit
 * opt-in to run the local OTS verifier, which may contact its calendar services. */
export function verifyReceipt(root: string, receipt: string, binary = 'ots'): State {
  rootBytes(root)
  if (typeof receipt !== 'string' || !receipt.trim()) throw Error('Expected an OpenTimestamps receipt path.')
  return verify(root, receipt, binary)
}

export async function main(args: string[]) {
  const { values: v } = parseArgs({ args, options: {
    root: { type: 'string' }, 'anchor-ots': { type: 'boolean' }, ots: { type: 'string' },
    out: { type: 'string' }, 'ots-bin': { type: 'string' }, 'self-test': { type: 'boolean' },
    help: { type: 'boolean', short: 'h' },
  } })
  if (v.help) {
    console.log('anchor_chronicle --root SHA256 --anchor-ots --out FILE.ots [--ots-bin PATH] | --root SHA256 --ots FILE.ots [--ots-bin PATH] | --self-test')
    return 0
  }
  if (v['self-test']) {
    if (rootBytes('a'.repeat(64)).length !== 32 || stateFrom('Pending receipt', '') !== 'OTS_PENDING_RECEIPT' ||
        stateFrom('Success! Bitcoin block 900000', '') !== 'OTS_CONFIRMED_AT_BLOCK')
      throw Error('OpenTimestamps state regression')
    try { rootBytes('x'.repeat(64)); throw Error('Invalid root accepted') } catch (error) {
      if (error instanceof Error && error.message === 'Invalid root accepted') throw error
    }
    console.log('PASS OpenTimestamps opt-in receipt states and 32-byte root checks')
    return 0
  }
  const root = v.root, outputPath = v.out, receiptPath = v.ots
  if (!root || Boolean(v['anchor-ots']) === Boolean(receiptPath) ||
      (v['anchor-ots'] && !outputPath) || (!v['anchor-ots'] && outputPath))
    throw Error('Choose either --anchor-ots --out FILE.ots or --ots FILE.ots, with --root.')
  const binary = v['ots-bin'] || 'ots'
  rootBytes(root)
  if (v['anchor-ots']) {
    if (!outputPath?.endsWith('.ots') || existsSync(outputPath)) throw Error('Choose a new .ots output path.')
    const directory = mkdtempSync(join(tmpdir(), 'atelier-ots-'))
    try {
      const source = privateRootFile(directory, root)
      const output = source + '.ots'
      invoke(binary, ['stamp', source], directory)
      const info = readFileSync(output)
      if (!info.length || info.length > 1024 * 1024) throw Error('OpenTimestamps did not write a bounded receipt.')
      writeFileSync(outputPath, info, { mode: 0o600, flag: 'wx' })
      console.log(`${verify(root, outputPath, binary)} · receipt saved. The calendar sees only a commitment derived from the 32-byte chronicle root; no image or stroke is sent.`)
    } finally { rmSync(directory, { recursive: true, force: true }) }
    return 0
  }
  console.log(verify(root, receiptPath!, binary))
  return 0
}
