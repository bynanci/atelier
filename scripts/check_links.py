#!/usr/bin/env python3
"""Optional, zero-dependency link-health & IIIF CORS auditor for canon.json.

Intended for scheduled CI (.github/workflows/link-health.yml) or manual audits—
never blocks offline PR validation unless --strict is explicitly passed.

Features:
- Wikimedia 2026 compliant User-Agent + AIC-User-Agent header on *.artic.edu.
- Per-host rate-limit pacing (1.0s Wikimedia/AIC, 0.5s other museum hosts).
- Met Collection API verification via /public/collection/v1/objects/{id} and
  /public/collection/v1.1/search (never retired /v1/search).
- Optional --check-iiif-cors probe inspecting IIIF content, Content-Type,
  Access-Control-Allow-Origin (ACAO), and Cross-Origin-Resource-Policy (CORP).
"""

from __future__ import annotations

import argparse
import http.client
import json
import re
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from typing import Any, Callable

ROOT = Path(__file__).resolve().parent.parent
CANON_PATH = ROOT / "skills" / "atelier" / "references" / "canon.json"
USER_AGENT = "atelier-link-audit/1.5 (https://github.com/bynanci/atelier; contact via GitHub Issues)"
DEFAULT_ORIGIN = "https://bynanci.github.io"

MET_OBJECT_URL_RE = re.compile(r"https?://www\.metmuseum\.org/art/collection/search/(\d+)")
MET_API_OBJECT_TEMPLATE = "https://collectionapi.metmuseum.org/public/collection/v1/objects/{obj_id}"
MET_API_SEARCH_V11_TEMPLATE = (
    "https://collectionapi.metmuseum.org/public/collection/v1.1/search?q={query}&limit=10&offset={offset}"
)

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


def _network_failure(exc: Exception) -> dict[str, Any]:
    # urllib wraps connection timeouts in URLError. A read timeout may
    # instead arrive directly from the socket while reading a manifest.
    return {"error": str(exc), "timed_out": isinstance(getattr(exc, "reason", exc), TimeoutError)}


def _audit_endpoint(probe: Callable[..., dict[str, Any]], *args: Any) -> dict[str, Any]:
    """Retry a single timed-out endpoint once. Each request observes host pacing."""
    first = probe(*args)
    if not first.get("timed_out"):
        return first
    retry = probe(*args)
    retry.update(attempts=2, first_error=first["error"])
    return retry


def _build_headers(url: str, origin: str | None = None) -> dict[str, str]:
    headers = {"User-Agent": USER_AGENT}
    host = (urllib.parse.urlparse(url).hostname or "").lower()
    if host.endswith("artic.edu"):
        headers["AIC-User-Agent"] = USER_AGENT
    if origin:
        headers["Origin"] = origin
    return headers


def _read_api_json(url: str, timeout: float) -> dict[str, Any]:
    _pace_host(url)
    req = urllib.request.Request(url, headers=_build_headers(url))
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        payload = json.load(resp)
    if not isinstance(payload, dict):
        raise ValueError("Expected a museum API object")
    return payload


def _verify_met_api(item: dict[str, Any], timeout: float) -> dict[str, Any] | None:
    match = MET_OBJECT_URL_RE.match(item["rights"]["source_url"])
    if not match:
        return None
    obj_id = int(match.group(1))
    api_url = MET_API_OBJECT_TEMPLATE.format(obj_id=obj_id)
    accession = item["rights"]["object_id"]
    try:
        payload = _read_api_json(api_url, timeout)
    except (OSError, ValueError, http.client.HTTPException):
        # A search for an accession number can return many unrelated objects.
        # Only search moved to v1.1. Bound the fallback to three pages.
        for offset in (0, 10, 20):
            search_url = MET_API_SEARCH_V11_TEMPLATE.format(
                query=urllib.parse.quote(accession, safe=""), offset=offset)
            try:
                result = _read_api_json(search_url, timeout)
            except (OSError, ValueError, http.client.HTTPException):
                break
            hits, total = result.get("objectIDs"), result.get("total")
            if not isinstance(hits, list):
                break
            if obj_id in hits:
                return {"met_api_status": 200, "met_api_url": search_url, "verification": "search_id"}
            if len(hits) < 10 or type(total) is not int or total <= offset + len(hits):
                break
        return None

    if payload.get("objectID") != obj_id or payload.get("accessionNumber") != accession:
        return {"state": "broken", "met_api_url": api_url, "error": "Met object or accession mismatch"}
    is_public = payload.get("isPublicDomain") is True
    result = {
        "met_api_status": 200,
        "met_api_public_domain": is_public,
        "met_api_url": api_url,
        "verification": "accession",
    }
    if not is_public and ("CC0" in item["rights"]["status"] or item["rights"].get("detail_crop_url")):
        result.update(state="broken", error="Met does not confirm Open Access for this image")
    return result


AIC_OBJECT_URL_RE = re.compile(r"https?://www\.artic\.edu/artworks/(\d+)")
AIC_API_OBJECT_TEMPLATE = (
    "https://api.artic.edu/api/v1/artworks/{obj_id}?fields=id,main_reference_number,is_public_domain,image_id"
)


