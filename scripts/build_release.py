#!/usr/bin/env python3
"""Package verified studio exports, Skill and MCPB as a single GitHub release.

Generate fresh public examples with tests/browser_benchmark.py --examples first.
Only explicitly named inputs enter the archive. Do not sweep the user's dist/.
"""

from __future__ import annotations

import argparse
import hashlib
import io
import posixpath
import re
import struct
import zipfile
import zlib
from pathlib import Path
from urllib.parse import unquote, urlsplit

import build_mcpb
import build_studio
import build_studio_demo
import eval_brush_review

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / "dist"
EXAMPLES = ("whale", "wednesday", "shoes")


def check_guide_links(files: dict[str, bytes]) -> None:
    """Check local inline Markdown targets inside the package, without network access."""
    for name, data in files.items():
        if not name.endswith(".md"):
            continue
        for link in re.findall(r"\]\(([^)\s]+)\)", data.decode("utf-8")):
            target = urlsplit(link)
            if target.scheme or target.netloc or not target.path:
                continue
            relative = posixpath.join(posixpath.dirname(name), unquote(target.path))
            if posixpath.normpath(relative) not in files:
                raise ValueError(f"Missing toolkit link in {name} to {link}")


def verify_png(data: bytes) -> None:
    if not data.startswith(b"\x89PNG\r\n\x1a\n") or data[12:16] != b"IHDR":
        raise ValueError("Expected a PNG with an IHDR header")
    if data[16:24] != struct.pack(">II", 1500, 1620):
        raise ValueError("Expected a 1500 × 1620 studio export")
    offset, image = 8, False
    while offset + 12 <= len(data):
        size = int.from_bytes(data[offset : offset + 4], "big")
        kind = data[offset + 4 : offset + 8]
        end = offset + 8 + size
        if end + 4 > len(data) or zlib.crc32(data[offset + 4 : end]) != int.from_bytes(
            data[end : end + 4], "big"
        ):
            raise ValueError("Damaged PNG chunk")
        if kind in (b"iTXt", b"tEXt", b"zTXt", b"eXIf"):
            raise ValueError("Unexpected text or metadata in example")
        if kind == b"IDAT" and size:
            image = True
        offset = end + 4
        if kind == b"IEND":
            if image and offset == len(data) and size == 0:
                return
            break
    raise ValueError("Truncated or invalid PNG")


