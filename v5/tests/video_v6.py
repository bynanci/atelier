"""Offline VFR, friction and accurate seek regression using a synthetic two-stroke sheet.

The default runs Chromium's native encoders. --matrix additionally tries the
local Firefox and WebKit decoders. --inspect verifies timestamps and PCM via
ffprobe and ffmpeg. All requests are intercepted and the inputs are synthetic.
"""
import argparse
import base64
import hashlib
import json
import shutil
import struct
import subprocess
import tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright
from studio_v6 import HTML, SHADER_FLAGS

ENCODE = r"""async ({format, audio, gpu, force, breakCopy}) => {
  const R = AtelierRecorder, width = 640, height = 288
  const strokes = [0,1].map(index=>{
    const y = 70 + index * 120
    const samples = [[32,y,0,160,0,0],[320,y,200,170,0,0],[608,y,400,180,0,0]]
    return {stage:"underdrawing",origin:"simulated_study",pause_before_ms:2015,
            samples,strands:[samples]}
  })
  const clock=AtelierChronicle.timeline({strokes})
  const plan=R.schedule(clock,{fps:30})
  const canvas=Object.assign(document.createElement('canvas'),{width,height})
  const ctx=canvas.getContext('2d',{alpha:false})
  const original=VideoEncoder.isConfigSupported.bind(VideoEncoder)
  const supported=[]
  const calls=[]
  let dropped=0,rendered=0
  // Deliberately produce a valid, blank GPU surface. The caller's render
  // function must only be invoked for real movie frames after calibration.
  const copy=breakCopy && GPUQueue.prototype.copyExternalImageToTexture
  if (breakCopy) GPUQueue.prototype.copyExternalImageToTexture=function(){ dropped++ }
  const encode=VideoEncoder.prototype.encode
  VideoEncoder.prototype.encode=function(frame,options){
    calls.push({pts:frame.timestamp,duration:frame.duration,options,queue:this.encodeQueueSize+1})
    return encode.call(this,frame,options)
  }
  VideoEncoder.isConfigSupported=async config=>{
    const result=await original(config)
    supported.push([config.codec,config.bitrateMode??null,result.supported])
    if (force && !config.codec.startsWith(force)) return {supported:false}
    return result
  }
  try {
    const output=await R.video({plan,format,canvas,gpu,
      sound: audio ? {wetness:.35,seed:723} : undefined,signal:new AbortController().signal,
      render(i) {
        rendered++
        const m=plan.at(i)
        ctx.fillStyle='#fff'
        ctx.fillRect(0,0,width,height)
        ctx.fillStyle='#10202e'
        for (let j=0; j<=m.index; j++) {
          const w=j<m.index ? 576 : 576*m.fraction
          ctx.fillRect(32,60+j*120,w,20)
          ctx.fillRect(32,90+j*120,w,1)
        }
        return canvas
      },
    })
    const {blob,...details}=output
    const pts=Array.from({length:plan.count},(_,i)=>plan.timestampUs(i))
    const duration=Array.from({length:plan.count},(_,i)=>plan.durationUs(i))
    const data=await new Promise((resolve,reject)=>{
      const reader=new FileReader()
      reader.onerror=reject
      reader.onload=()=>resolve(reader.result.split(',')[1])
      reader.readAsDataURL(blob)
    })
    if (rendered!==plan.count) throw Error("Calibration read the artwork")
    if (breakCopy && dropped!==2) throw Error("Calibration did not exercise both test colours")
    return {format, data, ...details,pts,duration,supported,calls:calls.slice(-plan.count)}
  } finally {
    VideoEncoder.isConfigSupported=original
    VideoEncoder.prototype.encode=encode
    if (breakCopy) GPUQueue.prototype.copyExternalImageToTexture=copy
  }
}"""

