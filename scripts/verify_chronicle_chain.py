#!/usr/bin/env python3
"""Verify a canonical Atelier stroke log, optionally against a trusted root or a signed replay."""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "skills/atelier/scripts"))
import chronicle as c  # noqa: E402


def self_test():
    header = dict(schema=c.SCHEMA, kind="header", width=100, height=80, track="studio",
                  edition=0, paper="#ABCDEF", surface=None, work=None)
    s = dict(kind="stroke", stage="human_marks", origin="human_marks", t_ms=0, pause_before_ms=0,
             radius_100=300, samples=[[3.25, 19, 0, 112, 3, 0]], pigment=c.pigment("#924721"))
    raw = c.serialize(header, [s, dict(s, t_ms=90, pause_before_ms=90)])
    _, _, root = c.deserialize(raw)
    # Test each record individually, and a complete rewrite with its own valid seal.
    rows = raw.splitlines(keepends=True)
    invalid = [b"".join(rows[:i] + [row.replace(b"#", b"!", 1)] + rows[i+1:]) for i, row in enumerate(rows[:-1])]
    invalid.extend([b"".join(rows[:-1]), raw.replace(b'"count":2', b'"count":9'),
                    raw.replace(b"924721", b"824721"),
                    c.serialize(header, [dict(s, pigment=c.pigment("#824721"))])])
    for data in invalid:
        try:
            c.deserialize(data, root)
        except ValueError:
            continue
        raise AssertionError("An altered log passed verification")
    print("PASS SHA-256 chain, edited records, missing seal and pinned-root rewrite controls")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("path", nargs="?", type=Path, help="Atelier JSONL file")
    parser.add_argument("--expected-root", help="64 lowercase hexadecimal characters, retained separately")
    parser.add_argument("--signed", type=Path, help="Also validate a signed replay PNG with the optional C2PA SDK")
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args()
    if args.self_test:
        if args.path or args.expected_root is not None or args.signed:
            parser.error("--self-test takes no other inputs")
        self_test()
        return 0
    if not args.path:
        parser.error("Choose a JSONL file")
    try:
        log = c.read_log(args.path, args.expected_root)
        if args.signed:
            sys.path.insert(0, str(ROOT / "optional/c2pa-provenance"))
            import sign_draft

            if args.signed.stat().st_size > 80 * 1024 * 1024:
                raise ValueError("Signed file is larger than 80 MiB")
            print(sign_draft.verify_chronicle(args.signed.read_bytes(), log))
        elif args.expected_root is None:
            print("Internal consistency only. An unsigned seal can be recomputed.")
        print(f"OK {len(log[1])} strokes, SHA-256 {log[2]}")
        return 0
    except (ValueError, OSError, ImportError) as exc:
        print(f"Verification failed: {exc}", file=sys.stderr)
    except Exception:
        print("Verification failed. Check the embedded credential and the optional SDK.", file=sys.stderr)
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
