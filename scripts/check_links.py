#!/usr/bin/env python3
"""Optional, zero-dependency link-health auditor for museum permalinks in canon.json.

Intended for scheduled CI (.github/workflows/link-health.yml) or manual audits—
never blocks offline PR validation unless --strict is explicitly passed.
"""

from __future__ import annotations

import argparse
import json
import sys
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
CANON_PATH = ROOT / "skills" / "atelier" / "references" / "canon.json"
USER_AGENT = "atelier-link-audit/0.6 (+https://github.com/bynanci/atelier)"


def check_one(item: dict[str, Any], timeout: float) -> dict[str, Any]:
    url = item["rights"]["source_url"]
    artwork_id = item["id"]

    for method in ("HEAD", "GET"):
        req = urllib.request.Request(url, method=method, headers={"User-Agent": USER_AGENT})
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                code = resp.getcode()
                return {"id": artwork_id, "url": url, "status": code, "state": "ok"}
        except urllib.error.HTTPError as exc:
            code = exc.code
            if method == "HEAD" and code in (403, 405, 429):
                continue
            if code in (403, 405, 429):
                return {"id": artwork_id, "url": url, "status": code, "state": "warn_bot_or_gate"}
            if code in (404, 410) or code >= 500:
                return {"id": artwork_id, "url": url, "status": code, "state": "broken"}
            return {"id": artwork_id, "url": url, "status": code, "state": "warn_bot_or_gate"}
        except Exception as exc:
            if method == "HEAD":
                continue
            return {"id": artwork_id, "url": url, "status": None, "state": "broken", "error": str(exc)}

    return {"id": artwork_id, "url": url, "status": None, "state": "warn_bot_or_gate"}


def main() -> int:
    parser = argparse.ArgumentParser(description="Audit museum permalinks in canon.json.")
    parser.add_argument("--timeout", type=float, default=10.0, help="Request timeout in seconds.")
    parser.add_argument("--workers", type=int, default=6, help="Concurrent HTTP workers.")
    parser.add_argument("--json", action="store_true", help="Emit JSON report.")
    parser.add_argument("--strict", action="store_true", help="Exit 1 if any permalink is broken.")
    args = parser.parse_args()

    entries = json.loads(CANON_PATH.read_text(encoding="utf-8"))
    results: list[dict[str, Any]] = []
    with ThreadPoolExecutor(max_workers=max(1, args.workers)) as pool:
        futures = [pool.submit(check_one, item, args.timeout) for item in entries]
        for fut in as_completed(futures):
            results.append(fut.result())

    results.sort(key=lambda r: r["id"])
    counts = {
        "ok": sum(1 for r in results if r["state"] == "ok"),
        "warn_bot_or_gate": sum(1 for r in results if r["state"] == "warn_bot_or_gate"),
        "broken": sum(1 for r in results if r["state"] == "broken"),
    }

    if args.json:
        print(json.dumps({"counts": counts, "results": results}, indent=2, ensure_ascii=False))
    else:
        for r in results:
            tag = {"ok": "OK", "warn_bot_or_gate": "WARN", "broken": "BROKEN"}[r["state"]]
            extra = f" ({r['error']})" if r.get("error") else ""
            print(f"[{tag:6s}] {r['status'] or 'ERR'}  {r['id']} -> {r['url']}{extra}")
        print(
            f"\nSummary: ok={counts['ok']}, warn_bot_or_gate={counts['warn_bot_or_gate']}, broken={counts['broken']}"
        )

    if args.strict and counts["broken"] > 0:
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
