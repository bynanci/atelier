"""Exercise an anonymous form using an explicitly synthetic clock and choices."""
import json
import re
import shutil
import sys
import tempfile
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import eval_brush_review as review  # noqa: E402

with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
    out = Path(tmp) / "forms"
    review.prepare(out)
    with pw.chromium.launch(executable_path=shutil.which("google-chrome")) as browser:
        p = browser.new_page(offline=True)
        errors = []
        p.on("pageerror", lambda e: errors.append(str(e)))
        p.route(re.compile("^https?://"), lambda r: (errors.append(r.request.url), r.abort()))
        p.goto((out / "educator-1.html").as_uri())
        assert not errors, errors
        with p.expect_download(timeout=90000) as info:
            p.evaluate("""() => {
              const el=id=>document.getElementById(id);
              // Only test navigation, blinding and download. Never persist these responses.
              const queue=[];
              window.requestAnimationFrame=f=>queue.push(f);
              for(let i=0;i<64;i++) {
                if(i%32===0) el('begin').click();
                if (!el('play').hidden) {
                  if(!el('next').disabled) throw Error('No viewing gate');
                  el('play').click();
                  queue.shift()(0);queue.shift()(60000);
                } else {
                  for(const k of ['count','heavy','stop']) el(k).value='1';
                }
                if (el('next').disabled||/fan-kuan|自然運筆|試看|atelier.brush-trial/.test(document.body.innerText))
                  throw Error('Check blind form');
                document.querySelector('[name=answer]').click();
                el('next').click();
              }
              if(el('save').hidden) throw Error('Incomplete');
              el('save').click();
            }""")
        response = json.loads(info.value.path().read_text(encoding="utf-8"))
        assert len(review.validate(response, review.version())) == 64
        assert not errors, errors
        print("PASS synthetic navigation of 64 blind trials, anonymous JSON, no outside requests")
