#!/usr/bin/env python3
"""Build a small offline teaching kit from public sources only."""

from __future__ import annotations

import argparse
import base64
import hashlib
import io
import re
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
sys.path.insert(0, str(ROOT / "skills/atelier/scripts"))

import build_mcpb  # noqa: E402
import build_studio  # noqa: E402
import chronicle  # noqa: E402
import pack_atelier_archive as archive  # noqa: E402
import tactile_paint  # noqa: E402

README = """Atelier · 兩天之間 / Between two days

解壓後在瀏覽器打開 atelier.html。可全程離線，無須註冊。
1. 寫「兩筆，第一筆重，第二筆很輕。第二筆停在一半，別補完。」
   按「讓文字入畫」與「看這一筆」。拖到一半，再回頭看看收筆。
2. 按「紙上課」與「並排播放」。左右兩張紙共用一個時鐘。
3. 關閉紙上課，按「研習與手繪」。展開「跨日畫冊」，按「讀入畫冊」，
   選 two-days.atelier。按一頁的「回看」。展開「濕中濕與紙面聲」，
   選「紙面 · 半尺寸」，按「看主筆」後試「吸水」。聲音須另外開啟。
4. 回到自己的稿子，展開「紙上尺度」。借一把尺量螢幕上的參考線。
   列印時請選實際大小，量紙上的 50 mm 線段再判斷比例。

從白紙開始，或寫「一筆，往右，畫到一半就停。剩下我自己來。」
按「接著畫」可親手續筆。試試「兩筆，第二筆我來畫。」看看留下的位置。

也可在畫室分別寫「紅月亮，不對，藍色」「紅月亮，也許藍色」
和「月亮又紅又藍」。看看同一顆月亮上的藍色各落在哪裡。
另開 meaning-trial.html 可自願參加獨立的離線辨識試驗。自己寫九句，
分兩輪看畫，左右互換。可隨時退出，只有自己選擇下載才會存下匿名計數。

另開 pressure.html，拖曳同一條時間軸，比對起收、頓挫和力道。
用 lens.html 逐格檢查淡墨在 MP4 與 WebM 裡留下的變化。
two-days.atelier 是取材於范寬與徐渭的模擬練習。時間為虛構範例。
重新開啟頁面會清空未另存的紀錄。個人畫冊沒有加密。
spacetime-check.html 可單獨打開測試 3D 效能。資料留在本機。

Extract the files and open atelier.html offline. Switch to English if needed.
1. Try “Two strokes. The first heavy, the second light. Stop the second halfway.”
   Make the draft and follow the brush. Drag the time control in either direction.
2. In Paper lessons play a pair of exercises side by side on one clock.
3. Open the study and hand replay, expand Notebook and load two-days.atelier.
   Replay either sitting. Try blotting a study with the wet field enabled.
4. Back on your draft, use the paper scale with a ruler. Print at actual size
   and check the 50 mm bar before trusting the scale.

Start with blank paper or try “One stroke to the right. Stop halfway.
I’ll take it from here.” Choose “Take the brush” to continue by hand.

Compare “A red moon. No, blue.”, “A red moon… maybe blue.” and “A moon
that is both red and blue.” in the studio. Notice where the blue lands.
Open meaning-trial.html separately for the optional offline recognition study.
Write nine descriptions of your own and compare pairs twice with sides swapped.
Exit at any time. Only anonymous counts can be saved, by your choice.

Open pressure.html to compare two brush movements on a shared clock.
Open lens.html to see what MP4 and WebM preserve in a faint mark.
Both dates are fictional. Both studies after Fan Kuan and Xu Wei are simulations.
Save before closing. Notebook files are unencrypted. The optional hardware test
in spacetime-check.html runs entirely on your device.
"""


def notebook() -> bytes:
    """Two fictional sittings. No host paths, personal notes, input files or wall clock."""
    works = {item["id"]: item for item in tactile_paint.load_canon()}
    sessions = []
    for date, work in (
        ("2000-04-19", "fan-kuan-travelers-1000"),
        ("2000-04-20", "xu-wei-miscellaneous-flowers-1575"),
    ):
        item = works[work]
        log = chronicle.serialize(*chronicle.study(item, tactile_paint.study_packet(item)))
        sessions.append((date + "T09:00:00+08:00", date + "T09:15:00+08:00", {"chronicle.jsonl": log}))
    data = archive.pack(sessions)
    archive.verify(data)
    return data


