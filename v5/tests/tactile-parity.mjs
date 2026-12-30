// Extended release gate, run with node v5/tests/tactile-parity.mjs.
// Reference hashes come from v4.1.1 CPython 3.12.14, in the original canon order.
// For each work the three editions are 0, 777 and 9999. Packet JSON is parsed
// and compacted with JSON.stringify. Logs and text keep the original bytes.
// Frame hashes are concatenated as 32-byte digests, one per edition-zero stroke.
import { build } from 'esbuild'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'

const expected = {
  packets: '8f611a7522e32b1f8e65f2828f0b07746883e2e547e2458aa5f749b70d3abce7',
  logs: '8e4bfe09ba4957cfc41ed2cdf08490c75869fdb2eb6af0fe97211878c752e937',
  pngs: '9ef2a0c843953dd77c33391269a972ca0346651ef129c0b2532d63b143c6021b',
  profiles: 'de78f03396dcb810583dcc27b49729f7e0604746d7c14a1fdb4f94d2d9da9ad8',
  css: 'c6fe70efa7cadaeb198795c418a9474a12190878a624af98fd024c2238279a55',
  markdown: '49678103d69fe97d7d546527e838c6d4ffe28ac04673f5e7f455a2a194582517',
}
const full = !process.argv.includes('--quick')
const totals = Object.fromEntries(Object.keys(expected).map((k) => [k, createHash('sha256')]))
const root = fileURLToPath(new URL('../../', import.meta.url))
const folder = mkdtempSync(join(tmpdir(), 'atelier-parity-'))
process.env.ATELIER_ROOT = root
try {
  const outfile = join(folder, 'study.mjs')
  await build({
    platform: 'node',
    target: 'node22',
    format: 'esm',
    minify: true,
    bundle: true,
    loader: { '.wasm': 'binary' },
    outfile,
    stdin: {
      resolveDir: root,
      contents: `export {canon} from './v5/core/files.ts'
 export {default as chronicle} from "./v5/core/chronicle.ts"
 export {studyPacket,profileJSON,formatTactileCSS} from './v5/cli/study.ts'
 export {formatMarkdown} from './v5/cli/tactile-format.ts'
 export {frames} from './v5/cli/frames.ts'`,
    },
  })
  const t = await import(pathToFileURL(outfile))
  const { chronicle } = t
  const works = t.canon()
  assert.equal(works.length, 48)
  let n = 0
  for (const item of works) {
    totals.profiles.update(t.profileJSON(item))
    totals.css.update(t.formatTactileCSS(item))
    totals.markdown.update(t.formatMarkdown(item))
    for (const edition of [0, 777, 9999]) {
      const packet = t.studyPacket(item, edition, true)
      totals.packets.update(JSON.stringify(packet))
      const bytes = await chronicle.serialize(chronicle.study(item, packet, edition))
      totals.logs.update(bytes)
      if (!edition && full)
        for (const [, png] of t.frames(await chronicle.deserialize(bytes))) {
          totals.pngs.update(createHash('sha256').update(png).digest())
          n++
        }
    }
  }
  for (const [key, hash] of Object.entries(totals)) {
    if (key !== 'pngs' || full) assert.equal(hash.digest('hex'), expected[key], key)
  }
  assert.equal(n, full ? 912 : 0)
  console.log(
    'PASS 48 profiles, CSS and Markdown, 144 motion packets and JSONL logs' +
      (full ? ', 912 PNGs' : ' (quick mode)'),
  )
} finally {
  rmSync(folder, { recursive: true, force: true })
}
