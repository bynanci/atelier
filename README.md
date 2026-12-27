# atelier

> **Use the quietest contemporary AI to intercept 99% of unnecessary choices, leaving the final 10% of time-warmed, authentic human voice to life.**
>
> **用最安靜的當代 AI 技術，替人攔截 99% 的無謂選擇，只把帶著時間溫度與真實人味的最後 10% 留給生活。**

`atelier` is an open-source, **anti-AI-slop art history and spoken inner-expression Agent Skill & Plugin**. Instead of dumping 500 style keywords (`8k, masterpiece, in the style of Van Gogh`) that flatten centuries of human craft into generic AI output, `atelier` teaches AI the **historical background, emotional tension, and transferable visual grammar** behind **30 curated bilingual (`zh-TW` & `en`) East Asian and Western public-domain masters**—so anyone can articulate their inner world through ordinary spoken words, and developers/creators can apply authentic Wabi-Sabi visual craft.

---

## Why `atelier` Exists

- **Counter Choice Overload (99% Backstage Filtering)**: Museums hold millions of artworks, and prompt libraries list hundreds of styles. `atelier` filters 99% in the backstage and surfaces **only 1–3 resonant works** per conversation.
- **Spoken Plain Language (VTS Listening)**: Grounded in **Visual Thinking Strategies (VTS)**, Feldman's criticism, Panofsky's iconology, and Wölfflin's visual pairs, anyone—with zero art-school background—can speak what they feel and discover how masters centuries ago wrestled with the same solitude, stillness, or ache.
- **East–West 50/50 Balance (15 / 15)**: Places Northern Song landscapes (郭熙、范寬), Yuan bamboo and dry-ink minimalism (管道昇、倪瓚), Joseon true-view granite peaks (鄭敾), Momoyama pine screens (長谷川等伯), modern Japanese Nihonga (上村松園), and Taiwanese pioneer painting (陳澄波) alongside Vermeer, Rembrandt, Morisot, Hammershøi, Kollwitz, Hilma af Klint, and Van Gogh.
- **100% Global Public-Domain & Rights-First**: Every core master in `skills/atelier/references/canon.json` passed away in or before 1949 (`death_year <= 1949`), verified by `scripts/validate_canon.py` for Taiwan (life + 50 yrs + permanent moral rights), EU/UK (life + 70 yrs), and US public domain.

---

## Two Ways to Use `atelier`

### Mode A — Spoken Inner Expression（用說的表達心中藝術）
Speak or write a raw feeling, memory, or fragment of your day (in Traditional Chinese or English):
> *"今天下班搭捷運看著窗外雨滴，覺得身邊好多人但心裡很安靜、有點空。"*

`atelier` listens without lecturing, filters 99% of the canon, surfaces **1–2 resonant works** (e.g., 馬遠《寒江獨釣圖》or 哈默肖伊《室內，地板上的陽光》), unpacks their **history × emotion × visual craft**, and closes with one gentle question so the final 10% belongs to your own voice.

### Mode B — Anti-AI-Slop Visual Direction（開發與創作美學指導）
Ask `atelier` to translate an emotional temperature or masterwork into concrete CSS tokens, editorial rhythm, natural-light photography setup, or prose craft:
> *"I'm building a quiet personal journal website—no purple-blue AI gradients. Extract layout, light, and CSS hex tokens inspired by Hasegawa Tōhaku and Hammershøi."*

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
Copy `skills/atelier/` into your agent's skills directory (e.g., `.agents/skills/atelier/` or `~/.claude/skills/atelier/`).

---

## Repository Structure

