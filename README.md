# atelier

> **Use the quietest contemporary AI to intercept 99% of unnecessary choices, leaving the final 10% of time-warmed, authentic human voice to life.**
>
> **用最安靜的當代 AI 技術，替人攔截 99% 的無謂選擇，只把帶著時間溫度與真實人味的最後 10% 留給生活。**

`atelier` is an open-source, **anti-AI-slop art history and spoken inner-expression Agent Skill & Plugin (v1.4)**. Instead of dumping 500 style keywords (`8k, masterpiece, in the style of Van Gogh`) that flatten centuries of human craft into generic AI output, `atelier` teaches AI the **historical background, artist thinking and studio philosophy, emotional tension, and transferable visual grammar** behind **48 curated bilingual (`zh-TW` & `en`) East Asian and Western public-domain masters**—balanced at **exact 4 East Asian + 4 Western masters inside every one of the 6 emotion groups**—while guarding against **2nd-order AI slop** (literal stock props, exhibition-grade over-polish, cream-plus-teal sameness, toxic positivity, visual orientalism) and the **Pretty Picture Trap** (Hard No-Beautification & tentative voice).

---

## Why `atelier` Exists

- **Counter Choice Overload (99% Backstage Filtering)**: Museums hold millions of artworks, and prompt libraries list hundreds of styles. `atelier` filters 99% in the backstage and surfaces **only 1–3 resonant works** per conversation.
- **Spoken Plain Language & Tentative Voice (VTS Listening)**: Grounded in **Visual Thinking Strategies (VTS)**, Feldman's criticism, Panofsky's iconology, and Wölfflin's visual pairs—always using tentative, non-clinical phrasing (*"也許" / "perhaps"*) rather than diagnosing the speaker or washing raw moods into toxic positivity.
- **Defeat Both 1st-Order & 2nd-Order AI Slop**: Blocks hollow keyword soup (`8k`, `masterpiece`, purple-blue SaaS gradients) **and** guards against stock props (misty pier traveler, chipped ceramic bowl, ancient robes, red-lantern alleys), over-polish, and sterile *cream-plus-teal* repetition.
- **Preserve Human Agency (Pretty Picture Trap & No-Beautification)**: Generated images are framed only as rough, negotiable drafts; user-uploaded photos, sketches, and crooked handwriting are locked untouched without smoothing or beautifying.
- **East–West Exact Symmetry (24 / 24 — 4 + 4 per Emotion Group) & Artist Thinking**: Places Northern/Southern Song masters (范寬、郭熙、李唐、米友仁、馬遠、梁楷), Yuan–Qing literati thinkers (管道昇、黃公望、倪瓚、沈周、徐渭、八大山人、石濤), Joseon true-view & exile masters (鄭敾、金正喜), Japanese Zen/Rinpa/Nihonga innovators (雪舟、長谷川等伯、酒井抱一、北齋、廣重、菱田春草、上村松園), and Taiwanese pioneers (陳澄波、黃土水) alongside Fra Angelico, Bruegel, Caravaggio, La Tour, Vermeer, Rembrandt, Chardin, Friedrich, Turner, Millet, Corot, Morisot, Whistler, Van Gogh, Redon, Cassatt, Munch, Cézanne, Gwen John, Hammershøi, Monet, Paula Modersohn-Becker, Kollwitz, and Hilma af Klint—each paired with structured bilingual `artist_thinking` (core philosophy, primary voice/treatise, studio habit).
- **100% Global Public-Domain & Rights-First**: Every core master in `skills/atelier/references/canon.json` passed away in or before 1949 (`death_year <= 1949`), verified by `scripts/validate_canon.py` for Taiwan (life + 50 yrs + permanent moral rights), EU/UK (life + 70 yrs), and US public domain.

---

## Two Ways to Use `atelier`

### Mode A — Spoken Inner Expression（用說的表達心中藝術）
Speak or write a raw feeling, memory, or fragment of your day (in Traditional Chinese or English):
> *"今天被開會搞到很煩又很累，拜託不要跟我講正能量療癒的話，也不要叫我往好處想。"*

