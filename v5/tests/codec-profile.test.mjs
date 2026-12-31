import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'
import { schedule, muxTimeline, frameOptions, codecCandidates, firstSupported, coalesceVfrFrames, planDurationUs } from '../web/codec-profile.js'

test('video probes MP4 AV1→H.264→VP9 and WebM VP9→AV1 with quantizer first', async () => {
  const mp4 = codecCandidates('mp4', 640, 288, 30)
  assert.deepEqual([...new Set(mp4.map(x => x.codec))], ['av1', 'avc', 'vp9'])
  assert.deepEqual(mp4.slice(0, 2).map(x => x.config.bitrateMode), ['quantizer', 'variable'])
  assert.equal(mp4[0].config.latencyMode, 'quality')
  for (const { codec, config } of mp4)
    assert.equal(config.contentHint, codec === 'avc' && config.bitrateMode === 'variable' ? undefined : 'detail')
  assert(codecCandidates('mp4',640,404,60).every(p=>p.config.contentHint === 'detail'))
  assert.deepEqual([...new Set(codecCandidates('webm', 640, 288, 30).map(x => x.codec))], ['vp9', 'av1'])
  const attempts = []
  const chosen = await firstSupported('mp4', 640, 288, 30, async config => {
    attempts.push(config.codec + ':' + config.bitrateMode)
    return { supported: config.codec.startsWith('avc1') && config.bitrateMode === 'variable' }
  })
  assert.equal(chosen.codec, 'avc')
  assert.equal(chosen.config.bitrateMode, 'variable')
  assert.deepEqual(attempts.slice(0, 4), [
    'av01.0.16M.08:quantizer', 'av01.0.16M.08:variable',
    'avc1.420020:quantizer', 'avc1.420020:variable',
  ])
})

test('no local WebCodecs profile leaves the recorder free to choose PNG ZIP', async () => {
  assert.equal(await firstSupported('webm', 640, 288, 30, async () => ({ supported: false })), null)
})

test('unchanged pause poses collapse into one VFR frame duration', () => {
  const pose = (index, elapsed, visible) => ({ index, stage: 2, elapsed, visible })
  const plan = coalesceVfrFrames([
    { time: 0, moment: pose(0, 0, 1) },
    { time: 1000 / 30, moment: pose(0, 0, 1) },
    { time: 5000 / 30, moment: pose(0, 0, 1) },
    { time: 2000, moment: pose(1, 0, 2) },
  ], 30, 1)
  assert.equal(plan.items.length, 2)
  assert.equal(plan.timestampUs(1), 2_000_000)
  assert.equal(plan.durationUs(0), 2_000_000)
  assert.equal(plan.durationUs(1), 33_333)
  assert.equal(planDurationUs({ ...plan, count: plan.items.length }), 2_033_333)
  const moving = coalesceVfrFrames([
    { time: 0, moment: pose(0, 0, 1) },
    { time: 10, moment: pose(0, 10, 1) },
    { time: 20, moment: pose(0, 20, 2) },
  ], 30, 1)
  assert.equal(moving.items.length, 3)
})

