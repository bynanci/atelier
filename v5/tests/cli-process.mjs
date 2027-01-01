// A stuck synchronous child blocks node:test's own timer. Put the bound on
// the operating-system process, including calls expected to exit with errors.
import { spawnSync } from 'node:child_process'
import { basename } from 'node:path'
import assert from 'node:assert/strict'

export function invoke(entry, args, { input, encoding, timeout = 60_000 } = {}) {
  const result = spawnSync(process.execPath, [entry, ...args], {
    input, encoding, timeout, killSignal: 'SIGKILL',
    stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
  })
  if (result.error || result.signal) {
    const reason = result.error?.code === 'ETIMEDOUT' ? `timed out after ${timeout} ms` :
      result.error?.code ?? result.signal
    // Never print the description, input file paths or MCP frames.
    const flags = args.filter(arg => /^--[\w-]+$/.test(arg))
    throw Error(`${basename(entry)} ${flags.join(' ') || '(no flags)'} ${reason}`)
  }
  return result
}

export function stdout(entry, args, options) {
  const result = invoke(entry, args, options)
  assert.equal(result.status, 0, String(result.stderr ?? ''))
  return result.stdout
}