`atelier` receives your exact emotional temperature without lecturing or sweetening, filters 99% of the canon, surfaces **1–2 resonant works** (e.g., 金正喜《歲寒圖》or 柯勒惠支《自畫像》), unpacks their **history & artist thinking × emotion × visual craft**, and closes with one gentle VTS question so the final 10% belongs to your own voice.

### Mode B — Anti-AI-Slop Visual Direction（開發與創作美學指導）
Ask `atelier` to translate an emotional temperature (including stark, nocturnal, cool-fluorescent, or austere moods—not only warm beige) into concrete CSS / W3C DTCG `2025.10` OKLCH / Tailwind v4 `@theme` tokens (with WCAG AA normative + APCA `|Lc|` informational contrast), editorial rhythm, natural-light photography setup, or prose craft:
> *"Give me an austere, sleepless late-night editorial UI palette in CSS hex tokens—no warm beige or cream-plus-teal Wabi-Sabi sameness."*

---

## Installation

### Google Antigravity Plugin
```bash
agy plugin install https://github.com/bynanci/atelier
```

### Agent Skills CLI (Claude Code, Cursor, Gemini CLI, etc.)
```bash
npx skills add bynanci/atelier
```

### Manual / Local Use
Copy `skills/atelier/` into your agent's skills directory (e.g., `.agents/skills/atelier/` or `~/.claude/skills/atelier/`). Works directly even in **no-shell cloud sandboxes** via the built-in Direct-Read Backstage fallback in `skills/atelier/SKILL.md`.

### Optional Read-Only MCP Server, `.mcpb` Bundle & Official MCP Registry
- **One-Click `.mcpb` Bundle (Zero External Dependencies)**: Download `atelier.mcpb` from GitHub Releases (or build locally with `python3 scripts/build_mcpb.py --verify`) and open it in any `.mcpb`-compatible desktop MCP client (pure Python 3.10+ stdlib, no `pydantic` or compiled wheels required).
- **Official MCP Registry**: Published under `io.github.bynanci/atelier` (`server.json`, `2025-12-11` schema) via GitHub Actions OIDC + Sigstore-verified `mcp-publisher`.
- **Manual JSON-RPC stdio Config**: Copy `mcp/mcp_config.example.json` (which sets `PYTHONUTF8=1` and `PYTHONUNBUFFERED=1`) into your MCP configuration—see [`mcp/README.md`](./mcp/README.md) for full details. The server supports dual-era **MCP `2026-07-28` (`server/discover`, `ttlMs`/`cacheScope`) + legacy `initialize`**, exposing **4 read-only tools** (hard-capped at 1–3 works; Tools-only clients remain fully supported), **7 static `atelier://` Resources** (including `atelier://canon/thinking` and `atelier://techniques/tactility`) **+ 5 RFC 6570 Resource Templates** (including `atelier://artwork/{id}/tokens.dtcg.json` and `atelier://artwork/{id}/tactility.json`), and **3 slash-command Prompts**, with optional `ATELIER_ROOT` path override.
- **Windows users**: Use `"command": "python"` (instead of `python3`) and always wrap paths containing spaces in quotes—e.g., `"args": ["C:\\Users\\Your Name\\atelier\\mcp\\atelier_mcp.py"]` (or `"C:\Users\Your Name\atelier\mcp\atelier_mcp.py"` in PowerShell/CMD).

---

## Repository Structure