def _verify_aic_api(item: dict[str, Any], timeout: float) -> dict[str, Any] | None:
    url = item["rights"]["source_url"]
    m = AIC_OBJECT_URL_RE.match(url)
    if not m:
        return None
    obj_id = m.group(1)
    api_url = AIC_API_OBJECT_TEMPLATE.format(obj_id=obj_id)
    try:
        data = _read_api_json(api_url, timeout).get("data")
    except (OSError, ValueError, http.client.HTTPException):
        return None
    if not isinstance(data, dict):
        return None
    rights = item["rights"]
    if data.get("id") != int(obj_id) or data.get("main_reference_number") != rights["object_id"]:
        return {"state": "broken", "aic_api_url": api_url, "error": "AIC object or accession mismatch"}
    crop = rights.get("detail_crop_url")
    if crop and (
        not data.get("image_id") or not crop.startswith(f"https://www.artic.edu/iiif/2/{data['image_id']}/")
    ):
        return {"state": "broken", "aic_api_url": api_url, "error": "AIC crop belongs to another image"}
    is_public = data.get("is_public_domain") is True
    result = {
        "aic_api_status": 200,
        "aic_api_public_domain": is_public,
        "aic_api_url": api_url,
        "verification": "accession",
    }
    if not is_public and ("CC0" in rights["status"] or crop):
        result.update(state="broken", error="AIC does not confirm public image rights")
    return result


def check_one(item: dict[str, Any], timeout: float, verify_met_api: bool = False) -> dict[str, Any]:
    url = item["rights"]["source_url"]
    artwork_id = item["id"]
    host = (urllib.parse.urlparse(url).hostname or "").lower()
    # NPM rejects HEAD with 555 even for valid pages. A fallback GET also
    # distinguishes real pages from servers that reject only the HEAD method.
    methods = (
        ("GET",)
        if host in {"api.artic.edu", "digitalarchive.npm.gov.tw", "www.tate.org.uk"}
        else ("HEAD", "GET")
    )
    out: dict[str, Any] = {"id": artwork_id, "url": url, "status": None, "state": "broken"}
    for method in methods:
        _pace_host(url)
        req = urllib.request.Request(url, method=method, headers=_build_headers(url))
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                out.update(status=resp.getcode(), state="ok")
        except urllib.error.HTTPError as exc:
            exc.close()  # HTTPError owns the response stream, including on a HEAD retry.
            if method == "HEAD" and exc.code != 429:
                continue
            out.update(status=exc.code)
            if exc.code not in (404, 410) and exc.code < 500:
                out["state"] = "warn_bot_or_gate"
        except (OSError, http.client.HTTPException) as exc:
            if method == "HEAD":
                continue
            out.update(_network_failure(exc))
        break

    gated = out["state"] == "warn_bot_or_gate"
    info = None
    if host == "www.metmuseum.org" and (verify_met_api or gated):
        info = _verify_met_api(item, timeout)
        if info is None and out["state"] == "ok":
            out.update(state="warn_api", note="Met API verification unavailable")
    elif host == "www.artic.edu" and (verify_met_api or gated):
        info = _verify_aic_api(item, timeout)
        if info is None and out["state"] == "ok":
            out.update(state="warn_api", note="AIC API verification unavailable")
    if info:
        out.update(info)
        if gated and out["state"] != "broken":
            out["note"] = "HTML gated, confirmed object via museum API"
    return out


