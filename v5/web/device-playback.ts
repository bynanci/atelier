import chronicle from '../core/chronicle.js'
import type {Stroke} from './motion.js'
import {recorder, type Multiplexer} from './recorder.js'
import {calibrationDelta, samples} from './record-frame.js'
import {seekLimitMs, swatchLimit, playbackStages as stages} from './device-rules.js'

type Codec = 'av1' | 'avc' | 'vp9'
type Stage = typeof stages[number]
export type PlaybackTest = {
  codec: Codec
  stage: Stage
  profile?: string
  seeks: number
  delta: number | null
  drift: number | null
}
type Update = (test: PlaybackTest) => void
const width = 640, height = 288
const hold = 2015, move = 400, second = hold + move
const colour = (i:number) => 'rgb(' + samples[i].join(',') + ')'

// Same synthetic sheet and clock as the v6 VFR experiment. No studio,
// imported photograph, microphone, user marks or original text are loaded.
export function controlPlan() {
  const strokes = [70,190].map((y,index):Stroke => {
    const samples:Stroke['samples'] = [[32,y,0,160,0,0],[320,y,200,170,0,0],[608,y,400,180,0,0]]
    return {kind:'stroke',stage:'underdrawing',origin:'simulated_study',pause_before_ms:hold,
      samples,strands:[samples],radius_100:1000,t_ms:index*second+hold,
      pigment:{a:'#10202e',b:'#10202e',ratio:0}}
  })
  return recorder(null).schedule(chronicle.timeline({strokes}),{fps:30})
}

