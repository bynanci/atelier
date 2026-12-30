// Each distributed entry can run from an isolated extraction in an arbitrary cwd.
// Short-lived queries avoid linking the ESM facades of large built-ins.
// getBuiltinModule was added in Node 22.3. Retain the Node 22.0 path.
const { readFileSync } = process.getBuiltinModule?.('fs') ?? (await import('node:fs'))
const { resolve, join, sep } = process.getBuiltinModule?.('path') ?? (await import('node:path'))

export const version = '5.0.0'
const here = import.meta.dirname
const skill = here.endsWith(sep + 'scripts') && !here.endsWith(sep + 'v5' + sep + 'scripts')
const root = process.env.ATELIER_ROOT?.trim() || resolve(here, skill ? '../../..' : '..')
export const asset = (name: string): string => readFileSync(join(root, name), 'utf8')
export const reference = (name: string): string =>
  readFileSync(join(skill ? resolve(here, '..') : join(root, 'skills/atelier'), 'references', name), 'utf8')
export const canon = (): any[] => JSON.parse(reference('canon.json'))