def _valid_iiif_response(kind: str, content_type: str, resp: Any) -> bool:
    mime = content_type.partition(";")[0].lower().strip()
    if kind == "detail_crop_url":
        # All approved crops use default.jpg. Do not download whole photographs.
        return mime == "image/jpeg" and resp.read(3) == b"\xff\xd8\xff"
    if mime not in {"application/json", "application/ld+json"}:
        return False
    try:
        data = json.loads(resp.read(2 * 1024 * 1024))
    except (ValueError, RecursionError):
        return False
    if not isinstance(data, dict):
        return False
    if data.get("@type") == "sc:Manifest":  # IIIF Presentation 2
        children = data.get("sequences")
    elif data.get("type") == "Manifest":  # IIIF Presentation 3
        children = data.get("items")
    else:
        return False
    return isinstance(children, list) and bool(children)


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
            code = resp.getcode()
            ct = resp.headers.get("Content-Type", "")
            acao = resp.headers.get("Access-Control-Allow-Origin")
            corp = resp.headers.get("Cross-Origin-Resource-Policy")
            valid = code == 200 and _valid_iiif_response(kind, ct, resp)
            # Report simple embedding separately. The inspector uses anonymous
            # CORS and must never retry as an opaque, credentialed image.
            corp_blocked = bool(corp and corp.strip().lower() in {"same-origin", "same-site"})
            fetch_safe = valid and bool(acao and acao.strip() in {"*", origin})
            img_safe = valid and kind == "detail_crop_url" and not corp_blocked
            state = "ok"
            if not valid:
                state = "broken"
            elif kind == "detail_crop_url" and not img_safe:
                state = "warn_corp_blocked"
            elif not fetch_safe:
                state = "warn_cors"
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
                "state": state,
            }
    except urllib.error.HTTPError as exc:
        exc.close()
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
    except (OSError, http.client.HTTPException) as exc:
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
            **_network_failure(exc),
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
        futures = [
            pool.submit(_audit_endpoint, probe_iiif_endpoint, aid, kind, url, timeout)
            for aid, kind, url in tasks
        ]
        for fut in as_completed(futures):
            results.append(fut.result())
    results.sort(key=lambda r: (r["id"], r["kind"]))
    return results


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Audit museum permalinks and optional IIIF CORS headers in canon.json."
    )
    parser.add_argument("--timeout", type=float, default=22.0, help="Request timeout in seconds.")
    parser.add_argument(
        "--workers", type=int, default=4, help="Concurrent HTTP workers (default: 4, per-host paced)."
    )
    parser.add_argument(
        "--verify-museum-apis",
        "--verify-met-api",
        action="store_true",
        help="Verify Met and Art Institute of Chicago accession numbers and image permissions.",
    )
    parser.add_argument(
        "--check-iiif-cors",
        action="store_true",
        help="Probe optional IIIF manifests & detail crops for CORS/CORP.",
    )
    parser.add_argument("--json", action="store_true", help="Emit JSON report.")
    parser.add_argument("--report", type=Path, help="Save a JSON report in addition to the console output.")
    parser.add_argument("--summary", type=Path, help="Append a Markdown summary for CI.")
    parser.add_argument(
        "--strict", action="store_true", help="Exit 1 on a broken endpoint or mismatched record."
    )
    args = parser.parse_args()
    entries = json.loads(CANON_PATH.read_text(encoding="utf-8"))

    if args.check_iiif_cors:
        mode = "iiif_cors"
        results = run_iiif_cors_audit(entries, args.timeout, args.workers)
    else:
        mode = "permalinks"
        with ThreadPoolExecutor(max_workers=max(1, args.workers)) as pool:
            futures = [
                pool.submit(_audit_endpoint, check_one, item, args.timeout, args.verify_museum_apis)
                for item in entries
            ]
            results = sorted((f.result() for f in as_completed(futures)), key=lambda r: r["id"])

    counts = {
        "retried": sum(r.get("attempts") == 2 for r in results),
        "ok": sum(r["state"] == "ok" for r in results),
        "warn": sum(r["state"].startswith("warn") for r in results),
        "broken": sum(r["state"] == "broken" for r in results),
    }
    if mode == "permalinks":
        counts["warn_bot_or_gate"] = sum(r["state"] == "warn_bot_or_gate" for r in results)
    payload = {"mode": mode, "counts": counts, "results": results}
    if args.check_iiif_cors:
        offered = {r["id"] for r in results}
        payload["coverage"] = {
            "works": len(entries),
            "object_ids": sum(bool(item["rights"].get("object_id")) for item in entries),
            "manifests": sum(r["kind"] == "iiif_manifest" for r in results),
            "crops": sum(r["kind"] == "detail_crop_url" for r in results),
            "permalink_only": sorted(item["id"] for item in entries if item["id"] not in offered),
        }
    report = json.dumps(payload, indent=2, ensure_ascii=False)
    summary = (
        f"{mode} ({len(results)}) · {counts['ok']} OK · {counts['warn']} warnings · {counts['broken']} broken"
    )
    if args.check_iiif_cors:
        scope = payload["coverage"]
        summary += (f" · {scope['object_ids']}/{scope['works']} object IDs · {scope['manifests']} manifests"
                    f" · {scope['crops']} crops · {len(scope['permalink_only'])} permalink-only")
    if counts["retried"]:
        summary += f" · {counts['retried']} retried after timeout"
    if args.report:
        args.report.parent.mkdir(parents=True, exist_ok=True)
        args.report.write_text(report + "\n", encoding="utf-8")
    if args.summary:
        with args.summary.open("a", encoding="utf-8") as stream:
            print(f"### {summary}\n", file=stream)
            for row in results:
                if row["state"] != "ok" or row.get("attempts") == 2:
                    print(
                        f"- `{row['id']}` · {row.get('kind', 'page')} · {row['status'] or 'network'} · "
                        f"`{row['state']}`"
                        + (" · retried after timeout" if row.get("attempts") == 2 else "")
                        + (
                            f" · {row.get('error') or row.get('note')}"
                            if row.get("error") or row.get("note")
                            else ""
                        ),
                        file=stream,
                    )
            print(file=stream)
    if args.json:
        print(report)
    else:
        for row in results:
            detail = row.get("error") or row.get("note") or ""
            if row.get("attempts") == 2:
                detail = "retried after timeout " + detail
            print(
                f"[{row['state']}] {row['status'] or 'ERR'} {row['id']} {row.get('kind', 'page')} "
                f"-> {row['url']} {detail}".rstrip()
            )
        print(summary)
    return int(args.strict and bool(counts["broken"]))


if __name__ == "__main__":
    raise SystemExit(main())