test('the installed offline muxer is the reviewed subset with no network loader', () => {
  const read = path => readFileSync(new URL(path, import.meta.url))
  const src = read('../vendor/mediabunny.min.js')
  assert.equal(createHash('sha256').update(src).digest('hex'),
    'e167dccda77e4ec8c59b300d47e1ce86b05adea4899d93310be27357636da34e')
  assert.deepEqual(read('../../dist/v5/gallery/vendor/mediabunny.min.js'), src)
  assert.doesNotMatch(src.toString(), /\b(?:fetch\s*\(|XMLHttpRequest|WebSocket|WebTransport|import\s*\()/)
  assert.match(src.toString(), /canEncodeVideo:/)
})

test('real probe may reject an advertised profile and quantizers are codec specific', async () => {
  const tried = []
  const selected = await firstSupported('mp4',640,288,30, async config => ({supported:true,config}), async candidate => {
    tried.push(candidate.codec)
    if (candidate.codec === 'av1') throw Error('no packets')
    return candidate.codec === 'vp9'
  })
  assert.deepEqual(tried,['av1','av1','avc','avc','vp9'])
  assert.equal(selected.config.bitrate, undefined)
  assert.deepEqual(frameOptions(selected.config,true),{keyFrame:true,vp9:{quantizer:0}})
  for (const {codec,config} of codecCandidates('mp4',640,288,30)) {
    if (config.bitrateMode === 'quantizer') {
      assert(!('bitrate' in config))
      const q = frameOptions(config,true)[codec].quantizer
      assert.equal(q,{avc:16,av1:14,vp9:0}[codec])
      assert(frameOptions(config,true,2)[codec].quantizer <= q)
    } else {
      assert(config.bitrate > 0)
      assert.deepEqual(frameOptions(config,false),{keyFrame:codec==='avc'})
      assert.deepEqual(frameOptions({...config,width:1920,height:1080},false),{keyFrame:false})
    }
  }
  const stripped = await firstSupported('webm',640,288,30, async () => ({supported:true,config:{}}))
  assert.equal(stripped.config.bitrateMode, 'variable')
  assert.equal(await firstSupported('mp4',640,288,30, async config => ({supported:true,config}),async()=>false),null)
})

test('VFR mux retains sub-ms neighbours around a hold or rejects an unrepresentable clock', () => {
  const plan = pts => ({count:pts.length-1, timestampUs:i=>pts[i], durationUs:i=>pts[i+1]-pts[i]})
  const pts = [0, 1_516_667, 1_517_000, 3_532_000, 3_532_333, 3_565_667]
  const {packets,length} = muxTimeline(plan(pts),'webm')
  assert.deepEqual([...packets.keys()], pts.slice(0,-1))
  assert.equal(length,pts.at(-1))
  assert.deepEqual([...packets.values()].map(p=>p.timestamp),[0,1.516,1.517,3.532,3.533])
  assert.equal(packets.get(1_517_000).duration,2.015)
  for (const [time,p] of packets) {
    assert(p.duration>0)
    assert(Math.abs(p.timestamp*1e6-time)<1000)
    assert(Math.abs((p.timestamp+p.duration)*1e6-p.endUs)<1000)
  }
  const fast = plan([0, 100, 200, 30_000])
  assert.throws(()=>muxTimeline(fast,'webm'),/represent distinct/)
  assert.equal(muxTimeline(fast,'mp4').packets.size,3)
  for(const pts of [[1,1000],[0,200,200],[0,NaN],[0,1e15]])
    assert.throws(()=>muxTimeline(plan(pts),'mp4'),/timebase/)
})

function fakeClock(waits, lengths) {
  let duration = 0
  const items = waits.map((wait,index) => {
    const start = duration + wait
    duration = start + lengths[index]
    return {index,wait,start,end:duration}
  })
  return { items, duration, at(time, index) {
    const current = items[index ?? items.findLastIndex(e => e.start <= time)] ?? items[0]
    return {index:current.index, stage:2, elapsed:Math.max(0, Math.min(current.end,time)-current.start),
      visible:Number(time >= current.start)}
  } }
}

test('continuous and stepped pauses hold only the previous pose at exact microsecond boundaries', () => {
  const clock = fakeClock([2015,2015],[400,300])
  for (const fps of [8,12,24,30,60]) for (const speed of [.25,1,2,8]) for (const every of [0,1,2]) {
    const plan = schedule(clock,{every,fps,speed})
    assert.equal(plan.timestampUs(0),0)
    assert.equal(plan.at(0).visible,0)
    assert.equal(plan.durationUs(0),2_015_000 / speed)
    const end = every ? 4_030_000/speed + Math.round(Math.ceil(2/every)*1e6/fps) :
      4_730_000/speed + Math.round(1e6/fps)
    assert.equal(planDurationUs(plan),end)
    let i = 0
    while (i < plan.count && !plan.at(i).index) i++
    assert.equal(plan.at(i - 1).elapsed,400)
    assert.equal(plan.timestampUs(i),every ? 4_030_000/speed + (every===1 ? Math.round(1e6/fps) : 0) : 4_430_000/speed)
    for (let k=0; k<plan.count; k++) {
      assert(plan.durationUs(k) > 0)
      if (k) assert.equal(plan.timestampUs(k-1)+plan.durationUs(k-1),plan.timestampUs(k))
    }
    const dense = schedule(clock,{every,fps,speed,dense:true})
    assert.deepEqual(dense.at(dense.count-1),plan.at(plan.count-1))
    assert(Math.abs(planDurationUs(dense)-end) <= Math.ceil(5e5/fps)+1)
  }
})

test('a repeated final sample retains its tail, coincident landings are finite and malformed waits stop', () => {
  const moment = { index:0,stage:0,elapsed:0,visible:1 }
  const plan = coalesceVfrFrames([0,3015,5030].map(time=>({time,moment})),30,1)
  assert.equal(plan.durationUs(0),5_063_333)
  assert.equal(schedule(fakeClock([0,0,0],[0,0,0])).at(0).index,2)
  assert.equal(schedule(fakeClock([2015,2015,2015],[0,0,0])).count,4)
  assert.throws(()=>schedule(fakeClock([999_999_999],[0])),/budget/)
  assert.throws(()=>schedule(fakeClock([Infinity],[0])),/clock|timing/)
  assert.throws(()=>coalesceVfrFrames([0,2,1].map(time=>({time,moment})),30,1),/monotonic/)
})

// Compile the actual browser implementation with the workspace's development
// compiler. No browser or model is needed to inject a slow sink or a bad codec.
async function recorderUnderTest() {
  const {outputFiles} = await build({
    entryPoints:[fileURLToPath(new URL('../web/recorder.ts',import.meta.url))],
    write:false,bundle:true,format:'esm',platform:'browser',
  })
  const { recorder } = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'))
  return recorder(null)
}

test('codec lookahead, pending writes, abort and dropped packets are bounded', async () => {
  const {encodeFrames} = await recorderUnderTest()
  for (const mode of ['buffered','queued','missing','canceled','sink-error']) {
    let peak=0, created=0,closed=0, sent=0, written=0, inSink=0, outstanding=0
    const abort = new AbortController()
    class Encoder extends EventTarget {
      state='unconfigured'
      encodeQueueSize=0
      held=[]
      constructor({output}) {super(); this.output=output}
      configure(){this.state='configured'}
      encode(frame,options) {
        sent++
        peak=Math.max(peak,++this.encodeQueueSize)
        outstanding=Math.max(outstanding,sent-written)
        if (mode==='canceled' && sent===4) return queueMicrotask(()=>abort.abort())
        this.held.push([frame,options])
        if (mode==='queued') setImmediate(()=>this.release())
        else {this.encodeQueueSize--;this.dispatchEvent(new Event('dequeue'))}
      }
      release() {
        if (!this.held.length) return
        const [f] = this.held.shift()
        if (mode==='queued') {this.encodeQueueSize--; this.dispatchEvent(new Event('dequeue'))}
        if (mode!=='missing') this.output(f,{})
      }
      async flush(){while(this.held.length)this.release()}
      close(){this.state='closed'}
    }
    class Frame {
      constructor(_,init){created++; Object.assign(this,init)}
      close(){closed++}
    }
    const run = encodeFrames({
      count:65,fps:30,config:{codec:'vp09.00.10.08'},signal:abort.signal,render:i=>i,
      runtime:{VideoEncoder:Encoder,VideoFrame:Frame},
      async write() {
        assert.equal(++inSink,1)
        await new Promise(resolve=>setImmediate(resolve))
        inSink--
        if (mode==='sink-error') throw Error('sink')
        written++
      },
    })
    if (mode==='canceled') await assert.rejects(run, {name:'AbortError'})
    else if (mode==='missing') await assert.rejects(run,/dropped/)
    else if (mode==='sink-error') await assert.rejects(run,/sink/)
    else { await run; assert.equal(written,65) }
    assert(peak <= 4 && outstanding <= 16)
    assert.equal(closed,created)
  }
})
