"""Bundle the checked-out demo with its referenced local gallery scripts, without a server."""

import argparse
import base64
import hashlib
import html
import re
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]


def build():
    parts = {"script": [], "style": []}

    def inline(tag, text):
        text = re.sub(r"</" + tag, r"<\\/" + tag, text, flags=re.I)
        text = "\n" + text.replace("\r\n", "\n") + "\n"
        value = base64.b64encode(hashlib.sha256(text.encode()).digest()).decode("ascii")
        parts[tag].append(f"'sha256-{value}'")
        return f"<{tag}>{text}</{tag}>"

    def read(match):
        path = (HERE / match[1]).resolve()
        if path.parent not in (HERE, ROOT / "gallery"):
            raise ValueError("Expected a local gallery or demo script")
        return inline("script", path.read_text(encoding="utf-8"))

    page = (HERE / "demo.html").read_text(encoding="utf-8")
    page = re.sub(r'<script src="([./a-z-]+\.js)"></script>', read, page)
    page = page.replace('<link rel="stylesheet" href="demo.css">',
                        inline("style", (HERE / "demo.css").read_text(encoding="utf-8")))
    page = page.replace('href="README.md" id="reading">閱讀審計 ↗', 'href="#guide" id="reading">讀圖說明 ↓')
    page = page.replace("<details>", '<details id="guide">', 1)
    page = page.replace("請保留完整儲存庫目錄，從 docs/brush-audit 開啟 demo.html。", "請在瀏覽器中開啟此檔案。")
    credit = html.escape((ROOT / "LICENSE").read_text(encoding="utf-8"))
    page = page.replace("</main>", "<details><summary>授權 · License</summary>" +
                        "<p>" + credit.replace("\n", "<br>") + "</p></details></main>")
    for tag, hashes in parts.items():
        page = page.replace(f"{tag}-src 'self'", f"{tag}-src " + " ".join(hashes))
    if "<script src=" in page or "<link rel=" in page or not parts["script"]:
        raise ValueError("Unpacked asset in demo")
    return page


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path, help="a new .html or .zip")
    destination = parser.parse_args().output
    if destination.suffix not in {".html", ".zip"}:
        parser.error("Choose an .html or .zip destination")
    destination.parent.mkdir(parents=True, exist_ok=True)
    document = build()
    if destination.suffix == ".zip":
        with zipfile.ZipFile(destination, "x") as archive:
            entry = zipfile.ZipInfo("demo.html", (2026, 12, 29, 0, 0, 0))
            entry.create_system = 3
            entry.external_attr = 0o100644 << 16
            archive.writestr(entry, document.encode("utf-8"), zipfile.ZIP_DEFLATED, compresslevel=9)
    else:
        with destination.open("x", encoding="utf-8", newline="\n") as fp:
            fp.write(document)
    print(destination)