def collect(version: str) -> dict[str, bytes]:
    mcpb, digest, _ = build_mcpb.build_mcpb_bytes(ROOT, version)
    errors = build_mcpb.check_server_json(ROOT, version, digest)
    if errors:
        raise ValueError("\n".join(errors))
    files = {
        "atelier.mcpb": mcpb,
        "atelier.mcpb.sha256": f"{digest}  atelier.mcpb\n".encode(),
        "atelier.html": build_studio.build_html().encode(),
        "atelier-skill.zip": build_studio.build_skill(),
    }
    for name, expected in files.items():
        if (DIST / name).read_bytes() != expected:
            raise ValueError(f"Regenerate stale dist/{name} before packaging")
    # CLI and optional routing tests use the complete, identical skill. Read
    # the explicit build_skill() selection, never a second directory walk.
    with zipfile.ZipFile(io.BytesIO(files["atelier-skill.zip"])) as skill:
        for member in skill.namelist():
            files[f"skills/{member}"] = skill.read(member)
    # Bundle only code and guides. No virtual environments, audio, transcripts,
    # downloaded models, credentials or personal drafts, even if stored nearby.
    for name in (
        "optional/voice-companion/voice.py",
        "optional/voice-companion/README.md",
        "optional/voice-companion/requirements.txt",
        "optional/c2pa-provenance/sign_draft.py",
        "optional/c2pa-provenance/README.md",
        "optional/c2pa-provenance/requirements.txt",
        "evals/requirements-eval.txt",
        "evals/package.json",
        "evals/promptfoo.yaml",
        "evals/stage-routing.mjs",
        "evals/visual/README.md",
        "evals/visual/cases.jsonl",
        "evals/visual/prompts.sha256",
        "evals/visual/history.json",
        "evals/visual/labels.html.in",
        "evals/visual/report.html.in",
        "evals/visual/REPORT.md",
        "evals/visual/results.json",
        "evals/benchmarks/review.html.in",
        "scripts/eval_visual.py",
        "scripts/visual_metrics.py",
        "scripts/visual_report.py",
        "scripts/audit_no_beautification.py",
        "scripts/eval_2afc.py",
        "scripts/benchmark_evals.py",
        "scripts/run_evals.py",
        "scripts/eval_gestures.py",
        "evals/gestures/README.md",
        "evals/gestures/prompts.jsonl",
        "evals/gestures/crooked-note.svg",
        "evals/gestures/unfinished-sketch.svg",
        "evals/gestures/judge-rubrics.jsonl",
        "evals/gestures/sample-responses.jsonl",
        "scripts/sync_evals_json.py",
        "evals/spoken-prompts.jsonl",
        "evals/evals.json",
        "evals/fixtures/sample-responses.jsonl",
        "evals/benchmarks/README.md",
        "evals/benchmarks/BENCHMARK_REPORT.md",
        "evals/benchmarks/BENCHMARK_REPORT-v1.4.md",
        "evals/benchmarks/scorecard-v1.4.json",
        "evals/benchmarks/studio-v1.5.0.jsonl",
        "evals/benchmarks/scorecard.json",
        "evals/benchmarks/spoken-prompts-v1.4.jsonl",
        "evals/benchmarks/judge-rubrics.jsonl",
        "evals/benchmarks/reference-v1.5.jsonl",
        "evals/benchmarks/studio-v1.5.jsonl",
        "evals/benchmarks/live-gemini-run.jsonl",
        "evals/benchmarks/reference-baseline.jsonl",
        "evals/benchmarks/adversarial-slop-baseline.jsonl",
        "scripts/verify_chronicle_chain.py",
        "scripts/pack_atelier_archive.py",
        "scripts/export_iiif.py",
        "scripts/check_lessons.py",
        "scripts/eval_brush_review.py",
        "evals/brush-trial/README.md",
        "evals/meaning/README.md",
        "evals/meaning/pairs.json",
        "evals/meaning/baseline.json",
        "evals/meaning/current.json",
        "evals/meaning/measure.cjs",
        "evals/meaning/report.cjs",
        "evals/meaning/compare.py",
        "evals/meaning/trial.js",
        "tests/meaning_trial.test.cjs",
        "tests/browser_meaning_trial.py",
        "docs/quiet-studio/leave-the-paper.md",
        "docs/quiet-studio/three-choices.png",
        "docs/quiet-studio/meaning.png",
        "evals/brush-trial/design.json",
        "evals/brush-trial/review.html.in",
        *(f"gallery/{name}.js" for name in eval_brush_review.SCRIPTS),
        "gallery/lesson-data.js",
        "gallery/wetfield.js",
        "gallery/wet-gpu.js",
        "gallery/foley.js",
        "lessons/README.md",
        "lessons/works.json",
        "lessons/pairs/light.json",
        "lessons/pairs/weight.json",
        "tests/requirements-browser.txt",
        "tests/browser_benchmark.py",
        "docs/guide.zh-Hant.md",
        "docs/archives.md",
        "docs/scale.md",
        "docs/quiet-studio/README.md",
        "docs/quiet-studio/video-v3.1.csv",
        "docs/quiet-studio/video_probe.py",
        "docs/quiet-studio/lens.html",
        "docs/quiet-studio/lens.py",
        "docs/quiet-studio/film.py",
        "docs/quiet-studio/film.js",
        "docs/quiet-studio/paper-2.png",
        "docs/quiet-studio/paper.mp4",
        "docs/brush-audit/atelier-brush-demo-v3.0.0.zip",
        "gallery/vendor/mediabunny.LICENSE",
        "gallery/vendor/README.md",
        "schemas/chronicle.schema.json",
        "docs/chronicle.md",
    ):
        files[name] = (ROOT / name).read_bytes()
    files["evals/meaning/trial.html"] = build_studio_demo.meaning_trial()
    files["docs/quiet-studio/pressure.html"] = build_studio_demo.pressure()
    files["spacetime-check.html"] = build_studio.build_benchmark().encode()
    files["examples/two-days.atelier"] = build_studio_demo.notebook()
    # The Chinese quick start lives at the root as well as inside docs/.
    guide = files["docs/guide.zh-Hant.md"].decode()
    for relative in ("archives.md", "scale.md", "quiet-studio/README.md"):
        guide = guide.replace(f"]({relative})", f"](docs/{relative})")
    files["使用說明.md"] = guide.replace("](../lessons/", "](lessons/").encode()
    study = "docs/quiet-studio/README.md"
    files[study] = files[study].decode().replace(
        "](../brush-audit/README.md)",
        "](https://github.com/bynanci/atelier/tree/6964b18fe8ce4eef6941cbe9fdd7e0baf14cc3b7cdc4e25c96eee7bbd3bcb03b/docs/brush-audit)",
    ).replace("](atelier-v4-demo.zip?raw=1)", "](../../atelier.html)").replace("paper.mp4?raw=1", "paper.mp4").encode()
    files["LICENSE"] = (ROOT / "LICENSE").read_bytes()
    files["examples/wednesday-steps.webp"] = (ROOT / "docs/wednesday.webp").read_bytes()
    for name in EXAMPLES:
        png = f"examples/{name}.png"
        note = f"examples/{name}.txt"
        files[png] = (DIST / png).read_bytes()
        verify_png(files[png])
        files[note] = (DIST / note).read_bytes()
        text = files[note].decode("utf-8")
        if any(word not in text for word in ("創作手記", "你的原話", "落在紙上", "逐句看畫")):
            raise ValueError(f"Missing studio content in {note}")
    check_guide_links(files)
    return files


