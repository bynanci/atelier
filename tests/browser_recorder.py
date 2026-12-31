"""Real WebCodecs frames, streaming writes, local playback and offline ZIP fallback."""
import base64
import hashlib
import io
import re
import shutil
import tempfile
import zipfile
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
APP = (ROOT/"dist/atelier.html").as_uri()

STRESS = """async () => {
  const ctx=Object.assign(document.createElement('canvas'),{width:64,height:32}).getContext('2d');
  let created=0,closed=0,live=0,packets=0,peak=0;
  class Counted {
    constructor(source,args) {
      const f=new VideoFrame(source,args),close=f.close.bind(f);
      created++;live++;
      f.close=()=>{close();if(f.format!==null)throw Error("native frame still open");closed++;live--;};
      return f;
    }
  }
  class Encoder extends VideoEncoder {
    encode(frame,opts) {super.encode(frame,opts);peak=Math.max(peak,this.encodeQueueSize);}
  }
  const {config}=await AtelierRecorder.profile('webm',64,32,24);
  await AtelierRecorder.encodeFrames({config,fps:24,count:1000,
    runtime:{VideoFrame:Counted,VideoEncoder:Encoder},
    render(i) {
      if(live!==0)throw Error("unclosed frame");
      ctx.fillStyle=i%2?"#ffffee":"#342811";ctx.fillRect(0,0,64,32);
      return ctx.canvas;
    },
    write(chunk) {if(chunk.byteLength>0)packets++}
  });
  return {created,closed,packets,live,peak};
}"""

PLAY = """async path => {
  const f=document.createElement("video");
  f.muted=true;
  document.body.append(f);
  const blob=new Blob([Uint8Array.from(atob(path.bytes),c=>c.charCodeAt(0))],{type:"video/"+path.ext});
  f.src=URL.createObjectURL(blob);
  try {
    return await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error("decoder timed out waiting for the requested frames")),20000);
      f.onerror=()=>reject(Error(f.error?.message));
      f.onloadeddata=async ()=>{
        const canvas=Object.assign(document.createElement('canvas'),{width:640,height:288});
        const ctx=canvas.getContext("2d");
        const grab=t=>new Promise(done=>{
          // A seek may finish before the compositor presents the new frame.
          // Only sample pixels from a frame at the requested media time.
          const sample=(_,metadata)=>{
            if(Math.abs(metadata.mediaTime-t)>1/path.fps+.002){
              f.requestVideoFrameCallback(sample);
              return;
            }
            ctx.drawImage(f,0,0);
            done(ctx.getImageData(0,0,640,288).data);
          };
          f.requestVideoFrameCallback(sample);
          f.currentTime=t;
        });
        const a=await grab(path.times[0]), b=await grab(path.times[1]);
        let changed=0;
        for(let i=0;i<a.length;i+=4) if(Math.abs(a[i+1]-b[i+1])>=20) changed++;
        clearTimeout(timer);
        resolve([f.videoWidth,f.videoHeight,f.duration,changed]);
      };
    });
  } finally { URL.revokeObjectURL(f.src);f.remove(); }
}"""

STREAM = """async () => {
  const work=ATELIER_CANON[0],log=AtelierChronicle.study(work,AtelierStudies[work.id]);
  const clock=AtelierChronicle.timeline(log,0),plan=AtelierRecorder.schedule(clock,{every:4});
  // In-memory stand-in for the user-selected, random-access file handle.
  const bytes=new Uint8Array(2e6);
  let size=0,writes=0;
  const stream={async write({position,data}) {
    bytes.set(data,position);size=Math.max(size,position+data.byteLength);writes++;
  }};
  const {blob}=await AtelierRecorder.video({plan,format:"webm",stream,
    ...AtelierRecorder.movieFrames(log,null,plan,true,false)});
  return [blob===null,size,writes,Array.from(bytes.slice(0,4))];
}"""