PLAY = r"""async ({format, data, direct}) => {
  const video=document.createElement('video')
  video.muted=true
  video.preload='auto'
  video.style.cssText="position:fixed;inset:0 auto auto 0;width:160px;height:72px;z-index:50"
  document.body.append(video)
  const input = new Blob([Uint8Array.from(atob(data), c=>c.charCodeAt(0))],{type:'video/'+format})
  const url=URL.createObjectURL(input)
  const ctx=Object.assign(document.createElement('canvas'),{width:640,height:288}).getContext('2d',{willReadFrequently:true})
  function once(event, action) {
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>done('timeout '+event),10000)
      function success(){done()}
      function failure(){done('media '+video.error?.code)}
      function done(error){
        clearTimeout(timer)
        video.removeEventListener(event,success)
        video.removeEventListener('error',failure)
        if(error) reject(Error(error))
        else resolve()
      }
      video.addEventListener(event,success)
      video.addEventListener('error',failure)
      action()
    })
  }
  try {
    await once('loadeddata',()=>{video.src=url})
    if (direct) {
      const red=[]
      for(const time of [1,3,1]) {
        await once('seeked',()=>{ video.currentTime=time })
        await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))
        ctx.drawImage(video,0,0)
        red.push(ctx.getImageData(50,30,1,1).data[0])
      }
      return red
    }
    const seen=[], holds=new Map()
    function difference(name, bytes) {
      if(!holds.has(name)) holds.set(name,bytes.slice())
      const ref=holds.get(name)
      if(ref.length!==bytes.length) throw Error('Inconsistent seek dimensions')
      let max=0,sum=0,changed=0
      for(let i=0;i<ref.length;i++) {
        const delta=Math.abs(ref[i]-bytes[i])
        if(delta) {sum+=delta;changed++;max=Math.max(max,delta)}
      }
      return {max,mean:sum/ref.length,changed,values:ref.length}
    }
    for(const t of [1.5,2.65,4.21,4.795,3.06,.55]){
      // A seeked event can precede presentation. A hold's correct mediaTime
      // is its start, potentially seconds earlier than currentTime.
      const expected=t<2.015 ? 0 : t<4.43 ? 2.415 : 4.766667
      let handle, shown, finish
      const presented=new Promise(resolve=>{finish=resolve})
      const observe=(_,meta)=>{
        if(Math.abs(meta.mediaTime-expected)<.04){
          shown=meta.mediaTime
          finish()
        } else handle=video.requestVideoFrameCallback(observe)
      }
      if(video.requestVideoFrameCallback) handle=video.requestVideoFrameCallback(observe)
      await once('seeked',()=>{video.currentTime=t})
      // Pausing a second time on the same sample need not dispatch a new callback.
      if(handle!==undefined){
        await Promise.race([presented,new Promise(resolve=>setTimeout(resolve,750))])
        video.cancelVideoFrameCallback(handle)
      }
      await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))
      ctx.drawImage(video,0,0)
      const dark=[70,190,90,210].map(y=>ctx.getImageData(120,y,1,1).data[0])
      const row=ctx.getImageData(32,88,570,5).data
      let digest=0
      for(let i=0;i<row.length;i++) digest=(Math.imul(digest,31)+row[i])>>>0
      const snapshot={t,dark,digest,shown}
      if(expected===2.415){
        const rgb=new Uint8Array(570*5*3)
        for(let i=0;i<570*5;i++) rgb.set(row.subarray(i*4,i*4+3),i*3)
        snapshot.holdRGB=difference('rgb',rgb)
      }
      // Same PTS may be exposed alternately as NV12 or I420 after a seek.
      // Hash the visible planes in canonical Y/U/V order, then compare with
      // the independent canvas readback above. This is test-only readback.
      if (globalThis.VideoFrame && navigator.userAgent.includes("Chrome/")){
        const frame=new VideoFrame(video)
        try {
          snapshot.pts=frame.timestamp
          snapshot.raw=frame.format
          if (frame.format==="NV12" || frame.format==="I420"){
            const src=new Uint8Array(frame.allocationSize()), layout=await frame.copyTo(src)
            const w=frame.visibleRect.width,h=frame.visibleRect.height,planes=new Uint8Array(w*h*3/2)
            if(w!==640 || h!==288) throw Error('Unexpected visible dimensions')
            let n=0
            for(let k=0;k<3;k++){
              const interleaved=k>0&&frame.format==="NV12"
              const {offset,stride}=layout[interleaved?1:k]
              for(let y=0;y<(k?h/2:h);y++)for(let x=0;x<(k?w/2:w);x++)
                planes[n++]=src[offset+y*stride+(interleaved ? 2*x+k-1:x)]
            }
            if(expected===2.415) snapshot.holdYUV=difference("yuv",planes)
            snapshot.yuv=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",planes)),
              b=>b.toString(16).padStart(2,'0')).join('')
          }
        } finally {frame.close()}
      }
      seen.push(snapshot)
    }
    return {seconds:video.duration,seen}
  } catch(error){return {failure:error.message}}
  finally {video.removeAttribute('src');video.load();URL.revokeObjectURL(url);video.remove()}
}"""



