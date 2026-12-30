"""Negotiation, privacy and direct palette coverage, without any MCP client library."""

import json
import re
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "mcp"))
import atelier_mcp as mcp  # noqa: E402

CAPS = {"extensions": {mcp.UI_EXTENSION: {"mimeTypes": [mcp.UI_MIME]}}}


def rpc(method, session=None, **params):
    return mcp.handle_request({"jsonrpc": "2.0", "method": method, "id": 8, "params": params}, session)


class AppsTests(unittest.TestCase):
    def test_only_public_page_numbers_in_the_app(self):
        meta = {"io.modelcontextprotocol/clientCapabilities": CAPS}
        tools = rpc("tools/list", _meta=meta)["result"]["tools"]
        self.assertEqual(len(tools), len(mcp.TOOLS) + 1)
        name = "atelier_studio_page"
        self.assertEqual(tools[-1]["_meta"], {"ui": {"visibility": ["app"]}})
        self.assertEqual(tools[-1]["name"], name)
        for n in (1, 32, 48):
            plain = rpc("tools/call", name=name, arguments={"page": n})
            self.assertEqual(plain["error"]["code"], -32602)
            result = rpc("tools/call", name=name, _meta=meta, arguments={"page": n})["result"]
            self.assertEqual(result["content"], [])
            self.assertEqual(result["_meta"][mcp.UI_WORKS][0]["id"], mcp.qc.load_canon()[n - 1]["id"])
        for arg in (None, {}, [], {"page": 1, "marks": "private"}, *({"page": x} for x in
                    (True, 0, -1, 49, 1.0, "1", [], "private"))):
            error = rpc("tools/call", name=name, _meta=meta, arguments=arg)["error"]
            self.assertEqual(error["code"], -32602)
            self.assertNotIn("private", str(error))

    def test_sessions_and_missing_ui(self):
        a, b = mcp.ClientSession(), mcp.ClientSession()
        rpc("initialize", a, capabilities=CAPS)
        self.assertEqual(rpc("tools/list", b)["result"]["tools"], mcp.TOOLS)
        self.assertNotEqual(rpc("tools/list", a)["result"]["tools"], mcp.TOOLS)
        for asset in ("UI_FILE", "BRUSH_PROGRAM", "BRUSH_STYLE"):
            with self.subTest(asset=asset), patch.object(mcp, asset, ROOT / "absent.html"):
                self.assertEqual(rpc("tools/list", a)["result"]["tools"], mcp.TOOLS)
                self.assertIn("error", rpc("resources/read", a, uri=mcp.UI_STUDIO))
                self.assertNotIn("extensions", rpc("initialize", b, capabilities=CAPS)["result"]["capabilities"])
        self.assertEqual(rpc("tools/list", b)["result"]["tools"], mcp.TOOLS)

    def test_bad_mime_is_text_only(self):
        for value in (None, "text/html", 1, {}, [], {"mimeTypes": mcp.UI_MIME}, {"mimeTypes": ["text/html"]}):
            meta = {"io.modelcontextprotocol/clientCapabilities": {"extensions": {mcp.UI_EXTENSION: value}}}
            self.assertEqual(rpc("tools/list", _meta=meta), rpc("tools/list"))
            self.assertEqual(rpc("resources/list", _meta=meta), rpc("resources/list"))
            self.assertIn("error", rpc("resources/read", _meta=meta, uri=mcp.UI_STUDIO))

    def test_only_public_studies_are_reused_and_each_result_is_independent(self):
        mcp._public_study.cache_clear()
        self.addCleanup(mcp._public_study.cache_clear)
        item = mcp.qc.load_canon()[0]
        with patch.object(mcp.tp, "study_packet", wraps=mcp.tp.study_packet) as render:
            rpc("tools/call", name="atelier_get_artwork", arguments={"id": item["id"]})
            self.assertEqual(render.call_count, 0)
            first = mcp._app_work(dict(item, note="private words"))
            self.assertEqual(render.call_args.args, (item,))
            first["study"]["broad"][0][0] = 123456
            second = mcp._app_work(item)
            self.assertNotEqual(second["study"], first["study"])
            self.assertEqual(render.call_count, 1)
            self.assertEqual(mcp._public_study.cache_info().currsize, 1)
            with patch.object(mcp, "_find_artwork", return_value=dict(item, year="updated")):
                mcp._app_work(item)
            self.assertEqual(render.call_count, 2)
            with patch.object(mcp, "_find_artwork", return_value=None):
                self.assertNotIn("study", mcp._app_work(item))

    def test_all_canon_palettes_and_no_path_resolution(self):
        meta = {"io.modelcontextprotocol/clientCapabilities": CAPS}
        for work in mcp.qc.load_canon():
            uri = "ui://atelier/palette/" + work["id"]
            resource = rpc("resources/read", _meta=meta, uri=uri)["result"]["contents"][0]
            self.assertEqual(resource["mimeType"], mcp.UI_MIME)
            data = json.loads(re.search(r'id="boot"[^>]*>(.*?)</script>', resource["text"], re.S)[1])
            self.assertEqual(data["works"][0]["palette"], work["palette"])
            self.assertEqual(data["works"][0]["study"]["preset"], work["physical_medium"]["medium_preset"])
            self.assertEqual(set(data["works"][0]["study"]["notes"]), {"zh", "en"})
            self.assertEqual(data["works"][0]["accession"], work["rights"]["object_id"])
            self.assertEqual(data["works"][0]["rights"], work["rights"]["status"])
            self.assertGreaterEqual(data["works"][0]["contrast"], 4.5)
            self.assertNotIn("vts_entry_question", data["works"][0])
        for bad in ("", "{id}", "bogus", "current#hash", "current?id=123", "%2e%2e", "../../server.json"):
            self.assertIn("error", rpc("resources/read", _meta=meta, uri="ui://atelier/palette/" + bad))

    def test_no_description_returned_to_view(self):
        raw = "媽媽的聲音像紅色方塊，收據編號 353981"
        name = "atelier_query_canon"
        for description in (raw, "unknown 353981", ""):
            args = {"description": description}
            plain = mcp.handle_tool_call(name, args)
            richer = mcp.handle_tool_call(name, args, ui=True)
            self.assertEqual(plain["content"], richer["content"])
            self.assertNotIn("353981", json.dumps(richer))
            self.assertNotIn(mcp.UI_WORKS, plain["_meta"])
        self.assertEqual(
            mcp.handle_tool_call(name, {"description": "zzzz"}, ui=True)["_meta"][mcp.UI_WORKS], []
        )
