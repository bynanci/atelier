import wet from './wet-gpu.js'
import {schema, version, browserPlatform, softwareName, adapterName, wetShaderProfile} from './device-rules.js'
import { wetVerdict } from './device-verdict.js'
import {playback, type PlaybackTest} from './device-playback.js'
import type {Multiplexer} from './recorder.js'

declare function bundledMux(): Multiplexer
const w=1920, h=1080, warmup=30, count=120
type Format = 'rgba16float' | 'rgba8unorm'
type Field = Pick<Awaited<ReturnType<typeof wet.gpuField>>, 'deviceLost'|'step'|'settle'|'read'>
type Platform = {os:string; browser:string; adapter:string; isSoftwareAdapter:boolean}
type Progress = (format:Format, steps:number)=>void

function empty(format:Format) {
  return {format,shaderProfile:wetShaderProfile,width:w,height:h,warmupSteps:0,measuredSteps:0,
    p50Ms:null as number|null,p95Ms:null as number|null,readbackMs:null as number|null,
    bufferBytesEstimate:wet.layout(w,h,format==='rgba16float').bytes,deviceLost:false}
}
type Result = ReturnType<typeof empty>

export function measurementVerdict(platform:Platform|null, measures:Awaited<ReturnType<typeof wetFields>>|null) {
  if (!platform?.adapter || platform.isSoftwareAdapter || !measures) return 'INCOMPLETE'
  const {wetfield1080p:main,wetfield8bit:control}=measures
  if (main.deviceLost || control.deviceLost) return 'LOST'
  if ([main,control].some(f=>f.readbackMs===null || f.warmupSteps<warmup ||
      f.measuredSteps<count || wetVerdict(f.p50Ms,false)==='INCOMPLETE')) return 'INCOMPLETE'
  return wetVerdict(main.p50Ms,false)
}

// The same load, row layout and nearest-rank percentiles as studio_v6.py.
// Submission through completion is timed. Readback and UI work are separate.
export async function measure(field:Field, result:Result, progress:Progress, now=()=>performance.now()) {
  const data=new Uint8Array(w*h*4)
  for(let k=0;k<data.length;k+=4) {
    data[k]=8
    data[k+1]=3
    data[k+2]=k&255
  }
  const samples:number[]=[]
  try {
    for(let i=0;i<warmup+count;i++) {
      const start=now()
      field.step(data)
      await field.settle() // GPUQueue.onSubmittedWorkDone for every step
      const elapsed=now()-start
      if(field.deviceLost) return
      if(i<warmup) result.warmupSteps++
      else {
        samples.push(elapsed)
        result.measuredSteps++
      }
      if ((i+1)%10===0) progress(result.format,i+1)
    }
    samples.sort((a,b)=>a-b)
    result.p50Ms=samples[Math.ceil(.50*count)-1]
    result.p95Ms=samples[Math.ceil(.95*count)-1]
    const start=now()
    const bytes=await field.read()
    const elapsed=now()-start
    if(!field.deviceLost && bytes.length===w*h*4 && bytes.some(Boolean)) result.readbackMs=elapsed
  } finally {
    result.deviceLost=field.deviceLost
  }
}

export async function wetFields(platform:Platform, progress:Progress) {
  async function run(format:Format) {
    const result=empty(format)
    if (platform.isSoftwareAdapter) return result
    progress(format,0)
    let field
    try {
      field=await wet.gpuField({w,h,rate:.3,seep:.42},format,false,async adapter=>{
        const info=adapter.info ?? (adapter.isFallbackAdapter ? {} : await adapter.requestAdapterInfo?.()) ?? {}
        const software=softwareName(info,adapter.isFallbackAdapter)
        const name=software || adapterName(info)
        platform.isSoftwareAdapter=!!software
        // Never combine a fast card with a comparison from another adapter.
        if(platform.adapter && platform.adapter!==name && !software) {
          platform.adapter=''
          throw Error('Adapter changed')
        }
        platform.adapter=name
        if(software || !name) throw Error('No identified physical adapter')
      })
      await measure(field,result,progress)
    } catch {
      // A partial run is useful for diagnosis. The importer rejects it.
    } finally {
      field?.close()
    }
    return result
  }
  const wetfield1080p=await run('rgba16float')
  const wetfield8bit=await run('rgba8unorm')
  return {wetfield1080p,wetfield8bit}
}

