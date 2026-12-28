#!/usr/bin/env python3
"""Sync the offline gallery canon and bilingual studio notes.

Keeps gallery/index.html 100% offline-capable (works via file:// and GitHub Pages)
from canon.json and emotions/resonances.json.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CANON_PATH = ROOT / "skills" / "atelier" / "references" / "canon.json"
OUT_PATH = ROOT / "gallery" / "canon-data.js"
NOTES_PATH = CANON_PATH.parent / "emotions" / "resonances.json"
NOTES_OUT = OUT_PATH.with_name("resonances.js")


def build_payload() -> str:
    data = json.loads(CANON_PATH.read_text(encoding="utf-8"))
    serialized = json.dumps(data, ensure_ascii=False, indent=2)
    return (
        "// Auto-generated from skills/atelier/references/canon.json via scripts/sync_gallery_data.py\n"
        "// Do not edit by hand.\n"
        f"window.ATELIER_CANON = {serialized};\n"
    )


def build_notes() -> str:
    notes = json.loads(NOTES_PATH.read_text(encoding="utf-8"))
    return (
        "// Generated from skills/atelier/references/emotions/resonances.json by scripts/sync_gallery_data.py\n"
        f"window.ATELIER_NOTES = {json.dumps(notes, ensure_ascii=False, indent=2)};\n"
    )


def main() -> int:
    parser = argparse.ArgumentParser(description="Generate or check offline gallery data.")
    parser.add_argument("--check", action="store_true", help="Exit 1 if the gallery data is stale.")
    args = parser.parse_args()
    for target, expected in ((OUT_PATH, build_payload()), (NOTES_OUT, build_notes())):
        if args.check:
            if not target.exists() or target.read_text(encoding="utf-8") != expected:
                print(f"ERROR: Stale {target}. Run python3 scripts/sync_gallery_data.py", file=sys.stderr)
                return 1
            print(f"OK: {target.relative_to(ROOT)} is in sync.")
        else:
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text(expected, encoding="utf-8")
            print(f"Wrote {target.relative_to(ROOT)}.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
