import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { evidence, status, ready, releaseStatus } from './ingest-device-evidence.mjs'
import { adapterName, softwareName, browserPlatform } from '../web/device-rules.js'

const here = dirname(fileURLToPath(import.meta.url))
const directory = 'docs/quiet-studio/v6/'
const read = path => readFileSync(join(here,'../..',path),'utf8')
const command = (...args) => spawnSync(process.execPath,[join(here,'ingest-device-evidence.mjs'),...args],{encoding:'utf8'})
async function web(entry) {
  const {outputFiles} = await build({entryPoints:[join(here,'../web',entry+'.ts')],
    bundle:true,format:'esm',platform:'browser',target:'es2022',write:false})
  return import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'))
}

// All invented measurements below live in memory or a disposable directory.
// No test writes to the release matrix or samples a participant.
function fixture(ms=8) {
  const wet = {format:'rgba16float',width:1920,height:1080,warmupSteps:30,measuredSteps:120,
    p50Ms:ms,p95Ms:ms+1.5,readbackMs:17,bufferBytesEstimate:192737280,deviceLost:false}
  return {
    schema:'atelier.device-bench.v1',version:'6.0.0',
    platform:{os:'macOS',browser:'Safari 26.1',adapter:'Apple M3 Pro',isSoftwareAdapter:false},
    wetfield1080p:wet,wetfield8bit:{...wet,format:'rgba8unorm',bufferBytesEstimate:182476800},
    playback:{mp4AacPlayable:true,webmOpusPlayable:true,longHoldSeekDriftMs:1,maxRgbChannelDelta:3,mp4Seeks:6,webmSeeks:6},
  }
}
function other() {
  return {...fixture(6.9),platform:{os:'Windows',browser:'Chrome 151',adapter:'NVIDIA GeForce RTX 4070',isSoftwareAdapter:false}}
}
function work(t) {
  const root=mkdtempSync(join(tmpdir(),'atelier-device-'))
  t.after(()=>rmSync(root,{force:true,recursive:true}))
  const input=join(root,'離線 1.json'),out=join(root,'matrix.json')
  const ingest=(d,path=out)=>{
    writeFileSync(input,JSON.stringify(d))
    return command('--ingest',input,'--out',path)
  }
  return {input,out,ingest}
}

test('the release threshold distinguishes a cap, a lost device and a real 1080p pass',()=>{
  for (const [p50,result] of [[7.9,'PASS_1080P'],[8,'PASS_1080P'],[8.001,'RECOMMEND_720P_CAP'],
    [16,'RECOMMEND_720P_CAP'],[16.001,'FAIL']]) assert.equal(status(evidence(fixture(p50))),result)
  for(const key of ['wetfield1080p','wetfield8bit']) {
    const d=fixture()
    d[key].deviceLost=true
    assert.equal(status(evidence(d)),'FAIL')
    assert.equal(ready([d,other()]),false)
  }
})

test('only a different physical model plus real macOS Safari MP4/AAC can clear the gate',()=>{
  const d=fixture()
  assert.equal(ready([d,other()]),true)
  assert.equal(ready([d,fixture(4)]),false)
  assert.equal(ready([d,{...d,platform:{...d.platform,adapter:'Apple GPU',browser:'Chrome 150'}}]),false)
  assert.equal(ready([d,{...other(),platform:{...other().platform,adapter:d.platform.adapter}}]),false)
  assert.equal(ready([d,{...other(),wetfield1080p:fixture(12).wetfield1080p}]),true)
  assert.equal(ready([d,{...other(),playback:{...other().playback,
    mp4AacPlayable:false,mp4Seeks:0,webmOpusPlayable:false,webmSeeks:0}}]),false)
  for(const patch of [{browser:'Safari 25.0'},{browser:'Chrome 152'},{os:'iPadOS 26'},{os:'Linux'}]) {
    assert.equal(ready([{...d,platform:{...d.platform,...patch}},other()]),false)
  }
  for(const patch of [{mp4AacPlayable:false},{longHoldSeekDriftMs:41},{maxRgbChannelDelta:33}]) {
    assert.equal(ready([{...d,playback:{...d.playback,...patch}},other()]),false)
  }
  for (const patch of [{longHoldSeekDriftMs:40.01},{maxRgbChannelDelta:33}]) {
    assert.equal(ready([d,{...other(),playback:{...other().playback,...patch}}]),false)
  }
  assert.equal(ready([d,{...other(),platform:{...other().platform,os:'Linux'}}]),true)
})

