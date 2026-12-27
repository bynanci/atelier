#!/usr/bin/env python3
"""Optional zero-dependency read-only MCP server (JSON-RPC 2.0 over stdio) for bynanci/atelier.

Exposes 4 read-only tools backed by skills/atelier/scripts/query_canon.py:
- atelier_query_canon: filter 1-3 balanced East/West public-domain artworks
- atelier_get_artwork: look up one artwork by exact ID
- atelier_export_css_tokens: export luminance-sorted :root CSS tokens
- atelier_list_pairings: return curated quiet East-West diptych pairings

Run `python3 mcp/atelier_mcp.py --self-test` to verify all handlers in-process.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
SKILL_SCRIPTS = ROOT / "skills" / "atelier" / "scripts"
PAIRINGS_PATH = ROOT / "skills" / "atelier" / "references" / "curatorial-pairings.md"

sys.path.insert(0, str(SKILL_SCRIPTS))
import query_canon as qc  # noqa: E402

PROTOCOL_VERSION = "2024-11-05"
SERVER_INFO = {"name": "atelier-canon", "version": "1.0.0"}

TOOLS: list[dict[str, Any]] = [
    {
        "name": "atelier_query_canon",
        "description": (
            "Filter Atelier's 36-master public-domain canon with East/West interleaving. "
            "Hard-capped at 1-3 artworks to honor the 99% backstage filtering principle."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "emotion": {"type": "string", "enum": list(qc.VALID_EMOTIONS)},
                "region": {"type": "string", "enum": ["east_asian", "western"]},
                "search": {"type": "string", "description": "Case-insensitive bilingual search term."},
                "lang": {"type": "string", "enum": ["zh", "en", "both"], "default": "both"},
                "limit": {"type": "integer", "minimum": 1, "maximum": qc.HARD_LIMIT, "default": 2},
            },
            "additionalProperties": False,
        },
    },
    {
        "name": "atelier_get_artwork",
        "description": "Retrieve full metadata, visual grammar, or museum citation for one artwork by exact ID.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "id": {"type": "string", "description": "Exact canon artwork ID."},
                "lang": {"type": "string", "enum": ["zh", "en", "both"], "default": "both"},
                "format": {"type": "string", "enum": ["markdown", "json", "citation"], "default": "markdown"},
            },
            "required": ["id"],
            "additionalProperties": False,
        },
    },
    {
        "name": "atelier_export_css_tokens",
        "description": "Export luminance-sorted :root CSS custom properties from an artwork's mineral palette.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "id": {"type": "string", "description": "Exact canon artwork ID."},
            },
            "required": ["id"],
            "additionalProperties": False,
        },
    },
    {
        "name": "atelier_list_pairings",
        "description": "List curated quiet East-West diptych pairings, optionally filtered by emotion_group.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "emotion": {"type": "string", "enum": list(qc.VALID_EMOTIONS)},
            },
            "additionalProperties": False,
        },
    },
]


def _text_result(text: str, is_error: bool = False) -> dict[str, Any]:
    res: dict[str, Any] = {"content": [{"type": "text", "text": text}]}
    if is_error:
        res["isError"] = True
    return res


def _read_pairings(emotion: str | None) -> str:
    full = PAIRINGS_PATH.read_text(encoding="utf-8")
    if not emotion:
        return full
    sections = full.split("\n## ")
    for section in sections[1:]:
        header = section.splitlines()[0]
        if f"`{emotion}`" in header:
            return "## " + section.strip()
    return f"No pairings section found for emotion_group={emotion!r}."


def handle_tool_call(name: str, arguments: dict[str, Any] | None) -> dict[str, Any]:
    args = arguments or {}
    entries = qc.load_canon()

    if name == "atelier_query_canon":
        raw_limit = args.get("limit", 2)
        if not isinstance(raw_limit, int) or raw_limit < 1:
            return _text_result("limit must be an integer >= 1.", is_error=True)
        capped = min(raw_limit, qc.HARD_LIMIT)
        note = (
            f"<!-- Note: limit capped from {raw_limit} to {qc.HARD_LIMIT} (Atelier 1-3 rule) -->\n\n"
            if raw_limit > qc.HARD_LIMIT
            else ""
        )
        filtered = entries
        if emotion := args.get("emotion"):
            if emotion not in qc.VALID_EMOTIONS:
                return _text_result(f"Invalid emotion_group: {emotion!r}", is_error=True)
            filtered = [e for e in filtered if e["emotion_group"] == emotion]
        if region := args.get("region"):
            if region not in ("east_asian", "western"):
                return _text_result(f"Invalid region: {region!r}", is_error=True)
            filtered = [e for e in filtered if e["region"] == region]
        if search := args.get("search"):
            filtered = [e for e in filtered if qc.matches_search(e, str(search))]
        if not filtered:
            return _text_result("No matching artworks found in references/canon.json.", is_error=True)
        selected = filtered[:capped] if args.get("region") else qc.pick_balanced(filtered, capped)
        lang = args.get("lang", "both")
        return _text_result(note + qc.format_markdown(selected, lang))

    if name == "atelier_get_artwork":
        aid = args.get("id")
        if not aid or not isinstance(aid, str):
            return _text_result("Required string argument 'id' is missing.", is_error=True)
        matches = [e for e in entries if e["id"] == aid]
        if not matches:
            return _text_result(f"Unknown artwork id: {aid!r}", is_error=True)
        fmt = args.get("format", "markdown")
        lang = args.get("lang", "both")
        if fmt == "json":
            return _text_result(json.dumps(matches[0], ensure_ascii=False, indent=2))
        if fmt == "citation":
            return _text_result(qc.format_citation(matches[0]))
        return _text_result(qc.format_markdown(matches, lang))

    if name == "atelier_export_css_tokens":
        aid = args.get("id")
        if not aid or not isinstance(aid, str):
            return _text_result("Required string argument 'id' is missing.", is_error=True)
        matches = [e for e in entries if e["id"] == aid]
        if not matches:
            return _text_result(f"Unknown artwork id: {aid!r}", is_error=True)
        return _text_result(qc.format_css(matches))

    if name == "atelier_list_pairings":
        emotion = args.get("emotion")
        if emotion is not None and emotion not in qc.VALID_EMOTIONS:
            return _text_result(f"Invalid emotion_group: {emotion!r}", is_error=True)
        return _text_result(_read_pairings(emotion))

    return _text_result(f"Unknown tool: {name!r}", is_error=True)


def handle_request(message: dict[str, Any]) -> dict[str, Any] | None:
    method = message.get("method")
    msg_id = message.get("id")
    params = message.get("params") or {}

    if method == "notifications/initialized":
        return None

    if method == "initialize":
        result: dict[str, Any] = {
            "protocolVersion": PROTOCOL_VERSION,
            "capabilities": {"tools": {}},
            "serverInfo": SERVER_INFO,
        }
        return {"jsonrpc": "2.0", "id": msg_id, "result": result}

    if method == "ping":
        return {"jsonrpc": "2.0", "id": msg_id, "result": {}}

    if method == "tools/list":
        return {"jsonrpc": "2.0", "id": msg_id, "result": {"tools": TOOLS}}

    if method == "tools/call":
        tool_name = params.get("name", "")
        tool_args = params.get("arguments")
        return {"jsonrpc": "2.0", "id": msg_id, "result": handle_tool_call(tool_name, tool_args)}

    if msg_id is None:
        return None

    return {
        "jsonrpc": "2.0",
        "id": msg_id,
        "error": {"code": -32601, "message": f"Method not found: {method!r}"},
    }


def run_self_test() -> int:
    init = handle_request({"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {}})
    assert init and init["result"]["serverInfo"]["name"] == "atelier-canon", init

    assert handle_request({"jsonrpc": "2.0", "method": "notifications/initialized"}) is None

    listing = handle_request({"jsonrpc": "2.0", "id": 2, "method": "tools/list"})
    tool_names = [t["name"] for t in listing["result"]["tools"]]
    assert set(tool_names) == {
        "atelier_query_canon",
        "atelier_get_artwork",
        "atelier_export_css_tokens",
        "atelier_list_pairings",
    }, tool_names

    # Verify hard limit <= 3 cap even when caller requests limit=10
    q_res = handle_request(
        {
            "jsonrpc": "2.0",
            "id": 3,
            "method": "tools/call",
            "params": {"name": "atelier_query_canon", "arguments": {"emotion": "solitude_distance", "limit": 10}},
        }
    )
    q_text = q_res["result"]["content"][0]["text"]
    assert "capped from 10 to 3" in q_text, q_text
    assert sum(1 for ln in q_text.splitlines() if ln.startswith("### ")) == 3, q_text

    # Verify get_artwork citation + unknown ID error handling
    art_res = handle_request(
        {
            "jsonrpc": "2.0",
            "id": 4,
            "method": "tools/call",
            "params": {
                "name": "atelier_get_artwork",
                "arguments": {"id": "kim-jeong-hui-sehando-1844", "format": "citation"},
            },
        }
    )
    assert "National Museum of Korea" in art_res["result"]["content"][0]["text"]

    err_res = handle_request(
        {
            "jsonrpc": "2.0",
            "id": 5,
            "method": "tools/call",
            "params": {"name": "atelier_get_artwork", "arguments": {"id": "does-not-exist"}},
        }
    )
    assert err_res["result"].get("isError") is True

    # Verify CSS export
    css_res = handle_request(
        {
            "jsonrpc": "2.0",
            "id": 6,
            "method": "tools/call",
            "params": {"name": "atelier_export_css_tokens", "arguments": {"id": "whistler-nocturne-battersea-1872"}},
        }
    )
    css_text = css_res["result"]["content"][0]["text"]
    assert ":root {" in css_text and "--atelier-surface:" in css_text

    # Verify pairings filter
    pair_res = handle_request(
        {
            "jsonrpc": "2.0",
            "id": 7,
            "method": "tools/call",
            "params": {"name": "atelier_list_pairings", "arguments": {"emotion": "solitude_distance"}},
        }
    )
    assert "whistler-nocturne-battersea-1872" in pair_res["result"]["content"][0]["text"]

    print("OK: Atelier MCP server self-test passed (initialize, tools/list, 4 tools/call, hard-cap 3, error handling).")
    return 0


def serve_stdio() -> int:
    for raw_line in sys.stdin:
        line = raw_line.strip()
        if not line:
            continue
        try:
            message = json.loads(line)
        except json.JSONDecodeError as exc:
            err = {
                "jsonrpc": "2.0",
                "id": None,
                "error": {"code": -32700, "message": f"Parse error: {exc}"},
            }
            sys.stdout.write(json.dumps(err, ensure_ascii=False) + "\n")
            sys.stdout.flush()
            continue

        if not isinstance(message, dict):
            continue
        response = handle_request(message)
        if response is not None:
            sys.stdout.write(json.dumps(response, ensure_ascii=False) + "\n")
            sys.stdout.flush()
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Optional read-only stdio MCP server for bynanci/atelier.")
    parser.add_argument("--self-test", action="store_true", help="Run in-process JSON-RPC self-tests.")
    args = parser.parse_args()
    if args.self_test:
        return run_self_test()
    return serve_stdio()


if __name__ == "__main__":
    raise SystemExit(main())