TIMING_MATRIX = """() => {
  const R=AtelierRecorder
  let plans=0, naiveCollisions=0, packets=0, maxShiftUs=0
  for (const w of ATELIER_CANON) {
    const p=AtelierStudies[w.id], log=AtelierMotion.view(AtelierChronicle.study(w,p),p)
    const clock=AtelierChronicle.timeline(log)
    for (const fps of [8,12,24,30,60]) for (const speed of [.25,.5,1,2,4,8]) {
      const a=R.schedule(clock,{fps,speed})
      const mux=R.muxTimeline(a,'webm')
      if (mux.packets.size!==a.count) throw Error('packet loss')
      let prev=-1, collision=false, next=0
      for (let i=0;i<a.count;i++) {
        const us=a.timestampUs(i), raw=Math.round(1000*(us/1e6)), out=mux.packets.get(us)
        if (raw===prev) collision=true
        prev=raw
        if (Math.round(out.timestamp*1000)!==next || out.duration<=0) throw Error('packet gap')
        next+=Math.round(out.duration*1000)
        maxShiftUs=Math.max(maxShiftUs,Math.abs(Math.round(out.timestamp*1e6)-us),Math.abs(next*1000-out.endUs))
        packets++
      }
      naiveCollisions+=Number(collision)
      plans++
    }
  }
  return {plans,naiveCollisions,packets,maxShiftUs}
}"""


DIRECT_GPU = r"""async () => {
  const adapter=await navigator.gpu.requestAdapter()
  const device=await adapter.requestDevice()
  const canvas=Object.assign(document.createElement("canvas"),{width:160,height:64})
  const ctx=canvas.getContext("webgpu")
  ctx.configure({device,format:navigator.gpu.getPreferredCanvasFormat(),alphaMode:"opaque",
                 usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.COPY_SRC})
  let rendered=0
  const render=i=>{
    rendered++
    const encoder=device.createCommandEncoder()
    const pass=encoder.beginRenderPass({colorAttachments:[{
      view:ctx.getCurrentTexture().createView(),clearValue:i?[0,0,0,1]:[1,1,1,1],
      loadOp:"clear",storeOp:"store"
    }]})
    pass.end()
    device.queue.submit([encoder.finish()])
    return canvas
  }
  try {
    const plan={fps:30,count:2,timestampUs:i=>i*2015000,durationUs:()=>2015000}
    const result=await AtelierRecorder.video({plan,format:"webm",canvas,render,gpu:true})
    const bytes=new Uint8Array(await result.blob.arrayBuffer())
    return {path:result.path,header:Array.from(bytes.slice(0,4)),rendered,data:btoa(String.fromCharCode(...bytes))}
  } catch(e) {
    if(e.message!=="GPU capture calibration failed" || rendered || ctx.getConfiguration()?.device!==device) throw e
    return {path:"rejected",rendered}
  } finally {ctx.unconfigure();device.destroy()}
}"""


def open_page(browser,errors):
    context=browser.new_context(viewport={"width":1152,"height":864}, reduced_motion="reduce", service_workers="block")
    page=context.new_page()
    page.on("pageerror",lambda err:errors.append(str(err)))
    page.on("console",lambda msg:errors.append(msg.text) if msg.type=="error" else None)
    url="http://127.0.0.1/atelier.html"
    def local(route):
        if route.request.url==url and route.request.is_navigation_request():
            route.fulfill(path=HTML,content_type="text/html; charset=utf-8")
        else:
            errors.append(route.request.url)
            route.abort()
    # WebKit also routes blob: URLs under a global wildcard. The playback
    # source must stay local and HTTP(S) access must remain fail-closed.
    page.route("http://**/*",local)
    page.route("https://**/*",local)
    page.goto(url)
    # Playwright's WebKit network emulation rejects even a local Blob URL.
    # The strict HTTP(S) routes above stay installed for all three engines.
    if browser.browser_type.name != "webkit":
        page.context.set_offline(True)
    return page

