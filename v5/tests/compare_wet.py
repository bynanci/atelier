"""Compare two trusted local Atelier builds via the same Chromium SwiftShader.
Usage from repository root: python3 v5/tests/compare_wet.py before.html after.html
Software regression only. No hardware matrix or release thresholds.
"""
from pathlib import Path
from playwright.sync_api import sync_playwright
from statistics import median
import hashlib
import sys
from studio_v6 import SHADER_FLAGS

TEST="""async ({format,w,h,mode}) => {
  const field=await AtelierWetGPU.gpuField({w,h,rate:.3,seep:.42},format)
  try {
    const data=new Uint8Array(w*h*4), signatures=[]
    const hash=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),
      x=>x.toString(16).padStart(2,'0')).join('')
    for(let k=0;k<data.length;k+=4) data.set([8,3,k&255,0],k)
    if (mode==='steps') {
      const times=[]
      for(let s=0;s<30;s++){
        const t=performance.now()
        field.step(data)
        await field.settle()
        if(s>=6)times.push(performance.now()-t)
      }
      return {times,digest:await hash(await field.readState())}
    }
    if (mode==='read') {
      field.step(data); await field.settle()
      const times=[]
      let bytes
      for(let i=0;i<27;i++){
        const t=performance.now(); bytes=await field.read()
        if(i>=3)times.push(performance.now()-t)
      }
      return {times,digest:await hash(bytes)}
    }
    for(let s=0;s<14;s++) {
      if(s===9)field.reset()
      for (let i=0;i<w*h;i++){
        const wet=s===4||s===5||s===11||(s===1&&(i%w===0||i%w===w-1||i<w||i>=w*(h-1)))||
            (s===8&&i%17===0)||(s===12&&i%29===0)
        data.set([wet?(i*13+s*11)%201:0,wet?(i*99+s*5)%167:0,(i*7)%256,s===7?2:s===13?1:0],4*i)
      }
      field.step(data)
      const raw=await field.readState(), display=await field.read()
      if(!display.every((v,i)=>v===Math.round(Math.min(255,raw[i]))))throw Error('readback')
      signatures.push(await hash(raw),await hash(display))
    }
    return {signatures}
  }finally{field.close()}
}"""
def main():
    sources=[Path(s).resolve() for s in sys.argv[1:]]
    if len(sources)!=2:
        raise SystemExit(__doc__)
    with sync_playwright() as pw, pw.chromium.launch(args=SHADER_FLAGS) as browser:
        print('Chromium', browser.version, 'SwiftShader only. Steps ABBA. Reads ABBA BAAB.')
        pages=[]
        for src in sources:
            print(hashlib.sha256(src.read_bytes()).hexdigest())
            page=browser.new_page(service_workers='block')
            url='http://127.0.0.1/atelier.html'
            def local(route, request, src=src):
                if request.url == url and request.is_navigation_request():
                    route.fulfill(path=src, content_type='text/html; charset=utf-8')
                else:
                    route.abort()
            page.route('**/*', local)
            page.goto(url)
            adapter=page.evaluate("async () => (await navigator.gpu.requestAdapter()).info.architecture")
            assert adapter=='swiftshader',adapter
            pages.append(page)
        def run(index,mode,w,h):
            pages[index].bring_to_front()
            return pages[index].evaluate(TEST,dict(mode=mode,format=fmt,w=w,h=h))
        for fmt in ['rgba16float','rgba8unorm']:
            for w,h in [(1,1),(1,13),(13,1),(19,11),(33,543)]:
                a,b=(run(i,'check',w,h)['signatures'] for i in (0,1))
                assert a==b, (fmt,w,h,[i for i in range(len(a)) if a[i]!=b[i]])
                print('PASS',fmt,w,h,len(a)//2,'steps, state + display')
        for fmt in ['rgba16float','rgba8unorm']:
            for mode,w,h,order in [('steps',192,108,[0,1,1,0]),('read',1920,1080,[0,1,1,0,1,0,0,1])]:
                groups=[[],[]]
                digests=set()
                for i in order:
                    r=run(i,mode,w,h)
                    groups[i].extend(r['times'])
                    digests.add(r['digest'])
                assert len(digests)==1, (fmt,mode,'difference')
                med=[round(median(v),3) for v in groups]
                def iqr(xs):
                    s=sorted(xs); n=len(s)
                    return round(median(s[(n+1)//2:])-median(s[:n//2]),3)
                print(fmt,mode,w,h,'samples per build',len(groups[0]),'median ms',med,'iqr ms',[iqr(v) for v in groups],'same state/output')
                print('per-run medians ms',[[round(median(g[i:i+24]),3) for i in range(0,len(g),24)] for g in groups])
                print('timings ms',[[round(v,3) for v in g] for g in groups])
if __name__=='__main__': main()
