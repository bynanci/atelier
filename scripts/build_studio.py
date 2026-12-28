#!/usr/bin/env python3
"""Build the offline studio and installable skill using only the standard library."""

from __future__ import annotations

import argparse
import base64
import io
import json
import re
import zipfile
from pathlib import Path

from build_mcpb import _write_deterministic_entry

ROOT = Path(__file__).resolve().parents[1]
GALLERY = ROOT / "gallery"
SKILL = ROOT / "skills" / "atelier"


def read(name: str) -> str:
    return (GALLERY / name).read_text(encoding="utf-8")


def script(js: str) -> str:
    # Prevent data containing an HTML end tag from closing an inline script.
    return "<script>\n" + re.sub(r"</script", r"<\/script", js, flags=re.I) + "\n</script>"


def build_html() -> str:
    """Embed both pages. The collection blob only holds public, static data."""
    page = read("index.html")
    svg = base64.b64encode((GALLERY / "seal.svg").read_bytes()).decode("ascii")
    page = page.replace("./seal.svg", "data:image/svg+xml;base64," + svg)
    page = page.replace(
        '<link rel="stylesheet" href="./studio.css">', "<style>\n" + read("studio.css") + "\n</style>"
    )
    sources = re.findall(r'<script defer src="\./([\w-]+\.js)"></script>', page)
    if not sources or sources[-1] != "studio.js" or "canon-data.js" not in sources:
        raise ValueError("Expected deferred studio scripts in gallery/index.html")
    for name in sources:
        page = page.replace(f'<script defer src="./{name}"></script>', "")
    # Share one copy of canon-data.js. Serialize it into the collection only on
    # this device. No draft, hand marks, reference input or notes enter the blob.
    collection = read("collection.html")
    marker = '<script src="./canon-data.js"></script>'
    before, after = collection.split(marker)
    for name in re.findall(r'<script src="\./([\w-]+\.js)"></script>', after):
        after = after.replace(f'<script src="./{name}"></script>', script(read(name)))
    before = before.replace(
        '<link rel="stylesheet" href="./brush.css">', "<style>\n" + read("brush.css") + "\n</style>"
    )
    before = before.replace('href="./index.html" id="studio-link"', 'href="#" id="studio-link"')
    after = after.replace(
        'document.getElementById("studio-link").href = isZh ? "./index.html" : "./index.html#en";',
        'document.getElementById("studio-link").onclick = event => { event.preventDefault(); window.close(); };',
    )

    def literal(value: str) -> str:
        return json.dumps(value, ensure_ascii=False).replace("<", r"\u003c")

    static_page = (
        "window.ATELIER_COLLECTION = URL.createObjectURL(new Blob([\n"
        + literal(before + "<script>window.ATELIER_CANON=")
        + r""", JSON.stringify(window.ATELIER_CANON).replaceAll("<", "\\u003c"),"""
        + literal(";</script>" + after)
        + '\n], {type:"text/html;charset=utf-8"}));'
    )
    embedded = []
    for name in sources:
        embedded.append(script(read(name)))
        if name == "canon-data.js":
            embedded.append(script(static_page))
    page = page.replace("</body>", "\n".join(embedded) + "\n</body>")
    license_text = (ROOT / "LICENSE").read_text(encoding="utf-8").replace("--", "—")
    page = page.replace("</head>", "<!--\n" + license_text + "\n-->\n</head>", 1)
    if re.search(r'<(?:script|img|link)\b[^>]*(?:src|href)="\./', page):
        raise ValueError("Unbundled local asset in offline page")
    return page


def build_skill() -> bytes:
    files = [SKILL / "SKILL.md", *sorted((SKILL / "scripts").glob("*.py"))]
    files.extend([SKILL / "agents/openai.yaml", SKILL / "assets/seal.png", SKILL / "assets/seal-512.png"])
    files.extend(sorted(f for f in (SKILL / "references").rglob("*") if f.suffix in {".md", ".json"}))
    data = io.BytesIO()
    with zipfile.ZipFile(data, "w") as archive:
        for source in files:
            _write_deterministic_entry(
                archive, "atelier/" + source.relative_to(SKILL).as_posix(), source.read_bytes()
            )
        _write_deterministic_entry(archive, "atelier/LICENSE", (ROOT / "LICENSE").read_bytes())
    return data.getvalue()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output-dir", type=Path, default=ROOT / "dist")
    args = parser.parse_args()
    args.output_dir.mkdir(parents=True, exist_ok=True)
    for name, data in (("atelier.html", build_html().encode("utf-8")), ("atelier-skill.zip", build_skill())):
        path = args.output_dir / name
        path.write_bytes(data)
        print(f"{path} ({len(data):,} bytes)")


if __name__ == "__main__":
    main()