test('CLI merges deterministically, deduplicates repeats and fails closed for release only', t=>{
  const {out,ingest}=work(t)
  const first=ingest(fixture())
  assert.equal(first.status,0,first.stderr)
  assert.match(first.stdout,/PASS_1080P/)
  assert.match(first.stdout,/PENDING/)
  assert.equal(command('--check',out).status,0)
  assert.equal(command('--check',out,'--require-ready').status,1)
  const second=ingest(other())
  assert.equal(second.status,0,second.stderr)
  assert.match(second.stdout,/READY/)
  const original=readFileSync(out)
  assert.equal(ingest(fixture()).status,0)
  assert.deepEqual(readFileSync(out),original)
  const copy=out+'.second'
  assert.equal(ingest(other(),copy).status,0)
  assert.equal(ingest(Object.fromEntries(Object.entries(fixture()).reverse()),copy).status,0)
  assert.deepEqual(readFileSync(copy),original)
  assert.equal(command('--check',copy,'--require-ready').status,0)
  assert.match(ingest(fixture(9)).stdout,/RECOMMEND_720P_CAP/)
})

test('the release gate requires a version-note resolution cap when 1080p is 8–16 ms',()=>{
  const devices=[fixture(12),other()]
  const note='建議解析度上限為 1280 × 720。'
  assert.deepEqual(releaseStatus(devices,''),{ready:false,label:'PENDING · document 1280 × 720 cap'})
  assert.deepEqual(releaseStatus(devices,note),{ready:true,label:'READY · RECOMMEND_720P_CAP'})
  assert.equal(releaseStatus([fixture(17),other()],note).ready,false)
  assert.equal(releaseStatus([],note).ready,false)
})

test('a submitted matrix is atomic and browser observations are not hardware passes', t=>{
  const {out,ingest}=work(t)
  const a=other(), b=other()
  b.platform.browser='Edge 151'
  a.wetfield1080p=fixture(16.00001).wetfield1080p
  b.wetfield1080p=fixture(33.5).wetfield1080p
  const batch={schema:'atelier.hardware-matrix.v1',version:'6.0.0',devices:[b,a,b]}
  const result=ingest(batch)
  assert.equal(result.status,0,result.stderr)
  assert.match(result.stdout,/2 observations, 0 meet latency and playback limits/)
  assert.match(result.stdout,/16\.00001 .*FAIL/)
  assert.equal(command('--check',out,'--require-ready').status,1)
  const original=readFileSync(out)
  assert.deepEqual(JSON.parse(original).devices,[a,b])
  assert.equal(ingest({...batch,devices:[a,b]}).status,0)
  assert.deepEqual(readFileSync(out),original)
  for(const invalid of [
    {...batch,version:'5.0.1'}, {...batch,devices:[]}, {...batch,extra:true},
    {...batch,devices:[fixture(),{...a,platform:{...a.platform,isSoftwareAdapter:true}}]},
    {...batch,devices:[fixture(),{...b,privateField:'not for output'}]},
  ]) {
    const failure=ingest(invalid)
    assert.equal(failure.status,2)
    assert.doesNotMatch(failure.stderr,/not for output/)
    assert.deepEqual(readFileSync(out),original)
  }
  assert.equal(ingest(fixture()).status,0)
  assert.equal(command('--check',out,'--require-ready').status,1)
  assert.equal(ingest(other()).status,0)
  assert.equal(command('--check',out,'--require-ready').status,0)
  assert.equal(JSON.parse(readFileSync(out)).devices.length,4)
})

