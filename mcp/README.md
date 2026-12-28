# Atelier Read-Only MCP Server (`atelier-canon` v1.5.1)

`mcp/atelier_mcp.py` is an optional, **zero-dependency** (Python 3.10+ standard library only), stateless, read-only JSON-RPC 2.0 stdio MCP server backed by `skills/atelier/references/` and `skills/atelier/scripts/query_canon.py`.

Each stdio line contains one JSON-RPC message. The server accepts at most 128 nested arrays or objects and 4,300 decimal digits per integer. Brackets inside quoted descriptions do not count. A malformed or over-limit message returns `-32700` and leaves the session ready for the next line.

---

## Installation and registry

Search for [`io.github.bynanci/atelier`](https://registry.modelcontextprotocol.io/v0.1/servers/io.github.bynanci%2Fatelier/versions/latest) or install `atelier.mcpb` from a matching [GitHub Release](https://github.com/bynanci/atelier/releases). Check the version before comparing digests. A checkout can be ahead of the public registry.

The v1.5.0 Registry entry is valid. Its bundle omitted required `prompts[].text` fields in the static MCPB manifest. If a client rejects that file, build v1.5.1 or newer from source or use stdio directly. The corrected MCPB 0.3 manifest shares its three templates with the server and includes a seal and `zh-Hant` UI strings. Clients choose whether to display translated metadata. A runtime prompt can add relevant local catalogue context.

## From one passage

A client calls `prompts/get` with the existing `feeling` argument. No emotion label or second turn is needed.

```json
{"jsonrpc":"2.0","id":1,"method":"prompts/get","params":{"name":"atelier_spoken_mirror","arguments":{"feeling":"星期三是濕的。樓梯往海底長。媽媽的聲音是一顆紅色方塊。","lang":"zh"}}}
```

The prompt quotes the original passage and asks the host agent to make a draft, then offer one reading grounded in a detail, a judgment and a visible mark. It carries optional curatorial context. The client decides how to render the image. For tools-only clients, the following request retrieves just the painter's story and citation.

```json
{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"atelier_query_canon","arguments":{"description":"媽媽的聲音是一顆紅色方塊。","lang":"zh"}}}
```

The input limit is 4,096 characters. General filters apply before matching. The optional description takes priority over the requested count. Unmatched passages get a brief fallback without a suggested work. The server returns no public cache hints for `prompts/get` or `tools/call`. The server keeps no file of descriptions. Clients may keep their own transcripts.

## Dual-Era Protocol Support (`2026-07-28` + Legacy)

`atelier-canon` serves both modern stateless MCP clients and legacy session-initialized clients over the same stdio pipe without locking connection state:

- **Modern MCP `2026-07-28` (Stateless Core)**:
  - `server/discover` returning `resultType: "complete"`, `supportedVersions: ["2026-07-28"]`, `capabilities`, `_meta["io.modelcontextprotocol/serverInfo"]`, `instructions`, and cache hints (`ttlMs: 3600000`, `cacheScope: "public"`).
  - Cache metadata (`ttlMs`, `cacheScope`) emitted on all 6 cacheable methods: `server/discover`, `tools/list`, `resources/list`, `resources/templates/list`, `resources/read`, and `prompts/list`.
  - Per-request `params._meta["io.modelcontextprotocol/protocolVersion"]` validation returning JSON-RPC **`-32022`** (`data: {"supported": ["2026-07-28"], "requested": ...}`) for unsupported versions, plus `io.modelcontextprotocol/clientCapabilities` inspection ready for v2.0 `ext-apps`.
  - `resultType: "complete"` on all 8 modern results (`server/discover`, `tools/list`, `tools/call`, `resources/list`, `resources/templates/list`, `resources/read`, `prompts/list`, `prompts/get`).
- **Legacy MCP Compatibility (`2025-11-25`, `2025-06-18`, `2025-03-26`, `2024-11-05`)**:
  - `initialize` echoes any supported legacy `protocolVersion` (defaulting to `"2025-11-25"`).
  - `notifications/initialized` and `ping` retained for legacy clients, alongside cross-era `notifications/cancelled`.
  - **Tools-only MCP clients** remain 100% supported via the 4 read-only tools.

---

## Exposed Primitives

### 4 Read-Only Tools (Deterministic Order)

All 4 tools declare a top-level `title` and explicit read-only annotations (`readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: false`). Unknown tools or non-object `arguments` return JSON-RPC **`-32602`**; domain/value errors return `isError: true`.

| Tool | Purpose |
| :--- | :--- |
| `atelier_query_canon` | Filter the 48-master public-domain canon (including bilingual `artist_thinking` philosophies & texts) with East/West interleaving (hard-capped at `1–3` works). |
| `atelier_get_artwork` | Retrieve bilingual metadata, `artist_thinking`, visual grammar (`markdown`, `json`, or `citation`) for one artwork by exact ID. |
| `atelier_export_css_tokens` | Export luminance-sorted Mode B mineral palette tokens as `css` (WCAG AA + APCA `Lc`), `dtcg` (`2025.10` OKLCH or `dtcg_compat: "hex"`), `tailwind` (`@theme` + `@supports` fallback), or `tactile-css` / `tactile-json` (10-band spectral Kubelka–Munk + paper/impasto parameters). |
| `atelier_list_pairings` | Return curated quiet East–West diptych pairings (16 total, all or filtered by `emotion_group`). |

### 7 Static `atelier://` Resources & 5 RFC 6570 Resource Templates

Invalid, unknown, or path-traversal URIs always return JSON-RPC **`-32602`** with `data: {"uri": ...}` (never deprecated `-32002` and never empty `contents: []`).

| URI / Template | MIME Type | Backing Source |
| :--- | :--- | :--- |
| `atelier://canon/index` | `text/markdown` | `skills/atelier/references/canon-index.md` |
| `atelier://canon/thinking` | `text/markdown` | `skills/atelier/references/artists-and-thinking.md` |
| `atelier://canon/pairings` | `text/markdown` | `skills/atelier/references/curatorial-pairings.md` |
| `atelier://canon/emotions` | `text/markdown` | `skills/atelier/references/emotions/emotion-tensions.md` |
| `atelier://techniques/tactility` | `text/markdown` | `skills/atelier/references/techniques/physical-media-and-tactility.md` |
| `atelier://doctrine/anti-slop` | `text/markdown` | `skills/atelier/references/anti-slop-doctrine.md` |
| `atelier://rights/citations` | `text/markdown` | `skills/atelier/references/rights-and-citations.md` |
| `atelier://artwork/{id}` | `application/json` | Exact artwork entry from `skills/atelier/references/canon.json` (incl. `artist_thinking`, `physical_medium` & opt-in IIIF) |
| `atelier://artwork/{id}/tokens.css` | `text/css` | Luminance-sorted Mode B CSS tokens via `query_canon.format_css()` |
| `atelier://artwork/{id}/tokens.dtcg.json` | `application/design-tokens+json` | W3C DTCG `2025.10` OKLCH + hex fallback JSON via `query_canon.format_dtcg()` |
| `atelier://artwork/{id}/tactility.json` | `application/json` | Physical medium preset, 10-band spectral Kubelka–Munk mixes & capillary/feibai/impasto parameters via `tactile_paint.py` |
| `atelier://pairings/{emotion}` | `text/markdown` | Filtered section of `curatorial-pairings.md` for a valid `emotion_group` |

### 3 Slash-Command Prompts

Unknown prompt names or missing/invalid arguments return JSON-RPC **`-32602`**.

| Prompt | Arguments | Workflow |
| :--- | :--- | :--- |
| `atelier_spoken_mirror` | `feeling` (required), `lang` (`zh\|en\|both`, optional) | A one-pass draft and a brief studio note about the speaker’s perspective and a visible choice. No interview. |
| `atelier_visual_direction` | `brief` (required), `emotion` (optional `emotion_group`) | Mode B light, `Ma`, mineral CSS tokens, and 2nd-order anti-slop direction. |
| `atelier_anti_slop_audit` | `draft` (required) | Audit copy, prompts, or palettes against 1st-/2nd-order slop & No-Beautification. |

---

## Configuration & Platform Notes

### macOS / Linux (`python3`)

Copy `mcp/mcp_config.example.json` into your MCP client configuration (use an absolute path to `atelier_mcp.py` if your client does not launch from the repo root):

```json
{
  "mcpServers": {
    "atelier": {
      "command": "python3",
      "args": ["/absolute/path/to/atelier/mcp/atelier_mcp.py"],
      "env": {
        "PYTHONUTF8": "1",
        "PYTHONUNBUFFERED": "1"
      }
    }
  }
}
```

### Windows (`python` vs `python3` & Quoted Paths with Spaces)

On Windows, prefer `"command": "python"` (instead of `python3`, which can trigger the Microsoft Store stub) and keep absolute paths containing spaces as a single JSON string entry in `args` (or wrapped in double quotes when invoked from PowerShell/CMD):

```json
{
  "mcpServers": {
    "atelier": {
      "command": "python",
      "args": ["C:\\Users\\Your Name\\atelier\\mcp\\atelier_mcp.py"],
      "env": {
        "PYTHONUTF8": "1",
        "PYTHONUNBUFFERED": "1",
        "ATELIER_ROOT": "C:\\Users\\Your Name\\atelier"
      }
    }
  }
}
```

```powershell
# PowerShell / CMD manual check (note double quotes around paths with spaces)
$env:PYTHONUTF8="1"; $env:PYTHONUNBUFFERED="1"
python "C:\Users\Your Name\atelier\mcp\atelier_mcp.py" --stdio-smoke-test
```

### Environment Variables & Stdout Hygiene

- **`PYTHONUTF8=1`**: Forces UTF-8 I/O on Windows consoles so bilingual (`zh-TW` / `en`) JSON-RPC frames never fail on legacy code pages.
- **`PYTHONUNBUFFERED=1`**: Ensures compact single-line JSON-RPC responses flush immediately over stdio pipes.
- **`ATELIER_ROOT`**: Optional override pointing to the repository or unpacked `.mcpb` root containing `skills/atelier/` (defaults to `Path(__file__).resolve().parent.parent`).
- **Strict `stdout` Purity**: In stdio server mode, `atelier_mcp.py` binds the JSON-RPC writer before redirecting `sys.stdout = sys.stderr` and routes warnings/logs exclusively to `stderr`, guaranteeing zero stray non-JSON bytes on `stdout` and clean exit `0` on EOF.

---

## Local Verification & `.mcpb` Packaging

```bash
# In-process unit self-test (all modern + legacy methods, tools, resources, prompts, errors)
python3 mcp/atelier_mcp.py --self-test

# Subprocess 12-frame stdio smoke test (real stdin/stdout pipe & purity check)
python3 mcp/atelier_mcp.py --stdio-smoke-test

# Build deterministic zero-dependency atelier.mcpb and verify in an isolated temp directory
python3 scripts/build_mcpb.py --verify

# Verify server.json (Official MCP Registry io.github.bynanci/atelier) matches deterministic .mcpb SHA-256
python3 scripts/build_mcpb.py --check-server-json
```
