# atelier

> **Use the quietest contemporary AI to intercept 99% of unnecessary choices, leaving the final 10% of time-warmed, authentic human voice to life.**
>
> **用最安靜的當代 AI 技術，替人攔截 99% 的無謂選擇，只把帶著時間溫度與真實人味的最後 10% 留給生活。**

`atelier` is an open-source, **anti-AI-slop art history and spoken inner-expression Agent Skill**. Instead of dumping 500 style keywords (`8k, masterpiece, in the style of Van Gogh`) that flatten centuries of human craft into generic AI output, `atelier` teaches AI the **historical background, emotional tension, and transferable visual grammar** behind 24 curated East Asian and Western public-domain masterworks—so anyone can articulate their inner world through ordinary spoken words, and developers/creators can apply authentic Wabi-Sabi visual craft.

---

## Why `atelier` Exists

- **Counter Choice Overload (99% Backstage Filtering)**: Museums hold millions of artworks, and prompt libraries list hundreds of styles. `atelier` filters 99% in the backstage and surfaces **only 1–3 resonant works** per conversation.
- **Spoken Plain Language (VTS Listening)**: Grounded in **Visual Thinking Strategies (VTS)**, Feldman's criticism, Panofsky's iconology, and Wölfflin's visual pairs, anyone—with zero art-school background—can speak what they feel and discover how masters centuries ago wrestled with the same solitude, stillness, or ache.
- **East–West 50/50 Balance**: Places Northern Song landscapes (郭熙、范寬), Yuan dry-ink minimalism (倪瓚), Momoyama pine screens (長谷川等伯), and Taiwanese pioneer painting (陳澄波) on the exact same emotional spectrum as Vermeer, Rembrandt, Hammershøi, Friedrich, and Van Gogh.
- **100% Global Public-Domain & Rights-First**: Every core master in `references/canon.json` passed away more than 70 years ago (`death_year <= 1947`), verified by `scripts/validate_canon.py` for Taiwan (life + 50 yrs + permanent moral rights), EU/UK (life + 70 yrs), and US public domain.

---

## Two Ways to Use `atelier`

### Mode A — Spoken Inner Expression（用說的表達心中藝術）
Speak or write a raw feeling, memory, or fragment of your day:
> *"今天下班搭捷運看著窗外雨滴，覺得身邊好多人但心裡很安靜、有點空。"*

`atelier` listens without lecturing, filters 99% of the canon, surfaces **1–2 resonant works** (e.g., 馬遠《寒江獨釣圖》or 哈默肖伊室內靜謐系列), unpacks their **history × emotion × visual craft**, and closes with one gentle question so the final 10% belongs to your own voice.

### Mode B — Anti-AI-Slop Visual Direction（開發與創作美學指導）
Ask `atelier` to translate an emotional temperature or masterwork into concrete visual grammar for web UI, editorial layouts, photography, or illustration:
> *"我想做一個讓人看了會慢下來的個人日記網頁，不要紫藍漸層 AI 味，幫我從長谷川等伯與維梅爾萃取光線、留白與色票規則。"*

---

## Installation

### Agent Skills CLI (Claude Code, Cursor, Gemini CLI, etc.)
```bash
npx skills add bynanci/atelier
```

### Google Antigravity
```bash
agy plugin install https://github.com/bynanci/atelier
```

### Manual / Local Use
Copy `SKILL.md` and the `references/` folder into your agent's skills directory (e.g., `.agents/skills/atelier/` or `~/.claude/skills/atelier/`).

---

## Repository Structure

```text
atelier/
├── README.md                          # Manifesto, modes & installation
├── CONTRIBUTING.md                    # Curation standards & PR checklist
├── LICENSE                            # Dual license: MIT + CC BY 4.0
├── SKILL.md                           # Thin curatorial router (Tier 1 & 2)
├── references/
│   ├── canon-index.md                 # Human & LLM fast-scan table of 24 masters
│   ├── canon.json                     # Machine-validated structured canon dataset
│   ├── anti-slop-doctrine.md          # Banned keyword soup & pre-flight rules
│   ├── rights-and-citations.md        # Default-deny PD rules & museum credit lines
│   ├── emotions/
│   │   └── emotion-tensions.md        # 6 spoken emotional tensions -> 1-3 works
│   └── techniques/
│       └── visual-grammar.md          # 5 transferable visual dimensions + CSS/photo guides
├── schemas/
│   └── artwork.schema.json            # JSON Schema for artwork entries
├── scripts/
│   └── validate_canon.py              # Zero-dependency CI validator (PD, balance, anti-slop)
└── evals/
    └── spoken-prompts.jsonl           # 10 everyday spoken prompts for quality evaluation
```

---

## Validate Locally

Zero external Python dependencies required (Python 3.10+ stdlib only):

```bash
python3 scripts/validate_canon.py
```

The validator checks:
1. Schema completeness for every artwork in `references/canon.json`
2. Strict global public-domain cutoff (`death_year <= 1955`) and verified museum collection attribution
3. East Asian / Western 50/50 balance (enforces 40%–60% range)
4. Zero banned AI-slop keywords across `SKILL.md` and `references/`

---

## Dual License

- **Code, `SKILL.md`, schemas, and validation scripts**: [MIT License](./LICENSE)
- **Curated art-history essays and metadata in `references/`**: [CC BY 4.0](./LICENSE) (aligned with National Palace Museum Taiwan, Art Institute of Chicago, and Japan ColBase open-data terms, while respecting moral rights / attribution under Taiwan Copyright Act Art. 18 & 43).