```text
atelier/
├── .claude-plugin/plugin.json         # Claude Code plugin manifest
├── plugin.json                        # Native Google Antigravity plugin manifest
├── .github/workflows/
│   ├── validate.yml                   # CI gate: canon, bilingual schema, evals & CLI smoke tests
│   └── link-health.yml                # Weekly non-blocking museum permalink audit
├── skills/atelier/
│   ├── SKILL.md                       # Thin curatorial router (Tier 1 & 2)
│   ├── references/
│   │   ├── canon-index.md             # Fast-scan table of 30 masters (15 EA / 15 W)
│   │   ├── canon.json                 # Bilingual (zh-TW & en) dataset with mineral palettes & permalinks
│   │   ├── curatorial-pairings.md     # 6 quiet East–West diptych pairings
│   │   ├── anti-slop-doctrine.md      # Banned keyword soup & pre-flight rules
│   │   ├── rights-and-citations.md    # Default-deny PD rules & museum credit lines
│   │   ├── emotions/
│   │   │   └── emotion-tensions.md    # 6 bilingual spoken emotional tensions -> 1-3 works
│   │   └── techniques/
│   │       ├── visual-grammar.md      # 5 transferable visual dimensions
│   │       ├── css-tokens-and-editorial.md # Mode B CSS custom properties, Fukinsei grids & type
│   │       └── photography-and-prose.md    # Mode B natural light setups & prose rhythm
│   └── scripts/
│       └── query_canon.py             # Deterministic backstage filter (--lang, --format css, cap 1-3)
├── gallery/
│   ├── index.html                     # Zero-tracker, offline-capable Quiet Gallery viewer
│   └── canon-data.js                  # Generated from canon.json via scripts/sync_gallery_data.py
├── schemas/
│   └── artwork.schema.json            # JSON Schema for bilingual artwork entries
├── scripts/
│   ├── validate_canon.py              # Zero-dependency full-repo CI validator
│   ├── run_evals.py                   # Deterministic eval runner + LLM-as-judge exporter
│   ├── check_links.py                 # Optional museum permalink health auditor
│   └── sync_gallery_data.py           # Syncs gallery/canon-data.js from canon.json
├── evals/
│   ├── spoken-prompts.jsonl           # 18 bilingual, voice-note & multi-turn VTS prompts
│   └── fixtures/sample-responses.jsonl # Golden & negative-control self-test fixtures
├── README.md
├── ROADMAP.md                         # v0.2 → v0.6 shipped + v1.0 horizon & non-goals
├── CONTRIBUTING.md
└── LICENSE                            # Dual license: MIT + CC BY 4.0
```

---

## Backstage Helper, Gallery, Evals & Local Validation

Zero external Python dependencies required (Python 3.10+ stdlib only):

```bash
# Filter 1–2 balanced East/West works in English
python3 skills/atelier/scripts/query_canon.py --emotion stillness_ma --limit 2 --lang en

# Export luminance-sorted Mode B CSS custom properties
python3 skills/atelier/scripts/query_canon.py --id tohaku-pine-trees-1595 --format css

# Search across both zh-TW and en fields
python3 skills/atelier/scripts/query_canon.py --search "bamboo" --lang both

# Validate canon, plugin manifests, bilingual schema, cross-refs, gallery sync, SKILL.md & evals
python3 scripts/validate_canon.py

# Self-test deterministic evaluation checks against golden & negative-control fixtures
python3 scripts/run_evals.py --self-test

# Export LLM-as-judge rubric prompts for subjective tone/Ma checks
python3 scripts/run_evals.py --export-judge-prompts /tmp/atelier-judge.jsonl

# Audit museum catalog permalinks (non-blocking by default)
python3 scripts/check_links.py

# Regenerate offline gallery data after editing canon.json
python3 scripts/sync_gallery_data.py
```

Open `gallery/index.html` directly in any browser for the **Quiet Gallery**—zero trackers, zero external CDNs, zero bundled copyrighted images, with bilingual toggle, Quiet Mode (1–3 works), and one-click CSS variable copy.

---

## Roadmap

See [ROADMAP.md](./ROADMAP.md) for shipped milestones (**v0.2 → v0.6**), the **v1.0** horizon, and permanent non-goals.

---

## Dual License

- **Code, `SKILL.md`, schemas, gallery UI, and scripts**: [MIT License](./LICENSE)
- **Curated art-history essays and metadata in `skills/atelier/references/`**: [CC BY 4.0](./LICENSE) (aligned with National Palace Museum Taiwan, Art Institute of Chicago, and Japan ColBase open-data terms, while respecting moral rights / attribution under Taiwan Copyright Act Art. 18 & 43).
