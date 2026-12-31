"""Repeat the v3.1 moving-tip and blank-paper checks using v6 presentation times.

Development only. Read the local HTML and write synthetic studies in an unused
directory. No user strokes, remote artwork, optional model, or live network.
"""
from __future__ import annotations

import argparse
from bisect import bisect_right
import csv
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
WORKS = ("fan-kuan-travelers-1000", "ma-yuan-angler-1195", "xu-wei-miscellaneous-flowers-1575")

# Same 29x29 luma and blank control windows as docs/quiet-studio/video_probe.py.
SETUP = r"""async ([id,format,fps,bitrateScale,forceAvc])=>{
  const recorder=AtelierRecorder, packet=AtelierStudies[id]
  const log=AtelierMotion.view(AtelierChronicle.study(ATELIER_CANON.find(w=>w.id===id),packet),packet)
  const clock=AtelierChronicle.timeline(log),plan=recorder.schedule(clock,{fps})
  const holds=clock.items.filter(i=>i.wait).map(i=>[(i.start-i.wait)*1000,i.start*1000])
  const {canvas,render}=recorder.movieFrames(log,null,plan,true,false)
  const rows=[]
  let prev,prior
  const luma=(c,q)=>(77*c[q]+150*c[q+1]+29*c[q+2]+128)>>8
  function capture(i){
    const target=render(i),m=plan.at(i),ctx=target.getContext('2d')
    const current=ctx.getImageData(0,0,640,288).data
    const tip=[1,2,4].includes(m.stage)&&!m.pause&&AtelierMotion.tip(m)
    const different=(x,y)=>{
      for(let j=y-14;j<=y+14;j++) for(let k=x-14;k<=x+14;k++){
        const q=4*(640*j+k)
        if(luma(current,q)!==luma(prev,q))return true
      }
      return false
    }
    const x=tip&&Math.min(625,Math.max(14,Math.round(tip[0])))
    const y=tip&&Math.min(273,Math.max(14,Math.round(tip[1])))
    rows.push({pts:plan.timestampUs(i),duration:plan.durationUs(i),x,y,
      active:!!prev&&!!tip&&prior.index===m.index&&different(x,y),
      blank:!!prev&&!!tip&&!different(16,16)})
    prev=current
    prior=m
    return target
  }
"""

ENCODE = SETUP + r"""
  const original=VideoEncoder.isConfigSupported.bind(VideoEncoder)
  if(forceAvc)VideoEncoder.isConfigSupported=c=>c.codec.startsWith("avc1")?original(c):Promise.resolve({supported:false})
  try{
    const {blob,mode,codec}=await recorder.video({plan,canvas,render:capture,format,bitrateScale})
    const a=document.createElement('a')
    a.href=URL.createObjectURL(blob)
    a.download='study.'+format
    a.click()
    setTimeout(()=>URL.revokeObjectURL(a.href),30000)
    return {rows,mode,codec,holds}
  }finally {VideoEncoder.isConfigSupported=original}
}"""


def crop(data,x,y):
    start=(y-14)*640+x-14
    return b"".join(data[i:i+29] for i in range(start,start+29*640,640))


def decoded(path,count):
    with subprocess.Popen(["ffmpeg","-v","error","-xerror","-nostdin","-threads","2","-i",str(path),
                           "-fps_mode","passthrough","-enc_time_base:v","1:1000000","-threads","1","-pix_fmt","gray","-f","rawvideo","-"],
                          stdout=subprocess.PIPE) as ff:
        for _ in range(count):
            pixels=ff.stdout.read(640*288)
            if len(pixels)!=640*288:
                raise ValueError("Missing pixels")
            yield pixels
        if ff.stdout.read(1) or ff.wait():
            raise ValueError("Unexpected decoder output")