function mount() {
  const el=(id:string)=>document.getElementById(id)!
  const run=el('run') as HTMLButtonElement, save=el('save') as HTMLButtonElement
  const lang=el('lang') as HTMLButtonElement
  let english=false, json=''
  const t=(zh:string,en:string)=>english?en:zh
  const text=(id:string,value:string)=>{ el(id).textContent=value }
  const ms=(n:number|null)=>n===null?'—':n.toFixed(2)
  const status=(zh:string,en:string)=>text('status',t(zh,en))
  let platform:Platform|null=null
  let measures:Awaited<ReturnType<typeof wetFields>>|null=null
  let films:Awaited<ReturnType<typeof playback>>|null=null
  const attempts=new Map<string,PlaybackTest>()

  function showPlatform() {
    if (!platform) return
    const p=platform
    text('platform',[p.os,p.browser,p.adapter || t('無法辨識 GPU','GPU unidentified')].join(' · '))
    text('device',p.isSoftwareAdapter?t('軟體轉譯，排除實機驗收','Software rendering · excluded'):
      !p.adapter?t('無實機資料','No hardware data'):t('裝置回報','Reported adapter'))
  }
  function row(r:Result) {
    const values = r.deviceLost?t('裝置連線中斷','Device lost'):
      r.readbackMs===null?t('未完成','Incomplete'):
        [ms(r.p50Ms),ms(r.p95Ms),ms(r.readbackMs)].join('  /  ')+' ms'
    text(r.format,platform?.isSoftwareAdapter?t('已略過','Skipped'):values)
  }
  const stages={
    encode:['影片編碼器','Video encoder'],colour:['雙色塊','Swatches'],
    profile:['無可用音訊設定','No supported audio profile'],audio:['筆聲編碼與封裝','Audio encoding and muxing'],
    decode:['筆聲解碼與停頓','Audio decoding and pauses'],
    play:['播放','Playback'],seek:['跳轉','Seeks'],passed:['通過','Passed'],
  } as const
  function film(test:PlaybackTest) {
    const id=test.codec==='vp9'?'webm':'mp4'
    attempts.set(id,test)
    const label={av1:'AV1',avc:'H.264',vp9:'VP9'}[test.codec]
    const result=films && test.stage!=='passed'?t('未通過 · ','Failed · '):''
    const count=['passed','seek'].includes(test.stage)?' '+test.seeks+'/6':''
    const [zh,en]=stages[test.stage]
    const profile=test.profile?.split('/').map(Number)
    const detail=profile && id==='mp4'
      ? ' · '+profile[0]/1000+' kHz · '+profile[1]+' ch · '+profile[2]/1000+' kbps' : ''
    text(id,label+' · '+result+t(zh,en)+count+detail)
  }
  function render() {
    document.documentElement.lang=english?'en':'zh-Hant'
    document.title=t('紙面與停筆 · Atelier 實機測試','Paper and pauses · Atelier device check')
    lang.textContent=t('English','繁中')
    lang.lang=t('en','zh-Hant')
    showPlatform()
    if (measures) {
      row(measures.wetfield1080p)
      row(measures.wetfield8bit)
    }
    attempts.forEach(film)
    if (films) {
      text('drift',ms(films.longHoldSeekDriftMs)+' ms')
      text('delta',String(films.maxRgbChannelDelta ?? '—'))
      const showAdvice = !films.mp4AacPlayable && films.webmOpusPlayable
      el('advice').hidden = !showAdvice
      if (showAdvice) {
        text('advice',t('這台裝置可用 WebM + Opus 保留筆聲。MP4 必須通過 AAC 實測才列入驗收。',
          'Use WebM + Opus for brush sounds on this device. Only a verified AAC track counts for MP4.'))
      }
      const verdict=measurementVerdict(platform,measures)
      if (verdict==='LOST') {
        status('濕畫場未通過。GPU 連線中斷，請重新量測。','Wet field failed. The GPU was lost. Run the test again.')
      } else if (verdict==='INCOMPLETE') {
        status('僅供診斷。未取得完整的實體 GPU 數據。','Diagnostic only. No complete physical GPU measurement.')
      } else {
        if (verdict==='PASS_1080P') status('1080p 濕畫場通過。請另看下方的播放結果。',
          '1080p wet field passed. Check playback separately below.')
        else if (verdict==='RECOMMEND_720P_CAP') status('濕畫場建議以 720p 為上限。請另看下方的播放結果。',
          'A 720p wet field cap is recommended. Check playback separately below.')
        else status('1080p 濕畫場未通過。可下載報告，並在畫室先試 640 × 288 或 1280 × 576。',
          '1080p wet field failed. Save the report and try 640 × 288 or 1280 × 576 in the studio.')
      }
    } else status('等待開始','Ready to run')
  }
  lang.onclick=()=>{english=!english;render()}
  run.onclick=async()=>{
    run.disabled=save.disabled=lang.disabled=true
    el('report').hidden=true
    el('advice').hidden=true
    el('report').removeAttribute('open')
    json=''
    text('json','')
    for (const key of ['platform','device','rgba16float','rgba8unorm','mp4','webm','delta','drift']) text(key,'—')
    films=null
    measures=null
    attempts.clear()
    const environment=browserPlatform(navigator.userAgent,navigator.maxTouchPoints,navigator.platform,navigator.webdriver)
    platform={...environment,adapter:'',isSoftwareAdapter:false}
    try {
      measures=await wetFields(platform,(format,n)=>{
        if(n>0) showPlatform()
        status('量測 1080p 濕畫場','Measuring the 1080p wet field')
        text(format,n<warmup?t('暖機 ','Warm-up ')+n+'/'+warmup:t('量測 ','Steps ')+(n-warmup)+'/'+count)
      })
      showPlatform()
      row(measures.wetfield1080p)
      row(measures.wetfield8bit)
      status('正在測試本機播放，請讓此頁保持可見。','Checking playback. Keep this window visible.')
      films=await playback(bundledMux(),el('video') as HTMLVideoElement,film)
      json=JSON.stringify({schema,version,platform,...measures,playback:films},null,2)+'\n'
      text('json',json)
      el('report').hidden=false
      save.disabled=false
      render()
    } catch {
      status('測試中斷，請重新執行。','Test interrupted. Please try again.')
    } finally {
      run.disabled=lang.disabled=false
    }
  }
  save.onclick=()=>{
    if(!json) return
    const url=URL.createObjectURL(new Blob([json],{type:'application/json'}))
    const a=Object.assign(document.createElement('a'),{href:url,download:'atelier.device-bench.v1.json'})
    a.click()
    setTimeout(()=>URL.revokeObjectURL(url),30000)
  }
  render()
}
if (typeof document!=='undefined') mount()
