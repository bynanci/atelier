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


# Compact only these generated JSON literals, leaving source and JS intact.
PUBLIC_DATA = {
    "canon-data.js": "window.ATELIER_CANON = ",
    "resonances.js": "window.ATELIER_NOTES = ",
    "material-data.js": "const AtelierMaterialData = ",
}


def read(name: str) -> str:
    source = (GALLERY / name).read_text(encoding="utf-8")
    if name not in PUBLIC_DATA:
        return source
    prefix, assignment, tail = source.partition(PUBLIC_DATA[name])
    data, end = json.JSONDecoder().raw_decode(tail)
    if not assignment or tail[end:end+1] != ";":
        raise ValueError(f"Expected a generated JSON assignment in {name}")
    return prefix + assignment + json.dumps(data, ensure_ascii=False, separators=(",", ":")) + tail[end:]


def script(js: str) -> str:
    # Prevent data containing an HTML end tag from closing an inline script.
    return "<script>\n" + re.sub(r"</script", r"<\/script", js, flags=re.I) + "\n</script>"


def inline_styles(page: str) -> str:
    return re.sub(
        r'<link rel="stylesheet" href="\./([\w-]+\.css)">',
        lambda m: "<style>\n" + read(m[1]) + "\n</style>",
        page,
    )


def build_html() -> str:
    """Embed both pages. The collection blob only holds public, static data."""
    page = read("index.html")
    svg = base64.b64encode((GALLERY / "seal.svg").read_bytes()).decode("ascii")
    page = page.replace("./seal.svg", "data:image/svg+xml;base64," + svg)
    page = inline_styles(page)
    sources = re.findall(r'<script defer src="\./([\w-]+\.js)"></script>', page)
    if not sources or sources[-1] != "studio.js" or "canon-data.js" not in sources:
        raise ValueError("Expected deferred studio scripts in gallery/index.html")
    for name in sources:
        page = page.replace(f'<script defer src="./{name}"></script>', "")
    # Share one copy of canon-data.js. Serialize it into the collection only on
    # this device. No draft, hand marks, reference input or notes enter the blob.
    collection = inline_styles(read("collection.html"))
    marker = '<script src="./canon-data.js"></script>'
    before, after = collection.split(marker)
    dependencies = re.findall(r'<script src="\./([\w-]+\.js)"></script>', after)
    shared = {name: f"shared-{i}" for i, name in enumerate(dependencies) if name in sources}
    before = before.replace('href="./index.html" id="studio-link"', 'href="#" id="studio-link"')
    after = after.replace(
        'document.getElementById("studio-link").href = isZh ? "./index.html" : "./index.html#en";',
        'document.getElementById("studio-link").onclick = event => { event.preventDefault(); window.close(); };',
    )

    def literal(value: str) -> str:
        return json.dumps(value, ensure_ascii=False).replace("<", r"\u003c")

    # Reuse the actual public inline scripts. Never serialize live canvases,
    # private variables or user-supplied markup into the collection document.
    pieces = [literal(before), 'local ? "" : document.getElementById("shared-canon").outerHTML']
    shared["canon-data.js"] = "shared-canon"
    for name in dependencies:
        chunk, after = after.split(f'<script src="./{name}"></script>', 1)
        pieces.append(literal(chunk))
        if name in shared:
            pieces.append(f'local ? "" : document.getElementById("{shared[name]}").outerHTML')
        else:
            pieces.append(literal(script(read(name))))
    pieces.append(literal(after))
    # A local file opened as blob:null loses Web Crypto and WebCodecs.
    # Keep it on the same file with a fixed route. The Blob fallback serves
    # embedded studios whose document URL may not point to a local file.
    static_page = """
const local = location.protocol === "file:";
const collectionPage = local && location.search === "?collection";
function publicCollection() {
  return [
""" + ",\n".join(pieces) + """
  ];
}
if (collectionPage) {
  const doc = new DOMParser().parseFromString(publicCollection().join(""), "text/html");
  document.documentElement.replaceWith(document.adoptNode(doc.documentElement));
  // DOMParser creates inert scripts. Run only the static collection bootstrap.
  for (const inert of document.querySelectorAll("script")) {
    const script = document.createElement("script");
    script.textContent = inert.textContent;
    inert.replaceWith(script);
  }
} else {
  window.ATELIER_COLLECTION = local ? new URL("?collection",location.href).href
    : URL.createObjectURL(new Blob(publicCollection(), {type:"text/html;charset=utf-8"}));
}
"""
    embedded = []
    for name in sources:
        if name == "studio.js":
            embedded.append(script(static_page))
            embedded.append(script('"use strict";\nif (!collectionPage) {\n' + read(name) + "\n}"))
            continue
        js = read(name)
        if name == "recorder.js":
            # Inert until the export action. A missing optional local muxer
            # leaves the portable PNG sequence path available.
            vendor = GALLERY / "vendor/mediabunny.min.js"
            if vendor.is_file():
                marker = "const bundledMux = null;"
                if js.count(marker) != 1:
                    raise ValueError("Missing offline muxer slot")
                js = js.replace(marker, "const bundledMux = () => {\n" + read("vendor/mediabunny.min.js")
                                + "\nreturn AtelierMux;\n};")
        tag = script(js)
        if name in shared:
            tag = tag.replace("<script>", f'<script id="{shared[name]}">', 1)
        embedded.append(tag)
    page = page.replace("</body>", "\n".join(embedded) + "\n</body>")
    license_text = (ROOT / "LICENSE").read_text(encoding="utf-8").replace("--", "—")
    page = page.replace("</head>", "<!--\n" + license_text + "\n-->\n</head>", 1)
    if re.search(r'<(?:script|img|link)\b[^>]*(?:src|href)="\./', page):
        raise ValueError("Unbundled local asset in offline page")
    return page


def build_benchmark() -> str:
    """Package only the synthetic performance fixture for offline device checks."""
    tests = ROOT / "tests"
    page = (tests / "benchmark_spacetime.html").read_text(encoding="utf-8")
    for path in ("../gallery/chronicle.js", "../gallery/spacetime.js", "benchmark_spacetime.js"):
        marker = f'<script src="{path}"></script>'
        if page.count(marker) != 1:
            raise ValueError(f"Missing benchmark dependency {path}")
        page = page.replace(marker, script((tests / path).read_text(encoding="utf-8")))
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
    parser.add_argument("--include-benchmark", action="store_true",
                        help="Also build spacetime-check.html for offline device testing")
    args = parser.parse_args()
    args.output_dir.mkdir(parents=True, exist_ok=True)
    outputs = {"atelier.html": build_html().encode("utf-8"), "atelier-skill.zip": build_skill()}
    if args.include_benchmark:
        outputs["spacetime-check.html"] = build_benchmark().encode("utf-8")
    for name, data in outputs.items():
        path = args.output_dir / name
        path.write_bytes(data)
        print(f"{path} ({len(data):,} bytes)")


if __name__ == "__main__":
    main()