test('the offline wet-field verdict follows the CLI without counting incomplete runs',async()=>{
  const {measurementVerdict}=await web('device-bench')
  for (const ms of [8,8.001,16,16.001,29.2,36.9]) {
    const d=fixture(ms)
    assert.equal(measurementVerdict(d.platform,d),status(evidence(d)))
  }
  const d=fixture()
  assert.equal(measurementVerdict(null,d),'INCOMPLETE')
  assert.equal(measurementVerdict({...d.platform,isSoftwareAdapter:true},d),'INCOMPLETE')
  d.wetfield8bit.measuredSteps=119
  assert.equal(measurementVerdict(d.platform,d),'INCOMPLETE')
  d.wetfield8bit.deviceLost=true
  assert.equal(measurementVerdict(d.platform,d),'LOST')
})

test('malformed or software inputs exit 2 and cannot corrupt an existing matrix', t=>{
  const {out,ingest}=work(t)
  assert.equal(ingest(other()).status,0)
  const original=readFileSync(out)
  for(const change of [
    d=>d.platform.isSoftwareAdapter=true, d=>delete d.platform.adapter,
    d=>d.platform.adapter='Microsoft Basic Render Driver', d=>delete d.playback,d=>delete d.wetfield8bit,
    d=>d.wetfield1080p.measuredSteps=119,d=>d.wetfield1080p.width=1280,
    d=>d.wetfield1080p.height=1920,d=>d.platform.host='private.test',
  ]) {
    const d=fixture()
    change(d)
    const result=ingest(d)
    assert.equal(result.status,2,result.stdout)
    assert.doesNotMatch(result.stderr+result.stdout,/private\.test/)
    assert.deepEqual(readFileSync(out),original)
  }
  const matrix=JSON.parse(original)
  matrix.devices[0].platform.adapter='SwiftShader'
  writeFileSync(out,JSON.stringify(matrix))
  assert.equal(command('--check',out).status,2)
  assert.equal(ingest(fixture()).status,2)
  assert.deepEqual(JSON.parse(readFileSync(out)),matrix)
  writeFileSync(out,'{')
  assert.equal(command('--check',out).status,2)
})

test('software, fallback adapters, invalid numbers and unexpected identifying fields are rejected',()=>{
  for(const value of ['Google SwiftShader','lLvMpIpE (LLVM 20)', 'lavapipe','Microsoft Basic Render Driver','Swift Shader']) {
    for(const key of ['architecture','description','vendor','device']) assert.ok(softwareName({[key]:value}))
    const d=fixture()
    d.platform.adapter=value
    assert.throws(()=>evidence(d))
  }
  assert.ok(softwareName({isFallbackAdapter:true,description:'Apple GPU'}))
  assert.ok(softwareName({},true))
  assert.equal(softwareName({isFallbackAdapter:false,vendor:'amd'}),'')
  for (const change of [
    d=>d.schema='wrong', d=>d.version='5.0.1',d=>d.platform.isSoftwareAdapter='false',
    d=>d.platform.os='macOS 11.22.33.44', d=>d.platform.browser='Safari local-machine',
    d=>d.platform.adapter='Apple M3 /Users/private',d=>d.platform.adapter='',
    d=>d.platform.isFallbackAdapter=true,d=>d.timezone='UTC',d=>d.platform.ip='192.0.2.1',
    d=>d.wetfield1080p.format='rgba8unorm',d=>d.wetfield1080p.p50Ms=NaN,
    d=>d.wetfield1080p.p95Ms=Infinity,d=>d.wetfield1080p.p50Ms=0,d=>d.wetfield1080p.p95Ms=1,
    d=>d.wetfield1080p.readbackMs=-3,d=>d.wetfield1080p.measuredSteps=120.5,
    d=>d.wetfield1080p.warmupSteps=0, d=>d.wetfield8bit.height=720,
    d=>d.wetfield1080p.deviceLost=0,d=>delete d.wetfield1080p.bufferBytesEstimate,
    d=>d.wetfield8bit.p50Ms=17,
    d=>d.playback.maxRgbChannelDelta=256,d=>d.playback.mp4Seeks=5,d=>d.playback.longHoldSeekDriftMs=null,
  ]) {
    const d=fixture()
    change(d)
    assert.throws(()=>evidence(d),String(change))
  }
})