def measure(path,reference,fps):
    rows=reference["rows"]
    frames=json.loads(subprocess.check_output([
        "ffprobe","-v","error","-threads","2","-show_entries",
        "stream=codec_name,width,height:frame=best_effort_timestamp_time:stream_tags=creation_time:format_tags=creation_time","-of","json",str(path)]))
    stream,=frames["streams"]
    for item in (stream,frames.get("format",{})):
        assert "creation_time" not in item.get("tags",{}), "Unexpected export wall clock"
    timestamps=[round(1e6*float(r["best_effort_timestamp_time"])) for r in frames["frames"]]
    assert len(timestamps)==len(rows) and (stream["width"],stream["height"])==(640,288)
    error=max(abs(t-r["pts"]) for t,r in zip(timestamps,rows))
    assert error<=1000 and all(a<b for a,b in zip(timestamps,timestamps[1:])),(path,error)
    active=frozen=longest=run=blank=noise=0
    total_blank=peak_blank=over_two=0
    previous=None
    digests=[]
    for row,pixels in zip(rows,decoded(path,len(rows)),strict=True):
        if row["active"]:
            active+=1
            x,y=row["x"],row["y"]
            still=crop(previous,x,y)==crop(pixels,x,y)
            frozen+=int(still)
            run=run+row["duration"] if still else 0
            longest=max(longest,run)
        else:
            run=0
        if row["blank"]:
            blank+=1
            patch=[abs(x-y) for x,y in zip(crop(previous,16,16),crop(pixels,16,16))]
            noise+=int(any(patch))
            total_blank+=sum(patch)
            peak_blank=max(peak_blank,max(patch))
            over_two+=int(max(patch)>2)
        digests.append(hashlib.sha256(pixels).digest())
        previous=pixels
    # Reproject decoded PTS onto nominal display ticks. Compare only pairs
    # strictly inside a known gap. Measure extra packets independently.
    waits=disturbed=interior=0
    for start,end in reference["holds"]:
        interior+=sum(start+1000<t<end-1000 for t in timestamps)
        last=None
        for k in range(start*fps//10**6+1,(end*fps+999_999)//10**6):
            time=round(k*1e6/fps)
            if not start+1000<time<end-1000:
                continue
            index=bisect_right(timestamps,time)-1
            assert index>=0
            if last is not None:
                waits+=1
                disturbed+=int(digests[index]!=last)
            last=digests[index]
    return dict(codec=stream["codec_name"],mode=reference["mode"],frames=len(rows),
                file_bytes=path.stat().st_size,active=active,frozen=frozen,longest_ms=round(longest/1000,3),
                blank=blank,noisy_blank=noise,peak_blank=peak_blank,blank_over_2=over_two,
                blank_mean=round(total_blank/(blank*29*29),6) if blank else None,
                intentional_wait=waits,noisy_wait=disturbed,
                holds=len(reference["holds"]),interior_packets=interior,max_pts_error_us=error,
                sha256=hashlib.sha256(path.read_bytes()).hexdigest())


def chromium(pw, use_playwright):
    # Do not silently prefer an unrelated system installation when the
    # study requests the shell paired with tests/requirements-browser.txt.
    path = None if use_playwright else shutil.which("google-chrome") or shutil.which("chromium")
    return pw.chromium.launch(executable_path=path)


def browser_option(parser):
    parser.add_argument("--playwright", action="store_true",
                        help="Use Playwright's bundled Chromium instead of searching PATH.")


def main():
    cmd=argparse.ArgumentParser(description=__doc__)
    browser_option(cmd)
    cmd.add_argument("out",type=Path)
    cmd.add_argument("--quick",action="store_true")
    cmd.add_argument("--avc",action="store_true",help="force the H.264 fallback instead of normal probes")
    cmd.add_argument("--detail",action="store_true",help="test the old detail hint on the small AVC fallback")
    cli=cmd.parse_args()
    if cli.detail and not cli.avc:
        cmd.error("--detail compares the --avc fallback only")
    cli.out.mkdir(parents=True,exist_ok=False)
    errors=[]
    with sync_playwright() as pw, chromium(pw, cli.playwright) as browser:
        page=browser.new_page(offline=True)
        page.on("request",lambda req: errors.append(req.url) if req.url.startswith(("http:","https:")) else None)
        page.on("pageerror",lambda error:errors.append(str(error)))
        page.goto((ROOT/"dist/v5/atelier.html").as_uri())
        if cli.detail:
            page.evaluate("""() => {
                const original=VideoEncoder.prototype.configure
                VideoEncoder.prototype.configure=function(config) {
                  return original.call(this, {...config,contentHint:'detail'})
                }
            }""")
        writer=None
        with (cli.out/"video.csv").open("x",encoding="utf-8",newline="") as stream:
            for work in WORKS:
                for container in (("mp4",) if cli.avc else ("mp4","webm")):
                    for fps in (30,60):
                        for scale in (1,2):
                            path=cli.out / f"{work}-{fps}-{scale}x.{container}"
                            with page.expect_download(timeout=240000) as download:
                                ref=page.evaluate(ENCODE,[work,container,fps,scale,cli.avc])
                            download.value.save_as(path)
                            row=dict(chromium=browser.version,work=work,container=container,fps=fps,
                                     scale=scale,**measure(path,ref,fps))
                            assert not errors,errors
                            if writer is None:
                                writer=csv.DictWriter(stream,fieldnames=list(row),lineterminator="\n")
                                writer.writeheader()
                            writer.writerow(row)
                            stream.flush()
                            print(path.name,row["codec"],row["frozen"],"/",row["active"],
                                  "tip freezes,",row["noisy_wait"],"/",row["intentional_wait"],"wait changes",flush=True)
                            if cli.quick:
                                return


if __name__=="__main__":
    main()
