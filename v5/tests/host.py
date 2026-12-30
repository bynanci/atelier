"""Drive browser_mcp.py through the extracted v5 server's real stdio API."""
import json
import subprocess
from pathlib import Path

SERVER = Path(__file__).resolve().with_name("atelier_mcp.mjs")
UI_STUDIO = "ui://atelier/studio"
UI_WORKS = "dev.bynanci.atelier/works"
CAPS = {"extensions":{"io.modelcontextprotocol/ui":{"mimeTypes":["text/html;profile=mcp-app"]}}}


def request(method, **params):
    params["_meta"] = {"io.modelcontextprotocol/clientCapabilities":CAPS}
    frame = {"jsonrpc":"2.0", "id":1, "method":method, "params":params}
    raw = subprocess.check_output(["node", SERVER], input=json.dumps(frame).encode()+b"\n",timeout=30)
    return json.loads(raw)["result"]


def _app_html(uri):
    return request("resources/read", uri=uri)["contents"][0]["text"]


def handle_tool_call(name, params, ui):
    assert ui
    return request("tools/call",name=name,arguments=params)


class qc:
    @staticmethod
    def load_canon():
        return json.loads((SERVER.parents[1]/"skills/atelier/references/canon.json").read_bytes())


def _app_work(item):
    page = qc.load_canon().index(item) + 1
    return handle_tool_call("atelier_studio_page",{"page":page},ui=True)["_meta"][UI_WORKS][0]