def check_controls(browser, folder, errors, inspect, loopback):
    """Drive the shipped controls without substituting an encoder or allowing microphone access."""
    init="""
      globalThis.micCalls=0
      if(navigator.mediaDevices) navigator.mediaDevices.getUserMedia=async () => {
        micCalls++
        throw Error('No microphone in export')
      }"""
    if loopback:
        # Embedded and file-based studios intentionally use different URLs.
        # Open the real public Blob generated by the hosted single file.
        studio=open_page(browser,errors)
        url=studio.evaluate("window.ATELIER_COLLECTION")
        assert url.startswith("blob:http://127.0.0.1/")
        page=studio.context.new_page()
    else:
        page=browser.new_page(offline=True,reduced_motion="reduce",service_workers="block")
        url=HTML.as_uri()+"?collection"
    page.on("request",lambda req: errors.append(req.url) if req.url.startswith(("http:", "https:")) else None)
    page.on("pageerror",lambda err: errors.append(str(err)))
    page.add_init_script(init)
    page.goto(url+"#en")
    page.locator(".tactile-study-btn").first.click()
    page.locator(".watch-study").click()
    page.locator(".ar-export summary").click()
    controls = page.locator(".ar-export select")
    friction = page.locator(".ar-friction")
    friction.wait_for(state="visible")
    assert not friction.is_checked()
    friction.check()
    controls.first.select_option("zip")
    assert not friction.is_visible() and not friction.is_checked()
    controls.first.select_option("webm")
    controls.nth(2).select_option("2")
    assert not friction.is_visible()
    controls.nth(2).select_option("0")
    controls.last.select_option("8")
    page.locator(".ar-options select").nth(1).select_option("2")
    friction.check()
    with page.expect_download(timeout=120000) as download:
        page.locator(".ar-export button").first.click()
    path=folder/"brush-sound.webm"
    assert download.value.suggested_filename=="atelier-replay.webm"
    download.value.save_as(path)
    status=page.locator(".ar-export [role='status']").inner_text()
    assert " + opus" in status and path.read_bytes()[:4]==b"\x1aE\xdf\xa3",status
    assert page.evaluate("micCalls")==0
    if inspect:
        probe=json.loads(subprocess.check_output([
            "ffprobe","-v","error","-show_entries","stream=codec_name,codec_type:stream_tags=creation_time:format_tags=creation_time","-of","json",str(path)]))
        check_no_clock(probe)
        assert [s["codec_name"] for s in probe["streams"] if s["codec_type"]=="audio"]==["opus"]
        pcm=subprocess.check_output(["ffmpeg","-v","error","-i",str(path),"-map","0:a","-f","s16le","-"])
        assert len(pcm)>48000 and any(pcm)
    page.close()
    print("PASS Studio UI", status, "without microphone")
    return {"context":"local route" if loopback else "file","status":status,"file":path.name,"bytes":path.stat().st_size,"microphoneRequests":0}


def check_no_clock(probe):
    for item in [*probe["streams"],probe.get("format",{})]:
        assert "creation_time" not in item.get("tags",{}),"Unexpected export wall clock"


def inspect_movie(path,rec):
    """Check the mux itself, independently of the JS frame planner."""
    result = subprocess.check_output([
        "ffprobe","-loglevel","error","-show_entries",
        "stream=index,codec_type,codec_name:packet=stream_index,pts_time:format=duration:stream_tags=creation_time:format_tags=creation_time",
        "-of","json",str(path)])
    probe=json.loads(result)
    check_no_clock(probe)
    stream=next(t for t in probe["streams"] if t["codec_type"]=="video")
    assert stream["codec_name"]=={"av1":"av1","avc":"h264","vp9":"vp9"}[rec["codec"]]
    pts=sorted(round(1e6*float(p["pts_time"])) for p in probe["packets"] if p["stream_index"]==stream["index"])
    assert len(pts)==len(set(pts))==len(rec["pts"])
    error=max(abs(a-b) for a,b in zip(pts,rec["pts"]))
    assert error <= (1000 if rec["format"]=="webm" else 30),error
    for start in (0,2_415_000):
        assert [t for t in pts if start <= t < start+2_015_000]==[start],pts
    details={"size":path.stat().st_size,"maxPtsErrorUs":error,"packetCount":len(pts),
             "containerSeconds":float(probe["format"]["duration"])}
    tracks=[t["codec_name"] for t in probe["streams"] if t["codec_type"]=="audio"]
    assert tracks==([rec["audio"]] if rec["audio"] else [])
    if tracks:
        data=subprocess.check_output(["ffmpeg","-nostdin","-v","error","-xerror","-i",str(path),
                                      "-map","0:a:0","-f","f32le","-ar","48000","-ac","1","-"])
        def peak(start,stop):
            return max(abs(v[0]) for v in struct.iter_unpack("<f",data[round(start*48000)*4:round(stop*48000)*4]))
        details.update(activePeak=peak(2.05,2.38),waitPeak=peak(2.8,4.25),pcmSeconds=len(data)/192000)
        assert details["activePeak"]>.0001 and details["waitPeak"]<.0001,details
        assert abs(details["pcmSeconds"]-4.863333)<.05,details
    return details


