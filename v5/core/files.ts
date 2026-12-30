// Each distributed entry can run from an isolated extraction in an arbitrary cwd.
import { readFileSync } from 'node:fs'
import { dirname, resolve, join, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

export const version = '5.0.0'
const here = dirname(fileURLToPath(import.meta.url))
const skill = here.endsWith(sep + 'scripts') && !here.endsWith(sep + 'v5' + sep + 'scripts')
const root = process.env.ATELIER_ROOT?.trim() || resolve(here, skill ? '../../..' : '..')
export const asset = (name: string): string => readFileSync(join(root, name), 'utf8')
export const reference = (name: string): string =>
  readFileSync(join(skill ? resolve(here, '..') : join(root, 'skills/atelier'), 'references', name), 'utf8')
export const canon = (): any[] => JSON.parse(reference('canon.json'))
