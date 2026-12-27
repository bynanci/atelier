#!/usr/bin/env python3
"""Optional, zero-dependency link-health & IIIF CORS auditor for canon.json.

Intended for scheduled CI (.github/workflows/link-health.yml) or manual audits—
never blocks offline PR validation unless --strict is explicitly passed.

Features (v1.3):
- Wikimedia 2026 compliant User-Agent + AIC-User-Agent header on *.artic.edu.
- Per-host rate-limit pacing (1.0s Wikimedia/AIC, 0.5s other museum hosts).
- Met Collection API verification via /public/collection/v1/objects/{id} and
  /public/collection/v1.1/search (never retired /v1/search).
- Optional --check-iiif-cors pre-flight probe inspecting Status, Content-Type,
  Access-Control-Allow-Origin (ACAO), and Cross-Origin-Resource-Policy (CORP).
"""

from __future__ import annotations

import argparse
import json
import re
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
CANON_PATH = ROOT / "skills" / "atelier" / "references" / "canon.json"
USER_AGENT = "atelier-link-audit/1.3 (https://github.com/bynanci/atelier; contact via GitHub Issues)"
DEFAULT_ORIGIN = "https://bynanci.github.io"

MET_OBJECT_URL_RE = re.compile(r"https?://www\.metmuseum\.org/art/collection/search/(\d+)")
MET_API_OBJECT_TEMPLATE = "https://collectionapi.metmuseum.org/public/collection/v1/objects/{obj_id}"
MET_API_SEARCH_V11_TEMPLATE = "https://collectionapi.metmuseum.org/public/collection/v1.1/search?q={query}&limit=10"

_HOST_LOCKS_GUARD = threading.Lock()
_HOST_STATE: dict[str, tuple[threading.Lock, float]] = {}


def _min_gap_for_host(host: str) -> float:
    h = host.lower()
    if h.endswith("wikimedia.org") or h.endswith("artic.edu"):
        return 1.0
    return 0.5


def _pace_host(url: str) -> None:
    host = (urllib.parse.urlparse(url).hostname or "").lower()
    if not host:
        return
    with _HOST_LOCKS_GUARD:
        entry = _HOST_STATE.get(host)
        if entry is None:
            lock = threading.Lock()
            _HOST_STATE[host] = (lock, 0.0)
        else:
            lock, _ = entry

    gap = _min_gap_for_host(host)
    with lock:
        with _HOST_LOCKS_GUARD:
            _, last_ts = _HOST_STATE[host]
        now = time.monotonic()
        wait = (last_ts + gap) - now
        if wait > 0:
            time.sleep(wait)
        with _HOST_LOCKS_GUARD:
            _HOST_STATE[host] = (lock, time.monotonic())


def _build_headers(url: str, origin: str | None = None) -> dict[str, str]:
    headers = {"User-Agent": USER_AGENT}
    host = (urllib.parse.urlparse(url).hostname or "").lower()
    if host.endswith("artic.edu"):
        headers["AIC-User-Agent"] = USER_AGENT
    if origin:
        headers["Origin"] = origin
    return headers


def _verify_met_api(item: dict[str, Any], timeout: float) -> dict[str, Any] | None:
    url = item["rights"]["source_url"]
    m = MET_OBJECT_URL_RE.match(url)
    if not m:
        return None
    obj_id = m.group(1)
    api_url = MET_API_OBJECT_TEMPLATE.format(obj_id=obj_id)
    _pace_host(api_url)
    req = urllib.request.Request(api_url, method="GET", headers=_build_headers(api_url))
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
            if payload.get("objectID") == int(obj_id):
                return {
                    "met_api_status": resp.getcode(),
                    "met_api_public_domain": bool(payload.get("isPublicDomain")),
                    "met_api_url": api_url,
                }
    except Exception:
        accession = item["rights"].get("object_id")
        if accession:
            search_url = MET_API_SEARCH_V11_TEMPLATE.format(query=urllib.parse.quote(accession))
            _pace_host(search_url)
            sreq = urllib.request.Request(search_url, method="GET", headers=_build_headers(search_url))
            try:
                with urllib.request.urlopen(sreq, timeout=timeout) as sresp:
                    spayload = json.loads(sresp.read().decode("utf-8"))
                    if spayload.get("total", 0) > 0:
                        return {
                            "met_api_status": sresp.getcode(),
                            "met_api_v11_search_hits": spayload.get("total", 0),
                            "met_api_url": search_url,
                        }
            except Exception:
                return None
    return None