# Check the media-specific lesson in the rendered frame. Collect text calls
# in the test only, without changing the exported pixels or network policy.
NOTES = """() => {
  const work=ATELIER_CANON[0],packet=AtelierStudies[work.id];
  const log=AtelierChronicle.study(work,packet);
  const plan=AtelierRecorder.schedule(AtelierChronicle.timeline(log,0),{every:1,fps:12});
  for(const zh of [true,false]){
    const movie=AtelierRecorder.movieFrames(log,null,plan,zh,true);
    const ctx=movie.canvas.getContext("2d"),fill=ctx.fillText,lines=[];
    ctx.fillText=function(...args){
      if(args[2]>30) lines.push(args[0]);
      if(args[2]>=116) throw Error("Clipped annotation");
      fill.apply(this,args);
    };
    for(const [index,n] of [[0,0],[4,2],[13,1],[18,3]]) {
      lines.length=0;
      movie.render(index);
      if(lines.join('').trim()!==packet.notes[zh?'zh':'en'][n])return false;
    }
  }
  return true;
}"""


def save(page, path):
    with page.expect_download(timeout=90000) as d:
        page.locator(".ar-export button").first.click()
    d.value.save_as(path)
    return path.read_bytes()


def mp4_timing(data):
    """Expose container sample and media-header clocks when duration diverges."""
    tables = []
    at = 0
    while True:
        at = data.find(b"stts", at)
        if at < 0:
            break
        version_flags = int.from_bytes(data[at + 4:at + 8], "big")
        entries = int.from_bytes(data[at + 8:at + 12], "big")
        rows = []
        cursor = at + 12
        for _ in range(min(entries, 8)):
            rows.append((int.from_bytes(data[cursor:cursor + 4], "big"),
                         int.from_bytes(data[cursor + 4:cursor + 8], "big")))
            cursor += 8
        tables.append((version_flags, entries, rows))
        at += 4
    headers = []
    at = 0
    while True:
        at = data.find(b"mdhd", at)
        if at < 0:
            break
        version = data[at + 4]
        clock = at + (24 if version == 1 else 16)
        timescale = int.from_bytes(data[clock:clock + 4], "big")
        size = 8 if version == 1 else 4
        duration = int.from_bytes(data[clock + 4:clock + 4 + size], "big")
        headers.append((version, timescale, duration))
        at += 4
    return {"stts": tables, "mdhd": headers}