def check_calls(record, sound, gpu, require_gpu=False):
    assert record["pts"][0]==0
    assert [record["pts"][i] for i,t in enumerate(record["duration"]) if t==2_015_000]==[0,2_415_000]
    calls=record["calls"]
    assert [f["pts"] for f in calls]==record["pts"]
    assert [f["duration"] for f in calls]==record["duration"]
    assert max(f["queue"] for f in calls)<=4
    if record["mode"]=="quantizer":
        assert all(isinstance(f["options"][record["codec"]]["quantizer"],int) for f in calls)
    assert bool(record["audio"])==sound
    paths={"gpu-transfer"} if gpu else {"canvas2d"}
    if gpu and not require_gpu:
        paths.add("canvas2d-fallback")
    assert record["path"] in paths,record["path"]


def check_playback(played):
    assert abs(played["seconds"]-4.863333)<1/30+.005,played
    samples=played["seen"]
    # Seek forward, backward and into the middle of a pause. A future mark
    # must never appear early. Check the 1px line and wide pass separately.
    for sample,expected in zip(samples,[(0,0),(1,0),(1,0),(1,1),(1,0),(0,0)],strict=True):
        if "pts" in sample:
            correct = 0 if sample["t"] < 2.015 else 2415000 if sample["t"] < 4.43 else 4766667
            assert abs(sample["pts"] - correct) <= 40000, sample
        assert tuple(int(t<150) for t in sample["dark"]) == expected*2, sample


def check_direct(page, require_gpu):
    result=page.evaluate(DIRECT_GPU)
    if result["path"]=="rejected":
        assert not require_gpu and result["rendered"]==0,result
        print("PASS unsafe GPU capture rejected before first artwork frame",flush=True)
    else:
        data=result.pop("data")
        assert result=={"path":"gpu-canvas","header":[26,69,223,163],"rendered":2},result
        red=result["red"]=page.evaluate(PLAY,{"format":"webm","data":data,"direct":True})
        assert len(red)==3 and red[0]>225 and red[1]<30 and red[2]>225,red
        print("PASS direct GPU-backed VideoFrame and decoded WebM seeks",red,flush=True)
    return result


def check_blank_transfer(page):
    rec=page.evaluate(ENCODE,dict(format="webm",audio=False,gpu=True,breakCopy=True))
    check_calls(rec,False,True)
    assert rec["path"]=="canvas2d-fallback",rec["path"]
    played=page.evaluate(PLAY,{"format":"webm","data":rec["data"]})
    check_playback(played)
    print("PASS forced blank GPU capture, verified 2D fallback at all six seeks",flush=True)
    return {"path":rec["path"],"playback":played}


