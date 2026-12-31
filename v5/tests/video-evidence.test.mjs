// Archive checks run entirely offline. To refresh the samples, use the
// measured movies and commands documented under docs/quiet-studio/v6.
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { inflateSync } from 'node:zlib'
import { test } from 'node:test'
import assert from 'node:assert/strict'

const contents = name => readFileSync(new URL('../../docs/quiet-studio/v6/' + name, import.meta.url), 'utf8')
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')
const sum = (rows, field) => rows.reduce((n,r) => n + Number(r[field]),0)
function table(name) {
  const [keys, ...rows] = contents(name + '.csv').trim().split(/\r?\n/).map(row => row.split(','))
  return rows.map(row => {
    assert.equal(row.length,keys.length)
    const record = Object.fromEntries(keys.map((key,i) => [key,row[i]]))
    assert.match(record.sha256, /^[0-9a-f]{64}$/)
    assert.equal(Number(record.holds),4)
    assert.equal(Number(record.interior_packets),0)
    assert.equal(Number(record.noisy_wait),0)
    assert.ok(Number(record.max_pts_error_us) < 1000)
    return record
  })
}

test('published video comparisons use the same moving tips, blank controls and wait windows', () => {
  const report = contents('README.md')
  const control = table('control')
  assert.equal(control.length,18)
  for (const [file,count] of Object.entries({'tune-av1':18, sweep:15, q0:12, rates:12})) {
    assert.equal(table(file).length,count)
  }
  for (const [file,codec] of [['video','av1'],['video','vp9'],['h264','h264'],['h264-detail','h264']]) {
    const runs = table(file).filter(r=>r.codec===codec)
    const refs = control.filter(r=>r.codec===codec)
    assert.equal(runs.length,12)
    assert.equal(refs.length,6)
    assert.equal(new Set(refs.map(r=>r.work)).size,3)
    assert.equal(new Set(refs.map(r=>r.work+r.fps)).size,6)
    for (const ref of refs) {
      const same = runs.filter(r=>r.work===ref.work && r.fps===ref.fps)
      assert.deepEqual(same.map(r=>r.scale),['1','2'])
      for (const r of same) {
        for (const k of ['chromium','active','blank','intentional_wait','frames']) assert.equal(r[k],ref[k])
      }
    }
    for (const group of [refs,runs.filter(r=>r.scale==='1')]) {
      assert.equal(sum(group,'frames'),2045)
      assert.equal(sum(group,'active'),1443)
      assert.equal(sum(group,'blank'),1447)
      assert.equal(sum(group,'intentional_wait'),1039)
      const noise = group.reduce((n,r)=>n+Number(r.blank_mean)*Number(r.blank),0) / sum(group,'blank')
      const metrics = [sum(group,'frozen'),Math.max(...group.map(r=>Number(r.longest_ms))),
        sum(group,'noisy_blank'),Number(noise.toFixed(6)),sum(group,'noisy_wait'),sum(group,'file_bytes')]
      const published = report.split('\n').filter(row=>row.startsWith('| [') && row.includes(']('+(group===refs?'control':file)+'.csv)'))
      const numbers = published.map(row=>row.split('|').slice(2,-1).map(v=>Number(v.replaceAll(',',''))))
      assert.ok(numbers.some(row=>row.length===metrics.length && row.every((value,i)=>value===metrics[i])),metrics)
    }
  }
})

test('independently recorded copies of the same profile share stable movie bytes', () => {
  const automatic = table('video')
  const target = (rows, ref) =>
    rows.filter(r => r.work===ref.work && r.fps===ref.fps && r.codec===ref.codec)
  for (const ref of table('q0').filter(r=>r.codec==='vp9')) {
    const same = target(automatic,ref)
    assert.deepEqual(same.map(r=>r.scale),['1','2'])
    for (const r of same) assert.equal(r.sha256,ref.sha256)
  }
  const rates = table('rates')
  for (const hint of ['','detail']) for (const intra of ['False','True']) {
    const same = rates.filter(r=>r.hint===hint && r.intra===intra)
    assert.deepEqual(same.map(r=>r.bitrate),['6000000','12000000','16000000'])
    assert.equal(new Set(same.map(r=>r.sha256)).size,1)
  }
  assert.equal(new Set(rates.map(r=>r.sha256)).size,4)
})

