// Each distributed entry can run from an isolated extraction in an arbitrary cwd.
// Short-lived queries avoid linking the ESM facades of large built-ins.
// getBuiltinModule was added in Node 22.3. Node 18 uses dynamic builtin imports.
const { readFileSync } = process.getBuiltinModule?.('fs') ?? (await import('node:fs'))
const { dirname, resolve, join, sep } = process.getBuiltinModule?.('path') ?? (await import('node:path'))
import { fileURLToPath } from 'node:url'
import type { Artwork } from './canon-types.js'

export const version = '6.0.0'
const here = dirname(fileURLToPath(import.meta.url))
const skill = here.endsWith(sep + 'scripts') && !here.endsWith(sep + 'v5' + sep + 'scripts')
const root = process.env.ATELIER_ROOT?.trim() || resolve(here, skill ? '../../..' : '..')
export const asset = (name: string): string => readFileSync(join(root, name), 'utf8')
export const reference = (name: string): string =>
  readFileSync(join(skill ? resolve(here, '..') : join(root, 'skills/atelier'), 'references', name), 'utf8')
export const canon = (): Artwork[] => JSON.parse(reference('canon.json'))
