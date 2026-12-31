"""Developer experiment. Instrument WebCodecs only in an isolated test page."""
import argparse
import csv
from pathlib import Path
from playwright.sync_api import sync_playwright
from ink_video import ROOT, ENCODE, WORKS, browser_option, chromium, measure

OVERRIDE=r"""({hint,q,intra,bitrate})=>{
  const orig=VideoEncoder.prototype,keys=new WeakMap()
  const configure=orig.configure,encode=orig.encode
  orig.configure=function(options){
    const input={...options}
    if(bitrate && input.codec.startsWith('avc1') && input.bitrate)input.bitrate=bitrate
    keys.set(this,-Infinity)
    if(hint)input.contentHint=hint
    else delete input.contentHint
    return configure.call(this,input)
  }
  orig.encode=function(frame,options){
    options={...options}
    options.keyFrame=intra || frame.timestamp-keys.get(this)>=2000000
    if(options.keyFrame)keys.set(this,frame.timestamp)
    for(const name of ["vp9","av1","avc"]){
      if(options[name]&&q!==null)options[name]={quantizer:q}
    }
    return encode.call(this,frame,options)
  }
}"""


def profiles(experiment):
    if experiment=="rates":
        # Worst sustained loss during the first three-work AVC run.
        for bitrate in (6_000_000,12_000_000,16_000_000):
            for hint in ("detail",""):
                for intra in (False,True):
                    yield "avc",WORKS[1],60,hint,bitrate,intra
        return
    for codec in ("vp9","av1","avc"):
        if experiment=="control":
            for work in WORKS:
                for fps in (30,60):
                    yield codec,work,fps,"",None if codec=="avc" else 18,False
            continue
        if experiment=="tune":
            if codec=="av1":
                for q in (12,10,16):
                    for work in WORKS:
                        for fps in (30,60):
                            yield codec,work,fps,"detail",q,False
            continue
        if experiment=="confirm":
            if codec!="avc":
                for work in WORKS:
                    for fps in (30,60):
                        yield codec,work,fps,"detail",0,False
            continue
        # Select with one work at 30 fps only, then validate separately.
        cases=[("",18,False),("detail",18,False),("detail",14,False),
               ("detail",8,False),("detail",0,False),("detail",14,True)]
        if codec=="avc":
            cases=[("",None,False),("detail",None,False),("detail",None,True)]
        for hint,q,intra in cases:
            yield codec,WORKS[0],30,hint,q,intra


def run(folder,experiment,use_playwright=False):
    folder.mkdir(parents=True,exist_ok=False)
    errors=[]
    with sync_playwright() as pw, chromium(pw, use_playwright) as browser:
        with (folder/"video.csv").open("x",encoding="utf-8",newline="") as f:
            writer=None
            for j,(codec,work,fps,hint,q,intra) in enumerate(profiles(experiment)):
                container="webm" if codec=="vp9" else "mp4"
                page=browser.new_page(offline=True)
                page.on("request",lambda req: errors.append(req.url) if req.url.startswith(("http:","https:")) else None)
                page.on("pageerror",lambda err:errors.append(str(err)))
                page.goto((ROOT/"dist/v5/atelier.html").as_uri())
                settings=dict(hint=hint)
                settings["bitrate" if experiment=="rates" else "q"]=q
                settings["intra"]=intra
                page.evaluate(OVERRIDE,settings)
                path=folder/f"{codec}-{j}.{container}"
                with page.expect_download(timeout=240000) as download:
                    ref=page.evaluate(ENCODE,[work,container,fps,1,codec=="avc"])
                download.value.save_as(path)
                page.close()
                assert ref["codec"]==codec and not errors,(ref["codec"],errors)
                row=dict(chromium=browser.version,work=work,container=container,fps=fps,
                         **settings,**measure(path,ref,fps))
                if writer is None:
                    writer=csv.DictWriter(f,fieldnames=list(row),lineterminator="\n")
                    writer.writeheader()
                writer.writerow(row)
                f.flush()
                print(path.name,hint,q,intra,row["file_bytes"],row["frozen"],row["blank_mean"],flush=True)


if __name__=="__main__":
    cli=argparse.ArgumentParser()
    cli.add_argument("directory",type=Path)
    group=cli.add_mutually_exclusive_group()
    group.add_argument("--confirm",dest="experiment",action="store_const",const="confirm",
                       help="check Q0 on every study at both frame rates")
    group.add_argument("--control",dest="experiment",action="store_const",const="control",
                       help="compare pre-tuning Q18, 2 s keyframes and no content hint")
    group.add_argument("--tune-av1",dest="experiment",action="store_const",const="tune",
                       help="compare Q12, Q10 and Q16 across all three studies")
    group.add_argument("--rates",dest="experiment",action="store_const",const="rates",
                       help="test the effect of bitrate, detail and intra frames on Ma Yuan at 60 fps")
    browser_option(cli)
    args=cli.parse_args()
    run(args.directory,args.experiment,args.playwright)