def run(folder, inspect, matrix, require_gpu=False, loopback=False):
    artifacts=[]
    errors=[]
    cases=[("mp4",False,False,None),("webm",True,True,None)]
    if matrix:
        cases.extend([("mp4",False,False,"avc1"),("mp4",False,False,"vp09"),
                      ("mp4",True,False,None),("webm",False,False,"av01")])
    report={"fixture":"640x288, two 400 ms passes after two 2015 ms waits", "browsers":{}, "movies":[]}
    with sync_playwright() as pw:
        chrome=None if require_gpu else shutil.which("google-chrome") or shutil.which("chromium")
        with pw.chromium.launch(executable_path=chrome,args=SHADER_FLAGS) as browser:
            report["browsers"]["chromium"]=browser.version
            page=open_page(browser,errors)
            timing=report["webmTiming"]=page.evaluate(TIMING_MATRIX)
            assert timing["plans"]==1440 and timing["naiveCollisions"]>0 and timing["maxShiftUs"]<1000,timing
            print("PASS WebM timing",timing,flush=True)
            report["direct"]=check_direct(page,require_gpu)
            report["blankTransfer"]=check_blank_transfer(page)
            for i,(fmt,sound,gpu,force) in enumerate(cases):
                name=f"{i+1}-{force or 'auto'}-{'sound' if sound else 'silent'}.{fmt}"
                entry={"name":name,"playback":{}}
                report["movies"].append(entry)
                try:
                    rec=page.evaluate(ENCODE,dict(format=fmt,audio=sound,gpu=gpu,force=force))
                except Exception as exc:
                    if force and "No local encoder" in str(exc):
                        entry["unavailable"]=force
                        print("UNAVAILABLE",name,flush=True)
                        continue
                    raise
                check_calls(rec,sound,gpu,require_gpu)
                data=rec.pop("data")
                path=folder/name
                path.write_bytes(base64.b64decode(data,validate=True))
                entry["sha256"]=hashlib.sha256(path.read_bytes()).hexdigest()
                entry.update(rec)
                artifacts.append((entry,data))
                if inspect:
                    entry["inspection"]=inspect_movie(path,rec)
                played=page.evaluate(PLAY,{"format":fmt,"data":data})
                entry["playback"]["chromium"]=played
                if not force or "failure" not in played:
                    check_playback(played)
                print("PASS",name,rec["path"],rec["codec"],rec["mode"],rec["audio"],
                      len(rec["pts"]),"frames",played.get("seconds",played.get("failure")),flush=True)
            # Repeat after all seeks on the pinned software reference only.
            # Container timestamps must not depend on the export wall clock.
            if require_gpu:
                for entry, (fmt,sound,gpu,force) in zip(report["movies"],cases,strict=True):
                    if "unavailable" in entry:
                        continue
                    repeat=page.evaluate(ENCODE,dict(format=fmt,audio=sound,gpu=gpu,force=force))
                    check_calls(repeat,sound,gpu,True)
                    digest=hashlib.sha256(base64.b64decode(repeat["data"],validate=True)).hexdigest()
                    assert digest==entry["sha256"],(entry["name"],digest,entry["sha256"])
                    entry["repeatSha256"]=digest
                    print("PASS second export",entry["name"],digest,flush=True)
            report["controls"]=check_controls(browser,folder,errors,inspect,loopback)
            assert not errors,errors
        if matrix:
            for engine in ("firefox","webkit"):
                with getattr(pw,engine).launch() as browser:
                    report["browsers"][engine]=browser.version
                    page=open_page(browser,errors)
                    for entry,data in artifacts:
                        played=page.evaluate(PLAY,{"format":entry["format"],"data":data})
                        entry["playback"][engine]=played
                        if "failure" not in played:
                            try:
                                check_playback(played)
                            except AssertionError:
                                played["failure"]="seek or duration mismatch"
                        print(engine,entry["name"],played.get("failure","PASS seek"),flush=True)
            assert not errors,errors
    (folder/"video.json").write_text(json.dumps(report,indent=2)+"\n",encoding="utf8")
    print("PASS isolated playback and no off-device requests")


if __name__=="__main__":
    cli=argparse.ArgumentParser()
    cli.add_argument("--inspect",action="store_true")
    cli.add_argument("--matrix",action="store_true")
    cli.add_argument("--gpu-reference",action="store_true",
                     help="Require working GPU capture on the pinned Playwright headless shell.")
    cli.add_argument("--loopback-controls",action="store_true",
                     help="Test the controls on the intercepted local route instead of a file URL.")
    cli.add_argument("--out",type=Path)
    args=cli.parse_args()
    if args.out:
        args.out.mkdir(parents=True,exist_ok=False)
        run(args.out,args.inspect,args.matrix,args.gpu_reference,args.loopback_controls)
    else:
        with tempfile.TemporaryDirectory() as temp:
            run(Path(temp),args.inspect,args.matrix,args.gpu_reference,args.loopback_controls)