def package(version: str, files: dict[str, bytes]) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as archive:
        for name, data in sorted(files.items()):
            build_mcpb._write_deterministic_entry(archive, f"Atelier-{version}/{name}", data)
    with zipfile.ZipFile(buf) as archive:
        if archive.testzip() is not None:
            raise ValueError("Damaged toolkit archive")
    return buf.getvalue()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--version", default=build_mcpb._default_version(ROOT))
    args = parser.parse_args()
    version = args.version
    build_mcpb._validate_semver(version)
    if version != build_mcpb._default_version(ROOT):
        parser.error("The release version must match the checkout.")
    files = collect(version)
    toolkit = f"atelier-{version}.zip"
    tag = f"v{version}"
    assets = {
        toolkit: package(version, files),
        "atelier-skill.zip": files["atelier-skill.zip"],
        "atelier.mcpb": files["atelier.mcpb"],
    }
    checksums = "".join(f"{hashlib.sha256(data).hexdigest()}  {name}\n" for name, data in assets.items())
    base = f"https://github.com/bynanci/atelier/releases/download/{tag}"
    notes = (ROOT / f"docs/releases/{tag}.md").read_text(encoding="utf-8")
    # GitHub release bodies have no docs/releases/ directory for relative links.
    repo = f"https://github.com/bynanci/atelier/blob/{tag}"
    notes = notes.replace("](../../", f"]({repo}/").replace("](../", f"]({repo}/docs/")
    notes += (
        f"\n[完整工具包]({base}/{toolkit}) · [Agent Skill]({base}/atelier-skill.zip) · "
        f"[MCP 安裝包]({base}/atelier.mcpb) · [SHA-256]({base}/SHA256SUMS.txt)\n"
    )
    out = DIST / "releases" / tag
    out.mkdir(parents=True, exist_ok=True)
    for name, data in assets.items():
        (out / name).write_bytes(data)
    (out / "SHA256SUMS.txt").write_bytes(checksums.encode())
    (out / "release.md").write_bytes(notes.encode())
    print(f"Verified {len(files)} toolkit files for {tag} in {out}")
    print(checksums, end="")


if __name__ == "__main__":
    main()