AIC_OBJECT_URL_RE = re.compile(r"https?://www\.artic\.edu/artworks/(\d+)")
AIC_API_OBJECT_TEMPLATE = "https://api.artic.edu/api/v1/artworks/{obj_id}?fields=id,is_public_domain"


def _verify_aic_api(item: dict[str, Any], timeout: float) -> dict[str, Any] | None:
    url = item["rights"]["source_url"]
    m = AIC_OBJECT_URL_RE.match(url)
    if not m:
        return None
    obj_id = m.group(1)
    api_url = AIC_API_OBJECT_TEMPLATE.format(obj_id=obj_id)
    _pace_host(api_url)
    req = urllib.request.Request(api_url, method="GET", headers=_build_headers(api_url))
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
            data = payload.get("data", {})
            if data.get("id") == int(obj_id):
                return {
                    "aic_api_status": resp.getcode(),
                    "aic_api_public_domain": bool(data.get("is_public_domain")),
                    "aic_api_url": api_url,
                }
    except Exception:
        return None
    return None


def check_one(item: dict[str, Any], timeout: float, verify_met_api: bool = False) -> dict[str, Any]:
    url = item["rights"]["source_url"]
    artwork_id = item["id"]
    host = (urllib.parse.urlparse(url).hostname or "").lower()
    # api.artic.edu returns 405 on HEAD; museum HTML pages generally allow HEAD or GET fallback
    methods = ("GET",) if host == "api.artic.edu" else ("HEAD", "GET")

    for method in methods:
        _pace_host(url)
        req = urllib.request.Request(url, method=method, headers=_build_headers(url))
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                code = resp.getcode()
                out: dict[str, Any] = {"id": artwork_id, "url": url, "status": code, "state": "ok"}
                if verify_met_api and host == "www.metmuseum.org":
                    met_info = _verify_met_api(item, timeout)
                    if met_info:
                        out.update(met_info)
                return out
        except urllib.error.HTTPError as exc:
            code = exc.code
            if method == "HEAD" and code in (302, 403, 405, 429):
                continue
            if code in (302, 403, 405, 429):
                out = {"id": artwork_id, "url": url, "status": code, "state": "warn_bot_or_gate"}
                if host == "www.metmuseum.org":
                    met_info = _verify_met_api(item, timeout)
                    if met_info:
                        out.update(met_info)
                        out["state"] = "ok"
                        out["note"] = "HTML bot-gated; verified via Met Collection API"
                elif host == "www.artic.edu":
                    aic_info = _verify_aic_api(item, timeout)
                    if aic_info:
                        out.update(aic_info)
                        out["state"] = "ok"
                        out["note"] = "HTML bot-gated; verified via AIC Public API"
                return out
            if code in (404, 410) or code >= 500:
                return {"id": artwork_id, "url": url, "status": code, "state": "broken"}
            return {"id": artwork_id, "url": url, "status": code, "state": "warn_bot_or_gate"}
        except Exception as exc:
            if method == "HEAD":
                continue
            return {"id": artwork_id, "url": url, "status": None, "state": "broken", "error": str(exc)}

    return {"id": artwork_id, "url": url, "status": None, "state": "warn_bot_or_gate"}


def probe_iiif_endpoint(
    artwork_id: str,
    kind: str,
    url: str,
    timeout: float,
    origin: str = DEFAULT_ORIGIN,
) -> dict[str, Any]:
    host = (urllib.parse.urlparse(url).hostname or "").lower()
    _pace_host(url)
    req = urllib.request.Request(url, method="GET", headers=_build_headers(url, origin=origin))
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            resp.read(64)
            code = resp.getcode()
            ct = resp.headers.get("Content-Type", "")
            acao = resp.headers.get("Access-Control-Allow-Origin")
            corp = resp.headers.get("Cross-Origin-Resource-Policy")
            corp_blocked = bool(corp and corp.strip().lower() == "same-origin")
            fetch_safe = bool(acao and (acao.strip() == "*" or acao.strip() == origin))
            img_safe = (code == 200) and (not corp_blocked)
            return {
                "id": artwork_id,
                "kind": kind,
                "url": url,
                "status": code,
                "content_type": ct,
                "acao": acao,
                "corp": corp,
                "img_embed_safe": img_safe,
                "fetch_cors_safe": fetch_safe,
                "state": "ok" if img_safe else "warn_corp_blocked",
            }
    except urllib.error.HTTPError as exc:
        code = exc.code
        ct = exc.headers.get("Content-Type", "")
        corp = exc.headers.get("Cross-Origin-Resource-Policy")
        if code == 403 and host in ("www.artic.edu", "api.artic.edu"):
            state = "warn_cloudflare_bot_gate"
        elif code in (403, 405, 429):
            state = "warn_bot_or_gate"
        elif code in (404, 410) or code >= 500:
            state = "broken"
        else:
            state = "warn_bot_or_gate"
        return {
            "id": artwork_id,
            "kind": kind,
            "url": url,
            "status": code,
            "content_type": ct,
            "acao": exc.headers.get("Access-Control-Allow-Origin"),
            "corp": corp,
            "img_embed_safe": False,
            "fetch_cors_safe": False,
            "state": state,
        }
    except Exception as exc:
        return {
            "id": artwork_id,
            "kind": kind,
            "url": url,
            "status": None,
            "content_type": "",
            "acao": None,
            "corp": None,
            "img_embed_safe": False,
            "fetch_cors_safe": False,
            "state": "broken",
            "error": str(exc),
        }