```text
atelier/
├── .claude-plugin/plugin.json         # Claude Code plugin manifest (v1.4.0)
├── plugin.json                        # Native Google Antigravity plugin manifest
├── server.json                        # Official MCP Registry manifest (io.github.bynanci/atelier)
├── .github/
│   ├── ISSUE_TEMPLATE/
│   │   └── curatorial-rfc.yml         # Community RFC template for proposing PD works
│   └── workflows/
│       ├── validate.yml               # Core 0-dep CI gate: canon, tactility algos, OKLCH/APCA/DTCG/IIIF, evals & .mcpb
│       ├── validate-skill-spec.yml    # Isolated official skills-ref validate CI check (pinned commit SHA)
│       ├── publish-mcp.yml            # Tag-triggered .mcpb release + Sigstore-verified OIDC MCP Registry publish
│       └── link-health.yml            # Weekly non-blocking museum permalink, Met API & IIIF CORS/CORP audit
├── mcp/
│   ├── atelier_mcp.py                 # Optional zero-dependency read-only dual-era stdio MCP server (2026-07-28 + legacy)
│   ├── mcp_config.example.json        # Opt-in MCP configuration example (PYTHONUTF8 & PYTHONUNBUFFERED)
│   └── README.md                      # MCP protocol, .mcpb bundle, Resources/Prompts, ATELIER_ROOT & Windows guide
├── skills/atelier/
│   ├── SKILL.md                       # Thin curatorial router (v1.4 portable frontmatter + No-Shell fallback)
│   ├── references/
│   │   ├── canon-index.md             # Fast-scan table of 48 masters (24 EA / 24 W; 4+4 per group)
│   │   ├── artists-and-thinking.md    # Intellectual lineages, philosophies, treatises & studio habits (48 masters)
│   │   ├── canon.json                 # Bilingual dataset with artist_thinking, physical_medium, palettes & IIIF
│   │   ├── curatorial-pairings.md     # 16 quiet East–West diptych pairings across all 6 emotion groups
│   │   ├── anti-slop-doctrine.md      # 1st- & 2nd-order anti-slop, anti-photorealism tactility & No-Beautification
│   │   ├── rights-and-citations.md    # Default-deny PD rules, opt-in IIIF allowlist & museum credit lines
│   │   ├── emotions/
│   │   │   └── emotion-tensions.md    # 6 bilingual spoken emotional tensions -> 4 EA + 4 W each
│   │   └── techniques/
│   │       ├── visual-grammar.md             # 5 transferable visual dimensions + unvarnished friction
│   │       ├── physical-media-and-tactility.md # 4-layer painting methodology & 5 procedural tactility algorithms
│   │       ├── css-tokens-and-editorial.md   # Mode B CSS/OKLCH/DTCG/Tailwind v4 tokens & dual WCAG/APCA contrast
│   │       └── photography-and-prose.md      # Mode B natural light, unpolished reality & tentative prose
│   └── scripts/
│       ├── query_canon.py             # Deterministic backstage filter (--lang, --search, --format css|dtcg|tailwind)
│       └── tactile_paint.py           # Zero-dep painting tactility engine (spectral Kubelka-Munk, capillary, feibai, impasto)
├── gallery/
│   ├── index.html                     # Zero-tracker Quiet Gallery (artist thinking + offline tactile canvas + tokens + IIIF)
│   └── canon-data.js                  # Generated from canon.json via scripts/sync_gallery_data.py
├── schemas/
│   └── artwork.schema.json            # JSON Schema for bilingual artwork entries, artist_thinking, physical_medium & IIIF
├── scripts/
│   ├── validate_canon.py              # Zero-dependency full-repo CI validator (incl. OKLCH/APCA/IIIF & 4-file parity)
│   ├── build_mcpb.py                  # Zero-dependency deterministic .mcpb packager & isolated verifier
│   ├── sync_evals_json.py             # Syncs agentskills.io evals/evals.json from spoken-prompts.jsonl
│   ├── run_evals.py                   # Deterministic eval runner (incl. 2nd-order checks) + judge exporter
│   ├── benchmark_evals.py             # Multi-model benchmark comparison report & scorecard generator
│   ├── check_links.py                 # Optional museum permalink, Met API v1.1 & IIIF CORS/CORP auditor
│   └── sync_gallery_data.py           # Syncs gallery/canon-data.js from canon.json
├── evals/
│   ├── spoken-prompts.jsonl           # 22 bilingual, voice-note, multi-turn & 2nd-order guardrail prompts (canonical)
│   ├── evals.json                     # Standardized agentskills.io eval suite (synced from spoken-prompts.jsonl)
│   ├── fixtures/sample-responses.jsonl # 14 golden & negative-control self-test fixtures
│   └── benchmarks/                    # Reference, live Gemini, adversarial control, judge rubrics & report
├── README.md
├── ROADMAP.md                         # v0.2 → v1.4 shipped + v1.5–v2.0 blueprint & non-goals
├── CONTRIBUTING.md
└── LICENSE                            # Dual license: MIT + CC BY 4.0
```