def run(browser, tmp):
    errors = []
    ctx = browser.new_context(offline=True)
    ctx.on("request", lambda r: errors.append(r.url) if r.url.startswith(("http:", "https:")) else None)
    ctx.on("page", lambda p: p.on("pageerror", lambda e: errors.append(str(e))))
    page = ctx.new_page()
    page.set_default_timeout(20000)
    page.goto(APP + "?collection#en")
    assert page.evaluate("isSecureContext && !!crypto.subtle && !!globalThis.VideoEncoder")
    assert page.evaluate(NOTES)
    stats = page.evaluate(STRESS)
    assert stats["created"] == stats["closed"] == stats["packets"] == 1000 and not stats["live"]
    assert 0 < stats["peak"] <= 4
    print("PASS 1000 native frames", stats)
    ok, size, writes, magic = page.evaluate(STREAM)
    assert ok and size > 1000 and writes and magic == [26, 69, 223, 163]
    page.locator(".tactile-study-btn").first.click()
    page.locator(".watch-study").click()
    page.locator(".ar-export summary").click()
    selectors = page.locator(".ar-export select")
    expect(selectors.nth(2)).to_have_value("0")
    expect(selectors.last).to_have_value("30")
    estimate = page.locator(".ar-export small[aria-live]")
    expect(estimate).to_contain_text("Brush motion")
    selectors.first.select_option("zip")
    expect(selectors.nth(2)).to_have_value("1")
    expect(selectors.last).to_have_value("12")
    page.locator(".ar-options select").last.select_option("0")
    expect(estimate).to_contain_text("19 frames")
    selectors.first.select_option("mp4")
    page.locator(".ar-motion").select_option("records")
    expect(estimate).to_contain_text("Individual records")
    page.locator(".ar-motion").select_option("natural")
    page.locator(".ar-options select").last.select_option("1")
    expect(selectors.nth(2)).to_have_value("0")
    expect(selectors.last).to_have_value("30")
    times = page.evaluate("""() => {
      const id=document.querySelector('.tactile-study-btn').dataset.id;
      const w=ATELIER_CANON.find(item=>item.id===id),p=AtelierStudies[id];
      if(!w||!p)throw Error(`Missing selected study ${id}`);
      const clock=AtelierChronicle.timeline(AtelierMotion.view(AtelierChronicle.study(w,p),p));
      const main=clock.items[2];
      return [.25,.58].map(u=>(main.start+u*(main.end-main.start))/1000);
    }""")
    for annotated, ext in enumerate(("mp4", "webm")):
        fps = 60 if annotated else 30
        speed = 2 if annotated else 1
        selectors.first.select_option(ext)
        selectors.nth(1).select_option(str(annotated))
        if annotated:
            selectors.last.select_option("60")
            page.locator(".ar-options select").nth(1).select_option("2")
        frame_count = re.search(r"\b(\d+) frames\b", estimate.inner_text())
        assert frame_count, estimate.inner_text()
        count = int(frame_count.group(1))
        duration_label = re.search(r"\b(\d+(?:\.\d+)?) s\b", estimate.inner_text())
        assert duration_label, estimate.inner_text()
        expected_seconds = float(duration_label.group(1))
        data = save(page, tmp/f"replay.{ext}")
        exported = page.locator(".ar-export [role='status']").inner_text()
        assert f"{count} frames" in exported, (ext, estimate.inner_text(), exported)
        assert len(data) > 3000
        assert b"ftyp" == data[4:8] if ext == "mp4" else data.startswith(b"\x1aE\xdf\xa3")
        w, h, seconds, changed = page.evaluate(PLAY, {
            "bytes": base64.b64encode(data).decode(), "ext": ext, "fps": fps,
            "times": [t / speed for t in times],
        })
        assert (w, h) == (640, 404 if annotated else 288)
        duration_error = abs(seconds - expected_seconds)
        assert duration_error < 1/fps + 0.005, (
            ext, seconds, count, fps, expected_seconds, duration_error,
            mp4_timing(data) if ext == "mp4" else None,
        )
        assert changed > 1000, changed
        print("PASS offline", ext, w, h, fps, "fps", seconds, "s", changed, "changed pixels within one pass")
    # Switching the format restores the previous lossless record timing.
    selectors.first.select_option("zip")
    selectors.nth(1).select_option("0")
    page.locator(".ar-options select").last.select_option("0")
    expect(estimate).to_contain_text("19 frames")
    expect(selectors.last).to_have_value("12")
    with zipfile.ZipFile(io.BytesIO(save(page, tmp/"original-steps.zip"))) as archive:
        assert len(archive.namelist()) == 19
        last = archive.read(archive.namelist()[-1])
        assert page.locator(".ar-paper").evaluate("""async (c,bytes)=>{
          const image=await createImageBitmap(new Blob([Uint8Array.from(atob(bytes),c=>c.charCodeAt(0))],
            {type:"image/png"}));
          const target=c.cloneNode();
          target.getContext("2d").drawImage(image,0,0);
          image.close();
          return target.toDataURL()===c.toDataURL();
        }""",base64.b64encode(last).decode())
    page.close()

    # Standard canvas fallback with no codec API or muxer. A second export
    # must yield byte-identical PNG files. Never use MediaRecorder or a CDN.
    fallback = ctx.new_page()
    fallback.add_init_script("Object.defineProperty(globalThis,'VideoEncoder',{value:undefined});")
    fallback.goto(APP)
    fallback.click("#chronicle")
    fallback.locator(".ar-options select").last.select_option("0")
    fallback.locator(".ar-export summary").click()
    expect(fallback.locator(".ar-export select").first).to_have_value("zip")
    expect(fallback.locator(".ar-export select").nth(2)).to_have_value("1")
    expect(fallback.locator(".ar-export select").last).to_have_value("12")
    fallback.locator(".ar-export select").nth(2).select_option("5")
    for i in range(2):
        raw = save(fallback, tmp/f"frames{i}.zip")
        with zipfile.ZipFile(io.BytesIO(raw)) as archive:
            assert archive.testzip() is None
            assert archive.namelist() == [f"frame-{n:06}.png" for n in range(1, 5)]
            digests = [hashlib.sha256(archive.read(name)).digest() for name in archive.namelist()]
            assert len(set(digests)) == 4
            if i:
                assert digests == original
            original = digests
    ctx.close()
    assert not errors, errors
    print("PASS StreamTarget, deterministic PNG ZIP fallback, 0 external requests")


if __name__ == "__main__":
    with sync_playwright() as pw, tempfile.TemporaryDirectory() as folder:
        with pw.chromium.launch(executable_path=shutil.which("google-chrome") or shutil.which("chromium")) as b:
            run(b, Path(folder))