def run_iiif_cors_audit(entries: list[dict[str, Any]], timeout: float, workers: int) -> list[dict[str, Any]]:
    tasks: list[tuple[str, str, str]] = []
    for item in entries:
        rights = item.get("rights", {})
        if rights.get("detail_crop_url"):
            tasks.append((item["id"], "detail_crop_url", rights["detail_crop_url"]))
        if rights.get("iiif_manifest"):
            tasks.append((item["id"], "iiif_manifest", rights["iiif_manifest"]))

    results: list[dict[str, Any]] = []
    with ThreadPoolExecutor(max_workers=max(1, workers)) as pool:
        futures = [pool.submit(probe_iiif_endpoint, aid, kind, url, timeout) for aid, kind, url in tasks]
        for fut in as_completed(futures):
            results.append(fut.result())
    results.sort(key=lambda r: (r["id"], r["kind"]))
    return results


def main() -> int:
    parser = argparse.ArgumentParser(description="Audit museum permalinks and optional IIIF CORS headers in canon.json.")
    parser.add_argument("--timeout", type=float, default=12.0, help="Request timeout in seconds.")
    parser.add_argument("--workers", type=int, default=4, help="Concurrent HTTP workers (default: 4, per-host paced).")
    parser.add_argument("--verify-met-api", action="store_true", help="Also verify Met works via Met Collection API.")
    parser.add_argument("--check-iiif-cors", action="store_true", help="Probe optional IIIF manifests & detail crops for CORS/CORP.")
    parser.add_argument("--json", action="store_true", help="Emit JSON report.")
    parser.add_argument("--strict", action="store_true", help="Exit 1 if any permalink or IIIF probe is broken.")
    args = parser.parse_args()

    entries = json.loads(CANON_PATH.read_text(encoding="utf-8"))

    if args.check_iiif_cors:
        iiif_results = run_iiif_cors_audit(entries, args.timeout, args.workers)
        counts = {
            "ok": sum(1 for r in iiif_results if r["state"] == "ok"),
            "warn": sum(1 for r in iiif_results if r["state"].startswith("warn")),
            "broken": sum(1 for r in iiif_results if r["state"] == "broken"),
        }
        if args.json:
            print(json.dumps({"mode": "iiif_cors", "counts": counts, "results": iiif_results}, indent=2, ensure_ascii=False))
        else:
            for r in iiif_results:
                tag = "OK" if r["state"] == "ok" else ("BROKEN" if r["state"] == "broken" else "WARN")
                print(
                    f"[{tag:6s}] {r['status'] or 'ERR'}  {r['id']} ({r['kind']}) "
                    f"acao={r['acao'] or '-'} corp={r['corp'] or '-'} img_safe={r['img_embed_safe']} "
                    f"state={r['state']} -> {r['url']}"
                )
            print(f"\nIIIF Summary: ok={counts['ok']}, warn={counts['warn']}, broken={counts['broken']}")
        if args.strict and counts["broken"] > 0:
            return 1
        return 0

    results: list[dict[str, Any]] = []
    with ThreadPoolExecutor(max_workers=max(1, args.workers)) as pool:
        futures = [pool.submit(check_one, item, args.timeout, args.verify_met_api) for item in entries]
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
            extra = f" ({r['error']})" if r.get("error") else (f" ({r['note']})" if r.get("note") else "")
            print(f"[{tag:6s}] {r['status'] or 'ERR'}  {r['id']} -> {r['url']}{extra}")
        print(
            f"\nSummary: ok={counts['ok']}, warn_bot_or_gate={counts['warn_bot_or_gate']}, broken={counts['broken']}"
        )

    if args.strict and counts["broken"] > 0:
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