test('offline loupe preserves the three movie digests and recomputes all four luma planes', () => {
  const lens = contents('lens.html')
  assert.match(lens, /<link rel="icon" href="data:image\//)
  assert.match(lens, /default-src 'none'; img-src data:;/)
  assert(!lens.includes("'unsafe-inline'"))
  for (const tag of ['script','style']) {
    const body = lens.split('<'+tag+'>')[1].split('</'+tag+'>')[0]
    const expected = createHash('sha256').update(body).digest('base64')
    assert(lens.includes(tag+"-src 'sha256-"+expected+"'"))
  }
  const d = JSON.parse(lens.match(/<script type="application\/json" id="study">([^<]*)<\/script>/)[1])
  const {width:w,height:h,points} = d
  const size = w*h, stride = size*(points.length+1)
  const bytes = inflateSync(Buffer.from(d.data,'base64'),{maxOutputLength:2_000_000})
  assert.equal(bytes.length,4*stride)
  assert.equal(sha256(bytes),d.rawSHA256)
  const sources = ['h264-detail','video','h264'].map((name,i)=>{
    const [record] = table(name).filter(r=>r.work===d.id && r.scale==='1' &&
      r.codec===(i===1?'vp9':'h264') && Number(r.fps)===d.fps)
    assert.equal(record.chromium,d.chromium)
    return record.sha256
  })
  assert.deepEqual(d.sha256,sources)
  assert.equal(sum(points.slice(d.first,d.last+1),'duration'),d.duration)
  points.forEach(({x,y,changes},i)=>{
    if (!changes) return
    assert.ok(x>=14 && x<w-14 && y>=14 && y<h-14)
    const count = [0,1,2,3].map(k=>{
      let moved=0
      for(let dy=-14;dy<=14;dy++) for(let dx=-14;dx<=14;dx++){
        const j=k*stride+i*size+(y+dy)*w+x+dx
        moved+=Number(bytes[j]!==bytes[j+size])
      }
      return moved
    })
    assert.deepEqual(changes,count)
    if(i>=d.first && i<=d.last) assert.ok(count[0]>0 && !count[1] && count[2]>0)
  })
})

test('every measured seek has its own player observation and its original VFR wait', () => {
  const r = JSON.parse(contents('video.json'))
  assert.equal(r.movies.length,6)
  assert.equal(r.direct.path,'gpu-canvas')
  assert.equal(r.controls.microphoneRequests,0)
  assert.ok(r.webmTiming.naiveCollisions>0 && r.webmTiming.maxShiftUs < 1000)
  for (const m of r.movies) {
    assert.match(m.sha256,/^[0-9a-f]{64}$/)
    assert.equal(m.repeatSha256,m.sha256)
    assert.equal(m.pts[0],0)
    assert.equal(m.duration[0],2015000)
    assert.ok(m.inspection.maxPtsErrorUs<1000)
    assert.equal(m.inspection.packetCount,m.pts.length)
    m.pts.slice(1).forEach((t,i)=>assert.equal(t,m.pts[i]+m.duration[i]))
    for (const engine of ['chromium','firefox','webkit']) {
      const { seen } = m.playback[engine]
      assert.equal(seen.length,6)
      assert.ok(seen.some(s=>s.holdRGB))
      for (const s of seen) {
        if (s.holdRGB) assert.ok(s.holdRGB.max<=3)
        if (s.holdYUV) assert.equal(s.holdYUV.max,0)
      }
    }
  }
})

test('GPU calibration accepts two real poses and rejects black frames before the first mark', () => {
  const reference = JSON.parse(contents('video.json'))
  const second = JSON.parse(contents('video-fallback.json'))
  assert.notEqual(reference.browsers.chromium,second.browsers.chromium)
  assert.equal(reference.direct.rendered,2)
  assert.deepEqual(reference.direct.red,[255,0,255])
  assert.deepEqual(second.direct,{path:'rejected',rendered:0})
  assert.equal(reference.controls.context,'file')
  assert.equal(second.controls.context,'local route')
  for (const r of [reference,second]) {
    assert.equal(r.controls.microphoneRequests,0)
    const movie = r.movies.find(m=>m.format==='webm' && m.audio==='opus')
    assert.equal(movie.path,r===reference?'gpu-transfer':'canvas2d-fallback')
    assert.equal(r.blankTransfer.path,'canvas2d-fallback')
    const expected = movie.playback.chromium.seen
    const fallback = r.blankTransfer.playback.seen
    assert.equal(fallback.length,6)
    assert.deepEqual(fallback.map(s=>s.t),expected.map(s=>s.t))
    assert.deepEqual(fallback.map(s=>s.yuv),expected.map(s=>s.yuv))
    for (const s of fallback) {
      assert.match(s.yuv,/^[0-9a-f]{64}$/)
      const upper = s.t >= 2.015, lower = s.t >= 4.43
      assert.deepEqual(s.dark.map(v=>v<150),[upper,lower,upper,lower])
    }
  }
})
