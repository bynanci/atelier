import {
  readFileSync,
  openSync,
  closeSync,
  fstatSync,
  mkdirSync,
  writeFileSync,
  mkdtempSync,
  renameSync,
  rmSync,
  lstatSync,
} from 'node:fs'
import { join, dirname, extname } from 'node:path'
import { createHash } from 'node:crypto'
import { parseArgs } from 'node:util'
import chronicle from '../core/chronicle.js'
import * as recorder from '../core/zip.js'
import surface from '../web/wetfield.js'
import { archive, type Session } from '../core/archive.js'
import { checkReceiptDigest } from './ots.js'
import { maxReceipt } from '../core/receipt.js'

const A = archive({ chronicle, recorder, surface })
function read(path: string, limit: number) {
  const fd = openSync(path, 'r')
  try {
    const stat = fstatSync(fd)
    if (!stat.isFile() || stat.size > limit) throw Error('Archive input size or type')
    const data = readFileSync(fd)
    if (data.length !== stat.size) throw Error('Archive input changed')
    return data
  } finally {
    closeSync(fd)
  }
}
function extract(bytes: Uint8Array<ArrayBuffer>, path: string) {
  // Call only after the rebuilt notebook matched in full, including its filenames.
  const folder = mkdtempSync(join(dirname(path), '.atelier-'))
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  try {
    for (let i = 0; view.getUint32(i, true) === 0x04034b50; ) {
      const length = view.getUint32(i + 18, true),
        start = i + 30 + view.getUint16(i + 26, true)
      const name = new TextDecoder().decode(bytes.subarray(i + 30, start))
      if (!/^(?:data\/\d{3}\/)?[a-z0-9.-]+$/.test(name)) throw Error('Invalid path')
      const file = join(folder, name)
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, bytes.subarray(start, start + length), { flag: 'wx' })
      i = start + length
    }
    if (lstatSync(path, { throwIfNoEntry: false })) throw Error('Destination exists')
    renameSync(folder, path)
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
}
export async function main([command, path, ...args]: string[]) {
  if (command === '--help') {
    console.log(
      'pack FILE --session START END LOG [--attach NUMBER FILE (.png|.jpg|.json|.mp4|.webm|.txt|.ots)] | verify FILE [--sha256 DIGEST] [--extract DIR]',
    )
    return 0
  }
  if (!path) throw Error('Choose an archive')
  let bytes: Uint8Array<ArrayBuffer>,
    sessions: Session[] = []
  if (command === 'pack') {
    let budget = A.limit
    function next() {
      const value = args.shift()
      if (value === undefined) throw Error('Incomplete session')
      return value
    }
    const attach: [number, string][] = []
    while (args.length) {
      switch (next()) {
        case '--session': {
          if (sessions.length >= A.maxSessions) throw Error('Too many sessions')
          const start = next(),
            end = next(),
            log = read(next(), Math.min(budget, chronicle.MAX_BYTES))
          budget -= log.length
          sessions.push({ start, end, files: { 'chronicle.jsonl': log } })
          break
        }
        case '--attach':
          attach.push([Number(next()) - 1, next()])
          break
        default:
          throw Error('Unknown archive argument')
      }
    }
    const names: Record<string, string> = {
      '.png': 'still.png',
      '.jpg': 'still.jpg',
      '.jpeg': 'still.jpg',
      '.json': 'surface.json',
      '.mp4': 'film.mp4',
      '.webm': 'film.webm',
      '.txt': 'note.txt',
      '.ots': 'chronicle.ots',
    }
    for (const [number, source] of attach) {
      const name = names[extname(source).toLowerCase()],
        files = sessions[number]?.files
      if (!name || !files || Object.hasOwn(files, name)) throw Error('Invalid attachment')
      files[name] = read(source, Math.min(budget, name === 'chronicle.ots' ? maxReceipt : chronicle.MAX_BYTES))
      if (name === 'chronicle.ots' && !checkReceiptDigest(source, files[name]))
        console.error('Archiving an unpinned receipt. The archive preserves the bytes provided now.')
      budget -= files[name].length
    }
    bytes = new Uint8Array(await (await A.pack(sessions)).arrayBuffer())
    writeFileSync(path, bytes, { flag: 'wx', mode: 0o600 })
  } else if (command === 'verify') {
    const { values } = parseArgs({
      args,
      options: { sha256: { type: 'string' }, extract: { type: 'string' } },
    })
    bytes = read(path, A.limit)
    if (values.sha256 !== undefined && values.sha256 !== digest(bytes)) throw Error('Digest mismatch')
    sessions = await A.verify(bytes)
    if (values.extract) extract(bytes, values.extract)
  } else throw Error('Choose pack or verify')
  console.log(`OK  ${sessions.length} sessions  ${bytes.length} bytes  SHA-256  ${digest(bytes)}`)
  return 0
}
function digest(data: Uint8Array) {
  return createHash('sha256').update(data).digest('hex')
}
