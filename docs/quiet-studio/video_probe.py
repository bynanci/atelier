"""Matched-frame audit of local, unannotated exports. Playwright and FFmpeg are test tools only."""
from __future__ import annotations

import argparse
import csv
import json
import re
import shutil
import subprocess
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
WORKS = ("fan-kuan-travelers-1000", "ma-yuan-angler-1195", "xu-wei-miscellaneous-flowers-1575")
ENCODE = """async ([id, fps, format, bitrateScale]) => {
  const w=ATELIER_CANON.find(a=>a.id===id), p=AtelierStudies[id];
  const log=AtelierMotion.view(AtelierChronicle.study(w,p),p);
  const plan=AtelierRecorder.schedule(AtelierChronicle.timeline(log),{fps});
  const {canvas,render}=AtelierRecorder.movieFrames(log,null,plan,true,false);
  const rows=[];
  let prev,prevM;
  const record=i=>{
    const c=render(i),m=plan.at(i),ctx=c.getContext('2d');
    const curr=ctx.getImageData(0,0,640,288).data;
    const tip=[1,2,4].includes(m.stage)&&!m.pause&&AtelierMotion.tip(m);
    const delta=(x,y,r)=>{
      let total=0;
      for(let j=y-r;j<=y+r;j++) for(let k=x-r;k<=x+r;k++) {
        const q=4*(j*640+k);
        const luma=data=>(77*data[q]+150*data[q+1]+29*data[q+2]+128)>>8;
        total+=Math.abs(luma(curr)-luma(prev));
      }
      return total;
    };
    const x=tip&&Math.min(625,Math.max(14,Math.round(tip[0])));
    const y=tip&&Math.min(273,Math.max(14,Math.round(tip[1])));
    rows.push({x,y,change:tip&&prev&&prevM.index===m.index?delta(x,y,14):0,
      blank:!!prev&&!!tip&&!delta(16,16,14),hold:!!m.pause&&m.pause===prevM?.pause});
    prev=curr;prevM=m;
    return c;
  };
  let blob, target=0;
  if(format==="zip"){
    ({blob}=await AtelierRecorder.pngZip({plan,render:record,progress(){}}));
  }else{
    const {config}=await AtelierRecorder.profile(format,640,288,fps);
    target=config.bitrate*bitrateScale;
    ({blob}=await AtelierRecorder.video({plan,canvas,render:record,format,bitrateScale}));
  }
  const a=document.createElement('a');a.download='local.'+format;
  a.href=URL.createObjectURL(blob);a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
  return {rows, target};
}"""


def crop(data, x, y):
    start = (y-14)*640+x-14
    return b"".join(data[i:i+29] for i in range(start, start+29*640, 640))


def measure(path, fps, rows, on_tip=None):
    probe = json.loads(subprocess.check_output([
        "ffprobe", "-v", "error", "-show_entries",
        "stream=codec_name,width,height:frame=best_effort_timestamp_time", "-of", "json", str(path),
    ]))
    stream, = probe["streams"]
    times = [float(r["best_effort_timestamp_time"]) for r in probe["frames"]]
    if len(rows) != len(times) or (stream["width"], stream["height"]) != (640, 288):
        raise ValueError(f"Unexpected decoded stream in {path}")
    if max(abs(1000*t - 1000*i/fps) for i, t in enumerate(times)) > 1.01:
        raise ValueError(f"Timestamp drift in {path}")
    active = frozen = run = longest = blank = noise = waits = disturbed = 0
    prev = None
    with subprocess.Popen([
        "ffmpeg", "-v", "error", "-xerror", "-nostdin", "-threads", "2", "-i", str(path),
        "-fps_mode", "passthrough", "-pix_fmt", "gray", "-f", "rawvideo", "-",
    ], stdout=subprocess.PIPE) as process:
        for i, row in enumerate(rows):
            data = process.stdout.read(640*288)
            if len(data) != 640*288:
                raise ValueError("Missing frame")
            if row["change"]:
                x, y = row["x"], row["y"]
                active += 1
                before, after = crop(prev, x, y), crop(data, x, y)
                still = before == after
                if on_tip:
                    on_tip(i, before, after)
                frozen += int(still)
                run = run+1 if still else 0
                longest = max(longest, run)
            else:
                run = 0
            if row["blank"]:
                blank += 1
                noise += int(crop(prev, 16, 16) != crop(data, 16, 16))
            if row["hold"]:
                waits += 1
                disturbed += int(prev != data)
            prev = data
        if process.stdout.read(1) or process.wait():
            raise ValueError("Unexpected decoder output")
    return dict(codec=stream["codec_name"], frames=len(rows), file_bytes=path.stat().st_size,
                active=active, frozen=frozen, longest_ms=round(longest*1000/fps, 2),
                blank=blank, noisy_blank=noise, intentional_wait=waits, noisy_wait=disturbed)


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("directory", type=Path, help="new directory for local videos and the CSV report")
    ap.add_argument("--quick", action="store_true", help="one 30 fps export of Fan Kuan")
    args = ap.parse_args()
    args.directory.mkdir(parents=True, exist_ok=False)
    errors = []
    with sync_playwright() as pw, pw.chromium.launch(executable_path=shutil.which("google-chrome")) as browser:
        page = browser.new_page(offline=True)
        page.route(re.compile("^https?://"), lambda r: (errors.append(r.request.url), r.abort()))
        page.on("pageerror", lambda e: errors.append(str(e)))
        studio = ROOT / "dist/atelier.html"
        if not studio.exists():
            studio = ROOT / "atelier.html"
        page.goto(studio.as_uri())
        writer = None
        with (args.directory / "video.csv").open("x", encoding="utf-8", newline="") as f:
            for work in WORKS:
                for fmt in ("mp4", "webm"):
                    for fps in (30, 60):
                        for scale in (1, 2):
                            path = args.directory / f"{work}-{fps}-{scale}x.{fmt}"
                            with page.expect_download(timeout=240000) as d:
                                ref = page.evaluate(ENCODE, [work, fps, fmt, scale])
                            d.value.save_as(path)
                            data = dict(chromium=browser.version, work=work, container=fmt, fps=fps,
                                        scale=scale, target_bps=ref["target"], **measure(path, fps, ref["rows"]))
                            assert not errors, errors
                            if writer is None:
                                writer = csv.DictWriter(f, fieldnames=list(data), lineterminator="\n")
                                writer.writeheader()
                            writer.writerow(data)
                            f.flush()
                            print(path.name, data["active"], data["frozen"], data["longest_ms"], flush=True)
                            if args.quick:
                                return


if __name__ == "__main__":
    main()
