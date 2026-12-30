// Explicit installation only. No toolkit or MCP invocation runs Cargo.
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, renameSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const args = process.argv.slice(2)
const offline = args.includes('--offline')
const tools = [...new Set(args.filter((arg) => arg !== '--offline'))]
if (!tools.length || tools.some((name) => !['decode', 'voice', 'c2pa'].includes(name))) {
  console.error('Usage: node optional/build.mjs [--offline] voice|decode|c2pa [...]')
  process.exit(2)
}
const bin = join(here, 'bin')
mkdirSync(bin, { recursive: true })
const stage = mkdtempSync(join(bin, '.build-'))
try {
  const workers = []
  for (const name of tools) {
    const cwd = join(here, name)
    const argv = ['build', '--locked', '--release', '--target-dir', 'target']
    if (offline) argv.push('--offline')
    const child = spawnSync('cargo', argv, { cwd, stdio: 'inherit' })
    if (child.error || child.status !== 0)
      throw Error('Cannot build atelier-' + name + '. See optional/' + name + '/README.md')
    const file = 'atelier-' + name + (process.platform === 'win32' ? '.exe' : '')
    copyFileSync(join(cwd, 'target/release', file), join(stage, file))
    workers.push(file)
  }
  for (const file of workers) {
    renameSync(join(stage, file), join(bin, file))
    console.log('Installed', join(bin, file))
  }
} finally {
  rmSync(stage, { recursive: true, force: true })
}
