import { parseArgs } from 'node:util'
import { companion } from './native.js'
import { readLog, finalPNG } from './frames.js'
import chronicle from '../core/chronicle.js'
import { verifyReceipt } from './ots.js'

async function test() {
  const log = chronicle.studio(100, 80, '#ABCDEF')
  const stroke = { samples: [[3.25, 19, 0, 112, 3, 0]], colour: '#924721', startMs: 0 }
  chronicle.appendMarks(log, [stroke, { ...stroke, startMs: 90 }])
  const raw = await chronicle.serialize(log)
  const { root } = await chronicle.deserialize(raw)
  for (const data of [
    raw.slice(0, -1),
    raw.replace('924721', '824721'),
    raw.replace('"count":2', '"count":9'),
  ]) {
    try {
      await chronicle.deserialize(data, root)
    } catch {
      continue
    }
    throw Error('An altered chronicle was accepted')
  }
  console.log('PASS SHA-256 chain, edited records, missing seal and pinned-root controls')
}
export async function main(args: string[]) {
  const { positionals, values: v } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      'expected-root': { type: 'string' },
      signed: { type: 'string' },
      ots: { type: 'string' },
      'expected-ots-sha256': { type: 'string' },
      'ots-bin': { type: 'string' },
      'self-test': { type: 'boolean' },
      'replay-data': { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
  })
  if (v.help) {
    console.log('verify_chronicle_chain FILE [--expected-root SHA256] [--signed PNG] [--ots FILE.ots [--expected-ots-sha256 DIGEST] [--ots-bin PATH]] | --self-test')
    return 0
  }
  if (v['self-test'] && args.length === 1) {
    await test()
    return 0
  }
  if (positionals.length !== 1 || v['self-test']) throw Error('Choose a JSONL file')
  if (v.signed !== undefined && (!v.signed.trim() || v['replay-data']))
    throw Error('Signature verification requires a file and cannot be combined with replay export')
  if ((v.ots !== undefined && (!v.ots.trim() || v['replay-data'])) || ((v['ots-bin'] !== undefined || v['expected-ots-sha256'] !== undefined) && !v.ots))
    throw Error('OTS receipt verification requires --ots FILE.ots and cannot be combined with replay export')
  if (v['expected-root'] !== undefined && !/^[0-9a-f]{64}$/.test(v['expected-root']))
    throw Error('Expected a lowercase SHA-256 digest')
  try {
    const log = await readLog(positionals[0], v['expected-root'])
    if (v['replay-data']) {
      // Local C2PA bridge receives only validated dimensions, attribution and replay.
      const { width, height, schema } = log.header
      console.log(
        JSON.stringify([
          { width, height, schema },
          log.strokes.map(({ origin }) => ({ origin })),
          log.root,
          finalPNG(log).toString('base64'),
        ]),
      )
      return 0
    }
    if (v.signed) {
      if (companion('c2pa', ['verify', positionals[0], v.signed, log.root]) !== 0)
        throw Error('Check the embedded credential and the replay.')
    }
    const timestamp = v.ots
      ? verifyReceipt(log.root, v.ots, v['ots-bin'] || 'ots', v['expected-ots-sha256'])
      : 'INTERNAL_CHAIN_ONLY'
    if (timestamp === 'INTERNAL_CHAIN_ONLY' && !v.signed && v['expected-root'] === undefined)
      console.log('Internal consistency only. An unsigned seal can be recomputed.')
    console.log(timestamp)
    console.log(`OK ${log.strokes.length} strokes, SHA-256 ${log.root}`)
    return 0
  } catch (error) {
    console.error('Verification failed:', (error as Error).message)
    return 1
  }
}
