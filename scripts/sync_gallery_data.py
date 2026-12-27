#!/usr/bin/env python3
"""Sync gallery/canon-data.js from skills/atelier/references/canon.json.

Keeps gallery/index.html 100% offline-capable (works via file:// and GitHub Pages)
with a single source of truth in canon.json.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CANON_PATH = ROOT / "skills" / "atelier" / "references" / "canon.json"
OUT_PATH = ROOT / "gallery" / "canon-data.js"


def build_payload() -> str:
    data = json.loads(CANON_PATH.read_text(encoding="utf-8"))
    serialized = json.dumps(data, ensure_ascii=False, indent=2)
    return (
        "// Auto-generated from skills/atelier/references/canon.json via scripts/sync_gallery_data.py\n"
        "// Do not edit by hand.\n"
        f"window.ATELIER_CANON = {serialized};\n"
    )


def main() -> int:
    parser = argparse.ArgumentParser(description="Generate or check gallery/canon-data.js.")
    parser.add_argument("--check", action="store_true", help="Exit 1 if gallery/canon-data.js is out of sync.")
    args = parser.parse_args()

    expected = build_payload()
    if args.check:
        if not OUT_PATH.exists():
            print(f"ERROR: Missing {OUT_PATH}. Run: python3 scripts/sync_gallery_data.py", file=sys.stderr)
            return 1
        actual = OUT_PATH.read_text(encoding="utf-8")
        if actual != expected:
            print(
                f"ERROR: {OUT_PATH} is out of sync with {CANON_PATH}. "
                "Run: python3 scripts/sync_gallery_data.py",
                file=sys.stderr,
            )
            return 1
        print(f"OK: {OUT_PATH.relative_to(ROOT)} is in sync with canon.json.")
        return 0

    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUT_PATH.write_text(expected, encoding="utf-8")
    print(f"Wrote {OUT_PATH.relative_to(ROOT)}.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