// Stratified pseudo-random order, reproducible across players. Two points
// well inside each hold and one inside each movement, away from cuts.
export function seekPoints() {
  let seed = 0x41544c52
  function random() {
    seed = (Math.imul(seed,1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
  const times = [0, second].flatMap(start => [
    start + 150 + random()*750, start + 1100 + random()*750, start + hold + 125 + random()*150,
  ])
  for (let i=times.length-1; i>0; i--) {
    const j = Math.floor(random()*(i+1))
    const temp=times[i]
    times[i]=times[j]
    times[j]=temp
  }
  return times.map(t=>Math.round(t)/1000)
}

// The two early/late probes on each stroke separate all four possible
// poses, including two moving poses with the same background as a hold.
export function matchesPose(ms:number, dark:(x:number,y:number)=>boolean) {
  for (let j=0;j<2;j++) {
    const elapsed=ms-j*second-hold, y=70+j*120
    if (dark(75,y)!==(elapsed>0) || dark(565,y)!==(elapsed>=move)) return false
  }
  return true
}

function sheet(ctx:CanvasRenderingContext2D, ms:number) {
  ctx.fillStyle = colour(ms < second ? 0 : 1)
  ctx.fillRect(0,0,width,height)
  ctx.fillStyle = '#10202e'
  for (let j=0; j<2; j++) {
    const fraction = Math.min(1,Math.max(0,(ms-j*second-hold)/move))
    ctx.fillRect(32,60+j*120,576*fraction,20)
    ctx.fillRect(32,90+j*120,576*fraction,1)
  }
}

// Check the muxed output, not the source synthesizer or a canPlayType hint.
// Both strokes must have energy and the interiors of both waits must be quiet.
export function signalPresent(data:Float32Array, rate:number) {
  if (data.length < rate*4.8) return false
  function rms(ms:number) {
    const start = Math.round(rate*ms/1000), length = Math.round(rate*0.16)
    let sum = 0
    for (let i=start;i<start+length;i++) sum+=data[i]**2
    return Math.sqrt(sum/length)
  }
  return [0,second].every(start=>{
    const sound = rms(start+hold+100)
    return sound > .0001 && rms(start+800) < sound*.1
  })
}

function mediaEvent(video:HTMLVideoElement, type:string, start:()=>void|Promise<void>, signal:AbortSignal) {
  return new Promise<void>((resolve,reject)=>{
    const timeout = setTimeout(fail,12000)
    function finish() {
      clearTimeout(timeout)
      video.removeEventListener(type,ok)
      video.removeEventListener('error',fail)
      signal.removeEventListener('abort',fail)
    }
    function ok() { finish(); resolve() }
    function fail() { finish(); reject(Error('Media unavailable')) }
    video.addEventListener(type,ok)
    video.addEventListener('error',fail)
    signal.addEventListener('abort',fail,{once:true})
    if (signal.aborted) return fail()
    try { Promise.resolve(start()).catch(fail) } catch { fail() }
  })
}

async function play(blob:Blob, video:HTMLVideoElement, test:PlaybackTest, update:Update, signal:AbortSignal) {
  test.stage='decode'
  update(test)
  const audio = new OfflineAudioContext(1,1,48000)
  const pcm = await audio.decodeAudioData(await blob.arrayBuffer())
  if (!pcm.numberOfChannels) return
  for(let channel=0;channel<pcm.numberOfChannels;channel++) {
    if (!signalPresent(pcm.getChannelData(channel),pcm.sampleRate)) return
  }
  const url=URL.createObjectURL(blob)
  const ctx=Object.assign(document.createElement('canvas'),{width,height})
    .getContext('2d',{willReadFrequently:true})!
  function sample(ms:number) {
    ctx.drawImage(video,0,0)
    const pixel=ctx.getImageData(width/2,height/2,1,1).data
    const rgb=samples[ms<second ? 0 : 1]
    test.delta=Math.max(test.delta ?? 0,...rgb.map((v,c)=>Math.abs(v-pixel[c])))
    return matchesPose(ms,(x,y)=>ctx.getImageData(x,y,1,1).data[1]<60)
  }
  const holds=new Set<number>()
  let poses=true
  function observe() {
    const ms=video.currentTime*1000
    if (ms%second<200 || ms%second>hold-200) return
    // A successful 'ended' event alone can mask a blank/stale frame.
    try {
      if (!sample(ms)) poses=false
      holds.add(Math.floor(ms/second))
    } catch { poses=false }
  }
  try {
    test.stage='play'
    update(test)
    video.muted=true
    video.playsInline=true
    await mediaEvent(video,'loadeddata',()=>{video.src=url},signal)
    if (!(Math.abs(video.duration - (second*2/1000+1/30)) < .1) ||
        video.videoWidth!==width || video.videoHeight!==height) return
    video.addEventListener('timeupdate',observe)
    await mediaEvent(video,'ended',()=>video.play(),signal)
    video.removeEventListener('timeupdate',observe)
    video.pause()
    poses=poses && holds.has(0) && holds.has(1)
    test.stage='seek'
    update(test)
    for (const target of seekPoints()) {
      const ms=target*1000
      const onHold = ms % second < hold
      // A two-second hold has ONE presentation timestamp at the start.
      // Compare the playhead with the request, never a frame PTS with the
      // playhead. Separately verify which of the four poses was displayed.
      await mediaEvent(video,'seeked',()=>{video.currentTime=target},signal)
      if (onHold) test.drift=Math.max(test.drift ?? 0,Math.abs(video.currentTime-target)*1000)
      await new Promise<void>(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done())))
      signal.throwIfAborted()
      if (!sample(ms)) poses=false
      test.seeks++
      update(test)
    }
    if (poses && test.delta!==null && test.delta<=swatchLimit &&
        test.drift!==null && test.drift<=seekLimitMs) test.stage='passed'
  } finally {
    video.removeEventListener('timeupdate',observe)
    video.pause()
    video.removeAttribute('src')
    video.load()
    URL.revokeObjectURL(url)
  }
}

async function probe(mux:Multiplexer, codec:Codec, video:HTMLVideoElement, update:Update) {
  const format=codec==='vp9' ? 'webm' : 'mp4'
  const test:PlaybackTest={codec,stage:'encode',seeks:0,drift:null,delta:null}
  update(test)
  // Limit the existing profile chooser to this pair. In particular, do
  // not let a valid MP4/Opus file stand in for an AAC measurement.
  const r=recorder(()=>({...mux,
    async canEncodeVideo(name,options) { return name===codec && mux.canEncodeVideo(name,options) },
  }))
  const canvas=Object.assign(document.createElement('canvas'),{width,height})
  const ctx=canvas.getContext('2d',{alpha:false})!
  const controller=new AbortController()
  const signal=controller.signal
  const timer=setTimeout(()=>controller.abort(),45000)
  try {
    const profile=await r.profile(format,width,height,30,signal)
    if (!profile || profile.codec!==codec) return test
    test.stage='colour'
    update(test)
    test.delta=await calibrationDelta((count,render,write)=>r.encodeFrames({
      count,render,write,config:profile.config,signal,fps:30,
      timestampUs:i=>i*hold*1000,durationUs:()=>hold*1000,
    }), i=>{
      ctx.fillStyle=colour(i)
      ctx.fillRect(0,0,width,height)
      return canvas
    })
    if (test.delta===null || test.delta>swatchLimit) return test
    const plan=controlPlan()
    const output=await r.video({plan,format,canvas,signal,sound:{
      wetness:.35,seed:723,requireAac:format==='mp4',
      onProfile(config) {
        test.stage=config ? 'audio' : 'profile'
        if(config) test.profile=[config.sampleRate,config.numberOfChannels,config.bitrate].join('/')
        update(test)
      },
    },
      progress:()=>{},render(i) {sheet(ctx,plan.timestampUs(i)/1000); return canvas}})
    if (output.blob && output.audio===(format==='mp4'?'aac':'opus') && output.codec===codec)
      await play(output.blob,video,test,update,signal)
  } catch {
    // Keep the failed stage, never an exception containing a path or URL.
  } finally {
    clearTimeout(timer)
    controller.abort()
    canvas.width=canvas.height=1
  }
  return test
}

export async function playback(mux:Multiplexer, video:HTMLVideoElement, update:Update) {
  let mp4=await probe(mux,'av1',video,update)
  if (mp4.stage!=='passed') {
    const avc=await probe(mux,'avc',video,update)
    if (stages.indexOf(avc.stage)>stages.indexOf(mp4.stage) ||
        (avc.stage===mp4.stage && avc.seeks>mp4.seeks)) mp4=avc
  }
  update(mp4)
  const webm=await probe(mux,'vp9',video,update)
  update(webm)
  return {...playbackSummary(mp4, webm),mp4Stage:mp4.stage,webmStage:webm.stage,
    mp4AacProfile:mp4.profile ?? null}
}

export function playbackSummary(mp4:PlaybackTest, webm:PlaybackTest) {
  // Report the worst result among playable formats. A failed optional
  // decoder must not invalidate a separately verified movie. Keep partial
  // observations for diagnosis when neither format was playable.
  const attempts=[mp4,webm]
  const playable=attempts.filter(test=>test.stage==='passed')
  const measured=playable.length ? playable : attempts
  function max(key:'delta'|'drift') {
    const values=measured.map(test=>test[key]).filter((x):x is number=>x!==null)
    return values.length ? Math.round(Math.max(...values)*1000)/1000 : null
  }
  return {mp4AacPlayable:mp4.stage==='passed',webmOpusPlayable:webm.stage==='passed',
    longHoldSeekDriftMs:max('drift'),maxRgbChannelDelta:max('delta'),mp4Seeks:mp4.seeks,webmSeeks:webm.seeks}
}
