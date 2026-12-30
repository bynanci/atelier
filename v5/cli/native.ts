// Optional executables are installed explicitly. Never resolve a worker via the
// caller's cwd, PATH, a media filename, or ATELIER_ROOT (a data override).
import { spawnSync } from 'node:child_process'
import { lstatSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

type Worker = 'voice' | 'decode' | 'c2pa'
const here = dirname(fileURLToPath(import.meta.url))
const script = basename(here) === 'scripts'
const optional = script ? join(here, '../../../optional') : join(here, '..')

export function executable(name: Worker) {
  const dir = process.env.ATELIER_NATIVE_DIR
  if (dir !== undefined && !isAbsolute(dir)) throw Error('ATELIER_NATIVE_DIR must be an absolute path')
  if (!dir && script && !here.endsWith(sep + join('skills', 'atelier', 'scripts')))
    throw Error('For a standalone Skill, set ATELIER_NATIVE_DIR to the installed optional/bin directory')
  const file = 'atelier-' + name + (process.platform === 'win32' ? '.exe' : '')
  const path = join(dir ?? join(optional, 'bin'), file)
  if (!lstatSync(path, { throwIfNoEntry: false })?.isFile())
    throw Error(
      `Missing optional ${file}. Run node optional/build.mjs ${name} in the toolkit or set ATELIER_NATIVE_DIR.`,
    )
  return path
}

export function companion(name: 'voice' | 'c2pa', args: string[]) {
  const voice = name === 'voice'
  const entry = voice ? 'query_canon.mjs' : 'verify_chronicle_chain.mjs'
  const flag = voice ? '--query' : '--verifier'
  if (args.some((arg) => /^(?:--query|--node|--verifier)(?:=|$)/.test(arg)))
    throw Error('The launcher supplies its own Node and script paths')
  const scripts = script ? here : join(optional, '../skills/atelier/scripts')
  const child = spawnSync(
    executable(name),
    ['--node', process.execPath, flag, join(scripts, entry), ...args],
    { stdio: 'inherit', windowsHide: true },
  )
  if (child.error || child.status === null) throw Error(`Cannot run atelier-${name} on this system`)
  return child.status
}