def pressure() -> bytes:
    page = (ROOT / "docs/quiet-studio/pressure.html").read_text(encoding="utf-8")
    for name in ("brush", "material-data", "touch"):
        tag = f'<script src="../../gallery/{name}.js"></script>'
        if page.count(tag) != 1:
            raise ValueError(f"Missing pressure study script {name}")
        page = page.replace(tag, build_studio.script(build_studio.read(f"{name}.js")))
    if "<script src=" in page:
        raise ValueError("Unbundled script in the pressure study")
    return page.encode()


def meaning_trial() -> bytes:
    """Embed only the public renderer and empty study form, with exact CSP hashes."""
    folder = ROOT / "evals/meaning"
    page = (folder / "trial.html").read_text(encoding="utf-8")
    gallery = ("canon-data", "resonances", "material-data", "materials", "gesture",
               "meaning", "reading", "pigment", "brush", "touch", "paint")
    sources = [f"../../gallery/{name}.js" for name in gallery] + ["trial.js"]
    tags = [f'<script defer src="{src}"></script>' for src in sources]
    style = '<link rel="stylesheet" href="trial.css">'
    policy = "script-src 'self'; style-src 'self'"
    if (re.findall(r"<script\b[^>]*></script>", page) != tags or
            any(page.count(marker) != 1 for marker in (style, policy, "</body>"))):
        raise ValueError("Unexpected meaning study dependencies or policy")
    for tag in tags:
        page = page.replace(tag, "")
    if re.search(r"<(?:script|style|link)\b", page.replace(style, ""), re.I):
        raise ValueError("Unlisted dependency in the meaning study")

    def digest(text: str) -> str:
        return "'sha256-" + base64.b64encode(hashlib.sha256(text.encode()).digest()).decode() + "'"

    css = (folder / "trial.css").read_text(encoding="utf-8")
    if "</style" in css.lower():
        raise ValueError("Invalid inline study CSS")
    scripts = [build_studio.script((folder / src).read_text(encoding="utf-8")) for src in sources]
    hashes = " ".join(digest(tag.removeprefix("<script>").removesuffix("</script>")) for tag in scripts)
    page = page.replace(policy, f"script-src {hashes}; style-src {digest(css)}")
    page = page.replace(style, f"<style>{css}</style>")
    # Inline scripts lack defer semantics. Start after all controls are present.
    return page.replace("</body>", "\n".join(scripts) + "\n</body>").encode()


def package() -> bytes:
    files = {
        "atelier.html": build_studio.build_html().encode(),
        "meaning-trial.html": meaning_trial(),
        "pressure.html": pressure(),
        "lens.html": (ROOT / "docs/quiet-studio/lens.html").read_bytes(),
        "spacetime-check.html": build_studio.build_benchmark().encode(),
        "two-days.atelier": notebook(),
        "README.txt": README.encode(),
        "LICENSE": (ROOT / "LICENSE").read_bytes(),
        "mediabunny.LICENSE": (ROOT / "gallery/vendor/mediabunny.LICENSE").read_bytes(),
    }
    files["SHA256SUMS.txt"] = "".join(
        f"{hashlib.sha256(data).hexdigest()}  {name}\n" for name, data in sorted(files.items())
    ).encode()
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        for name, data in sorted(files.items()):
            build_mcpb._write_deterministic_entry(z, name, data)
    return buf.getvalue()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=ROOT / "docs/quiet-studio/atelier-v4-demo.zip")
    parser.add_argument("--check", action="store_true", help="Compare uncompressed contents across zlib versions")
    args = parser.parse_args()
    data = package()
    if args.check:
        with zipfile.ZipFile(args.output) as actual, zipfile.ZipFile(io.BytesIO(data)) as expected:
            if actual.namelist() != expected.namelist() or any(
                actual.read(name) != expected.read(name) for name in expected.namelist()
            ):
                parser.error("Offline demo out of date. Run scripts/build_studio_demo.py")
        data = args.output.read_bytes()
    else:
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_bytes(data)
    print(f"{hashlib.sha256(data).hexdigest()}  {args.output}")


if __name__ == "__main__":
    main()