---

## Backstage Helper, MCP Server, `.mcpb`, Gallery, Evals & Local Validation

Zero external Python dependencies required (Python 3.10+ stdlib only):

```bash
# Filter 1–3 balanced East/West works in bilingual mode
python3 skills/atelier/scripts/query_canon.py --emotion solitude_distance --limit 3 --lang both

# Export Mode B mineral palette tokens (CSS + APCA Lc, W3C DTCG 2025.10 OKLCH, SDv4 hex compat, Tailwind v4)
python3 skills/atelier/scripts/query_canon.py --id whistler-nocturne-battersea-1872 --format css
python3 skills/atelier/scripts/query_canon.py --id whistler-nocturne-battersea-1872 --format dtcg
python3 skills/atelier/scripts/query_canon.py --id whistler-nocturne-battersea-1872 --format dtcg --dtcg-compat hex
python3 skills/atelier/scripts/query_canon.py --id caravaggio-calling-st-matthew-1600 --format tailwind

# Validate canon, OKLCH/APCA/DTCG/Tailwind, opt-in IIIF allowlist, manifests, server.json, evals.json & 4-file parity
python3 scripts/validate_canon.py

# Build & verify deterministic zero-dependency .mcpb bundle in an isolated temp directory
python3 scripts/build_mcpb.py --verify
python3 scripts/build_mcpb.py --check-server-json

# Sync & verify standardized agentskills.io evals/evals.json
python3 scripts/sync_evals_json.py --check

# Self-test deterministic evaluation checks (1st- & 2nd-order) against 14 fixtures
python3 scripts/run_evals.py --self-test

# Self-test multi-model benchmark harness (reference 22/22, live Gemini 22/22, adversarial controls)
python3 scripts/benchmark_evals.py --self-test

# Self-test optional read-only stdio MCP server (in-process & 12-frame subprocess stdio purity)
python3 mcp/atelier_mcp.py --self-test
python3 mcp/atelier_mcp.py --stdio-smoke-test

# Export LLM-as-judge rubric prompts for subjective tone/Ma/2nd-order checks
python3 scripts/run_evals.py --export-judge-prompts evals/benchmarks/judge-rubrics.jsonl

# Audit museum catalog permalinks & optional IIIF CORS/CORP headers (non-blocking by default)
python3 scripts/check_links.py --verify-met-api
python3 scripts/check_links.py --check-iiif-cors

# Regenerate offline gallery data after editing canon.json
python3 scripts/sync_gallery_data.py
```

Open `gallery/index.html` directly in any browser for the **Quiet Gallery**—zero trackers, zero external CDNs, zero bundled copyrighted images, **0 network requests by default**, with bilingual toggle, Quiet Mode (1–3 works), East–West diptych pairings, one-click CSS / Tailwind v4 / DTCG `2025.10` token & museum citation copy, and opt-in click-to-load `no-referrer` museum brushstroke detail crops for verified open-access IIIF works.

---

## Proposing a Work (Curatorial RFC)

Use the [Curatorial RFC issue template](./.github/ISSUE_TEMPLATE/curatorial-rfc.yml) before opening a canon-expansion PR. We protect a small, deep, balanced core over volume.

---

## Dual License

- **Code, `SKILL.md`, schemas, MCP server, gallery UI, and scripts**: [MIT License](./LICENSE)
- **Curated art-history essays and metadata in `skills/atelier/references/`**: [CC BY 4.0](./LICENSE) (aligned with National Palace Museum Taiwan, Art Institute of Chicago, National Gallery of Art Washington, and Japan ColBase open-data terms, while respecting moral rights / attribution under Taiwan Copyright Act Art. 18 & 43).
