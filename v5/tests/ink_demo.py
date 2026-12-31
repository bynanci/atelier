"""Reproduce the offline loupe from three measured 60 fps Ma Yuan files.

The studio supplies the unencoded controls and tip positions. ffmpeg returns
the three decoded gray planes. No reference photograph or private log is read.
"""
import argparse
import base64
import csv
import hashlib
import json
from pathlib import Path
import shutil
import zlib
from playwright.sync_api import sync_playwright
from ink_video import ROOT, SETUP, WORKS, crop, decoded

WORK = WORKS[1]
SOURCE = SETUP + r"""
  for(let i=0;i<plan.count;i++)capture(i)
  return rows
}"""
REFERENCE = SETUP + r"""
  const {from,to,left,top,w,h}=format, frames=[]
  for(let i=0;i<=to;i++){
    const canvas=render(i)
    if(i<from) continue
    const data=canvas.getContext('2d').getImageData(left,top,w,h).data
    frames.push(btoa(String.fromCharCode(...Array.from({length:w*h},(_,k)=>luma(data,4*k)))))
  }
  return frames
}"""


def read_study(folder, ext, codec, browser):
    filename=f"{WORK}-60-1x.{ext}"
    movie=folder/filename
    with (folder/"video.csv").open(encoding="utf8") as file:
        record,=[r for r in csv.DictReader(file) if r["work"]==WORK and r["fps"]=="60"
                 and r["container"]==ext and r["scale"]=="1"]
    assert record["chromium"]==browser.version and record["codec"]==codec
    assert hashlib.sha256(movie.read_bytes()).hexdigest()==record["sha256"]
    return movie,record


def longest_run(rows, movie):
    previous=None
    longest=run=total=0
    for i,(row,pixels) in enumerate(zip(rows,decoded(movie,len(rows)),strict=True)):
        if row["active"] and crop(previous,row["x"],row["y"])==crop(pixels,row["x"],row["y"]):
            if not run:
                start=i
            run+=row["duration"]
            total+=1
            if run>longest:
                longest,first,last=run,start,i
        else:
            run=0
        previous=pixels
    if not longest:
        raise ValueError("The experiment no longer has a freeze to illustrate")
    return first,last,longest,total


def region(frame,x,y,w,h):
    return b"".join(frame[j*640+x:j*640+x+w] for j in range(y,y+h))


def excerpt(page,rows,avc,vp9,revised):
    first,last,duration,total=longest_run(rows,avc[0])
    assert total==int(avc[1]["frozen"]) and duration==round(1000*float(avc[1]["longest_ms"]))
    # Keep a reference frame before the excerpt so the first delta is well defined.
    start,end=max(first-5,0),min(last+5,len(rows)-1)
    selected=rows[start:end+1]
    tips=[r for r in selected if r["active"]]
    xs,ys=([r[axis] for r in tips] for axis in ("x","y"))
    w,h=max(76,max(xs)-min(xs)+36),max(58,max(ys)-min(ys)+36)
    left=max(0,min(640-w,(min(xs)+max(xs)-w)//2))
    top=max(0,min(288-h,(min(ys)+max(ys)-h)//2))
    instructions={"from":start,"to":end,"left":left,"top":top,"w":w,"h":h}
    raw=page.evaluate(REFERENCE,[WORK,instructions,60])
    channels=[[base64.b64decode(v,validate=True) for v in raw]]
    for movie,record in (avc,vp9,revised):
        assert int(record["frames"])==len(rows)
        view=[region(frame,left,top,w,h) for i,frame in enumerate(decoded(movie,len(rows))) if start<=i<=end]
        channels.append(view)
    for channel in channels:
        assert len(channel)==len(selected) and all(len(frame)==w*h for frame in channel)
    points=[]
    for i,row in enumerate(selected[1:],1):
        point=dict(pts=row["pts"],duration=row["duration"])
        if row["active"]:
            x,y=row["x"]-left,row["y"]-top
            assert 14<=x<w-14 and 14<=y<h-14
            offsets=[j*w+k for j in range(y-14,y+15) for k in range(x-14,x+15)]
            changes=[sum(c[i][n]!=c[i-1][n] for n in offsets) for c in channels]
            assert changes[0]>0
            if first<=i+start<=last:
                assert changes[1]==0 and changes[2]>0
            point.update(x=x,y=y,changes=changes)
        points.append(point)
    stream=b"".join(plane for channel in channels for plane in channel)
    return dict(id=WORK,chromium=avc[1]["chromium"],fps=60,width=w,height=h,left=left,top=top,
                first=first-start-1,last=last-start-1,duration=duration,points=points,
                sha256=[r["sha256"] for _,r in (avc,vp9,revised)],
                rawSHA256=hashlib.sha256(stream).hexdigest(),
                data=base64.b64encode(zlib.compress(stream,9)).decode())


def run(args):
    errors=[]
    with sync_playwright() as pw, pw.chromium.launch(
            executable_path=shutil.which("google-chrome") or shutil.which("chromium")) as browser:
        avc=read_study(args.h264,"mp4","h264",browser)
        vp9=read_study(args.vp9,"webm","vp9",browser)
        revised=read_study(args.revised,"mp4","h264",browser)
        assert revised[1]["sha256"]!=avc[1]["sha256"]
        page=browser.new_page(offline=True,service_workers="block")
        page.on("request",lambda r: errors.append(r.url) if r.url.startswith(("http:", "https:")) else None)
        page.on("pageerror",lambda error:errors.append(str(error)))
        page.goto((ROOT/"dist/v5/atelier.html").as_uri())
        rows=page.evaluate(SOURCE,[WORK,None,60])
        data=excerpt(page,rows,avc,vp9,revised)
        assert not errors,errors
    print({k:v for k,v in data.items() if k not in ("data","points")})
    print(data["points"])
    path=ROOT/"docs/quiet-studio/v6/lens.html"
    template=path.read_text(encoding="utf8")
    marker='<script type="application/json" id="study">'
    a=template.index(marker)+len(marker)
    b=template.index("</script>",a)
    body=json.dumps(data,separators=(",",":"),allow_nan=False)
    result=template[:a]+body+template[b:]
    if args.out:
        with args.out.open("x",encoding="utf-8",newline="\n") as fp:
            fp.write(result)
    elif result!=template:
        raise SystemExit("The measured section is different. Inspect a fresh --out file.")
    print("PASS",len(result.encode("utf8")),"bytes",data["rawSHA256"])


if __name__=="__main__":
    cli=argparse.ArgumentParser()
    cli.add_argument("h264",type=Path,help="comparison folder from ink_video.py --avc --detail")
    cli.add_argument("vp9",type=Path,help="directory from ink_video.py")
    cli.add_argument("revised",type=Path,help="candidate folder from ink_video.py --avc")
    cli.add_argument("--out",type=Path,help="create a new HTML copy instead of comparing")
    run(cli.parse_args())