test('platform summaries never copy a raw UA, driver suffix, machine name or user path',()=>{
  const safari='Macintosh; Intel Mac OS X 10_15_7 Version/26.1 Safari/5 private-laptop'
  assert.deepEqual(browserPlatform(safari),{os:'macOS',browser:'Safari 26.1'})
  assert.equal(browserPlatform(safari,5).os,'iPadOS')
  assert.deepEqual(browserPlatform(safari,0,'Linux x86_64',true),{os:'Linux',browser:'WebKit 26.1'})
  assert.equal(browserPlatform(safari,0,'MacIntel',true).browser,'WebKit 26.1')
  assert.deepEqual(browserPlatform('Windows NT 10.0 Chrome/145.0.2.34 Safari/5 Edg/145.0'),
    {os:'Windows',browser:'Edge 145.0'})
  assert.equal(adapterName({description:'ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 (0x12345) driver /Users/test)'}),'NVIDIA GeForce RTX 4070')
  assert.equal(adapterName({description:'Intel(R) UHD Graphics 630 @ private-laptop'}),'Intel UHD Graphics 630')
  assert.equal(adapterName({description:'192.0.2.1 /Users/private/test'}),'')
})

test('standalone report has a hash-locked script and style with no network resources',()=>{
  const html=read(directory+'device-bench.html')
  assert.match(html,/default-src 'none'/)
  assert.match(html,/connect-src 'none'/)
  assert.doesNotMatch(html,/<script[^>]+\bsrc\s*=|<link[^>]+stylesheet|<iframe|@import\b/i)
  assert.doesNotMatch(html,/\b(?:fetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon\s*\(|import\s*\()/)
  for (const tag of ['script','style']) {
    const parts=Array.from(html.matchAll(new RegExp('<'+tag+'>([\\s\\S]*?)</'+tag+'>','g')))
    assert.equal(parts.length,1)
    const hash=createHash('sha256').update(parts[0][1]).digest('base64')
    assert.ok(html.includes(tag+"-src 'sha256-"+hash+"'"))
  }
  assert.match(html,/atelier\.device-bench\.v1/)
  assert.match(html,/Mediabunny 1\.66\.8/)
  assert.doesNotMatch(html,/unsafe-eval|unsafe-inline/)
})

test('a failed alternate decoder does not pollute the verified format’s drift or colour',async()=>{
  const {playbackSummary}=await web('device-playback')
  const a={stage:'passed',delta:6,drift:2.5,seeks:6}
  const b={stage:'seek',delta:181,drift:800,seeks:6}
  assert.deepEqual(playbackSummary(a,b),{
    mp4AacPlayable:true,webmOpusPlayable:false,longHoldSeekDriftMs:2.5,maxRgbChannelDelta:6,mp4Seeks:6,webmSeeks:6,
  })
  assert.equal(playbackSummary(b,a).longHoldSeekDriftMs,2.5)
  assert.equal(playbackSummary(b,b).maxRgbChannelDelta,181)
  assert.equal(playbackSummary(a,{...a,delta:12}).maxRgbChannelDelta,12)
})

test('the real VFR schedule keeps two 2.015 s holds and two 400 ms strokes, with six repeatable seeks',async()=>{
  const {controlPlan,seekPoints,signalPresent}=await web('device-playback')
  const plan=controlPlan()
  const times=Array.from({length:plan.count},(_,i)=>i)
  assert.deepEqual(times.filter(i=>plan.durationUs(i)===2015000).map(plan.timestampUs),[0,2415000])
  assert.equal(plan.timestampUs(plan.count-1),4830000)
  assert.deepEqual(seekPoints(),seekPoints())
  assert.equal(new Set(seekPoints()).size,6)
  assert.deepEqual([0,2.015,2.415,4.43].map((start,i)=>
    seekPoints().filter(s=>s>=start && s<[2.015,2.415,4.43,4.83][i]).length),[2,1,2,1])
  const samples=new Float32Array(5*1000)
  assert.equal(signalPresent(samples,1000),false)
  samples.fill(.01,2015,2415)
  assert.equal(signalPresent(samples,1000),false)
  samples.fill(.01,4430,4830)
  assert.equal(signalPresent(samples,1000),true)
  samples.fill(.01)
  assert.equal(signalPresent(samples,1000),false)
})

test('the timing loop fences every step, excludes warm-up and readback, and records device loss',async()=>{
  const {measure}=await web('device-bench')
  let submitted=0,settled=0,now=0
  const field={
    step(input){assert.equal(settled,submitted++);assert.equal(input.length,1920*1080*4)},
    async settle(){now+=++settled<=30 ? 999 : settled-30},
    async read(){now+=200;return new Uint8Array(1920*1080*4).fill(1)},
    deviceLost:false,
  }
  const data=fixture().wetfield1080p
  data.measuredSteps=data.warmupSteps=0
  await measure(field,data,()=>{},()=>now)
  assert.equal(settled,150)
  assert.deepEqual([data.warmupSteps,data.measuredSteps,data.p50Ms,data.p95Ms,data.readbackMs],[30,120,60,114,200])
  field.deviceLost=true
  await measure(field,data,()=>{},()=>now)
  assert.equal(data.deviceLost,true)
  assert.equal(settled,151)
})

test('a seek landing on an earlier complete pose or an all-black surface fails',async()=>{
  const {matchesPose}=await web('device-playback')
  const start=()=>false
  const firstHalf=(x,y)=>y===70 && x<320
  const firstComplete=(_x,y)=>y===70
  const secondHalf=(x,y)=>y===70 || x<320
  const probes=[start,firstHalf,firstComplete,secondHalf,()=>true]
  for(const [index,ms] of [1200,2215,3420,4630].entries()) {
    for(const [pose,probe] of probes.entries()) assert.equal(matchesPose(ms,probe),index===pose)
  }
})

test('fallback information rejects an apparently physical adapter before GPU allocation',async t=>{
  const {wetFields}=await web('device-bench')
  const original=Object.getOwnPropertyDescriptor(globalThis,'navigator')
  t.after(()=>{
    if(original) Object.defineProperty(globalThis,'navigator',original)
    else delete globalThis.navigator
  })
  for (const flags of [
    {info:{description:'Apple M4 Pro',isFallbackAdapter:true}},
    {isFallbackAdapter:true},
    {info:{vendor:'Intel',architecture:'llvmpipe'}},
    {info:{description:'Microsoft Basic Render Driver'}},
    {requestAdapterInfo:async()=>({description:'SwiftShader'})},
  ]) {
    let allocations=0
    const gpu={requestAdapter:async()=>({...flags,requestDevice(){allocations++}})}
    Object.defineProperty(globalThis,'navigator',{configurable:true,value:{gpu}})
    const platform={adapter:'',isSoftwareAdapter:false}
    const results=await wetFields(platform,()=>{})
    assert.equal(platform.isSoftwareAdapter,true)
    assert.equal(allocations,0)
    assert.equal(results.wetfield1080p.measuredSteps,0)
    assert.equal(results.wetfield8bit.p50Ms,null)
  }
})

test('old v1 reports round-trip and new playback details accept only consistent stages and known AAC settings',()=>{
  const d=fixture()
  assert.deepEqual(evidence(d),d)
  const v=d.playback
  Object.assign(v,{mp4Stage:'passed',webmStage:'passed',mp4AacProfile:'44100/2/128000'})
  assert.deepEqual(evidence(d),d)
  for(const bad of [
    {mp4Stage:'audio'}, {webmStage:'private machine'}, {mp4AacProfile:'48000/1/64000/other'},
    {mp4AacProfile:null}, {mp4AacProfile:'opus'}, {mp4AacProfile:['44100/2/128000']},
    {mp4AacPlayable:false,mp4Stage:'profile',mp4Seeks:0},
    {mp4AacPlayable:false,mp4Stage:'decode',mp4Seeks:2},
    {webmStage:'seek',webmOpusPlayable:false,webmSeeks:undefined},
  ]) assert.throws(()=>evidence({...d,playback:{...v,...bad}}))
  delete v.webmStage
  assert.throws(()=>evidence(d))
  Object.assign(v,{mp4AacPlayable:false,mp4Stage:'profile',mp4AacProfile:null,mp4Seeks:0,webmStage:'passed'})
  assert.deepEqual(evidence(d),d)
  assert.equal(ready([d,other()]),false)
})

function soundRuntime(t,Encoder,Data) {
  for(const [key,value] of Object.entries({AudioEncoder:Encoder, AudioData:Data})) {
    const original=Object.getOwnPropertyDescriptor(globalThis,key)
    t.after(()=>{
      if(original) Object.defineProperty(globalThis,key,original)
      else delete globalThis[key]
    })
    Object.defineProperty(globalThis,key,{configurable:true,value})
  }
}

test('AAC probes match the muxer bitrate and never substitute MP4/Opus for the hardware check',async t=>{
  const {audioProfile}=await web('record-audio')
  const tried=[],checked=[]
  const M={async canEncodeAudio(name,options){
    checked.push({name,...options})
    return name==='opus' || options.numberOfChannels===2
  }}
  soundRuntime(t,{async isConfigSupported(config) {
    tried.push(config)
    if(config.bitrate===64000 && config.codec!=='opus') throw Error('No mono profile')
    return {supported:true}
  }},class {})
  assert.equal((await audioProfile(M,'mp4',true)).config.numberOfChannels,2)
  assert.deepEqual(tried.map(c=>c.bitrate),[64000,96000,128000])
  assert.deepEqual(checked.map(c=>c.bitrate),[96000,128000])
  const opusOnly={async canEncodeAudio(name) {return name==='opus'}}
  tried.length=0
  assert.equal(await audioProfile(opusOnly,'mp4',true),null)
  assert.equal(tried.length,5)
  assert.ok(tried.every(c=>c.codec==='mp4a.40.2'))
  assert.equal((await audioProfile(opusOnly,'mp4')).codec,'opus')
  tried.length=0
  assert.equal((await audioProfile(M,'webm')).codec,'opus')
  assert.deepEqual(tried.map(c=>c.codec),['opus'])
})

test('44.1 kHz stereo duplicates the same friction, preserves silence and advances in frames',async t=>{
  const {frictionTrack}=await web('record-audio')
  const chunks=[]
  class Encoder extends EventTarget {
    static async isConfigSupported(c){return {supported:c.sampleRate===44100 && c.numberOfChannels===2}}
    constructor({output}){super();this.output=output;this.encodeQueueSize=0}
    configure(config){assert.equal(config.bitrate,128000)}
    encode(frame){chunks.push(frame);this.output({byteLength:1})}
    async flush(){}
    close(){this.state='closed'}
  }
  soundRuntime(t,Encoder,class {constructor(config){Object.assign(this,config)}close(){}})
  const mux={
    async canEncodeAudio(){return true},
    EncodedAudioPacketSource:class {async add(){}},
    EncodedPacket:{fromEncodedChunk(c){return c}},
  }
  const points=[[10,0,0,160],[80,0,10,110]]
  const gesture={stroke:{origin:'simulated_study',samples:points,strands:[points]},visible:1,elapsed:0,blend:.5}
  const track=await frictionTrack(mux,'mp4',{seed:23,wetness:.4,requireAac:true},
    us=>us<25_000?null:gesture,100_000,undefined,()=>{})
  try {await track.finish()} finally {await track.close()}
  let frames=0
  for (const chunk of chunks) {
    assert.equal(chunk.timestamp,Math.round(frames*1e6/44100))
    assert.equal(chunk.numberOfChannels,2)
    assert.equal(chunk.sampleRate,44100)
    assert.equal(chunk.format,'f32-planar')
    assert.equal(chunk.data.length,chunk.numberOfFrames*2)
    assert.deepEqual(chunk.data.subarray(0,chunk.numberOfFrames),chunk.data.subarray(chunk.numberOfFrames))
    frames+=chunk.numberOfFrames
  }
  assert.equal(frames,4410)
  assert.ok(chunks[0].data.every(s=>s===0))
  assert.ok(chunks.at(-1).data.some(s=>s!==0))
})

test('shaderProfile tags new D2Q9 runs with a closed vocabulary and preserves unlabeled legacy observations',async t=>{
  const {wetFields}=await web('device-bench')
  const {out,ingest}=work(t)
  const legacy=other()
  const tagged=other()
  tagged.wetfield1080p={...tagged.wetfield1080p,shaderProfile:'d2q9-unrolled-16x4-dryskip',bufferBytesEstimate:199065600}
  tagged.wetfield8bit={...tagged.wetfield8bit,shaderProfile:'d2q9-unrolled-16x4-dryskip'}
  assert.deepEqual(evidence(tagged),tagged)
  assert.equal(ingest(legacy).status,0)
  const merged=ingest(tagged)
  assert.equal(merged.status,0,merged.stderr)
  assert.match(merged.stdout,/\| — \|/)
  assert.match(merged.stdout,/\| d2q9-unrolled-16x4-dryskip \|/)
  assert.equal(JSON.parse(readFileSync(out)).devices.length,2)
  for (const bad of [
    d=>{d.wetfield1080p.shaderProfile='custom /Users/private'; d.wetfield8bit.shaderProfile='custom /Users/private'},
    d=>{d.wetfield1080p.shaderProfile='d2q9-unrolled-16x4-dryskip'},
    d=>{d.wetfield1080p.shaderProfile='d2q9-loop-8x8'; d.wetfield8bit.shaderProfile='d2q9-unrolled-16x4-dryskip'},
    d=>{d.wetfield1080p.shaderProfile=null; d.wetfield8bit.shaderProfile=null},
  ]) {
    const row=other()
    bad(row)
    assert.throws(()=>evidence(row),String(bad))
    const failed=ingest(row)
    assert.equal(failed.status,2)
    assert.doesNotMatch(failed.stderr,/\/Users\/private/)
  }
  const original=Object.getOwnPropertyDescriptor(globalThis,'navigator')
  t.after(()=>{
    if(original) Object.defineProperty(globalThis,'navigator',original)
    else delete globalThis.navigator
  })
  Object.defineProperty(globalThis,'navigator',{configurable:true,value:{gpu:{requestAdapter:async()=>null}}})
  const probe=await wetFields({os:'Windows',browser:'Chrome 159.0',adapter:'',isSoftwareAdapter:false},()=>{})
  assert.equal(probe.wetfield1080p.shaderProfile,'d2q9-unrolled-16x4-dryskip')
  assert.equal(probe.wetfield8bit.shaderProfile,'d2q9-unrolled-16x4-dryskip')
})

