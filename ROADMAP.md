# `atelier` Roadmap

> Protect the quiet core: use AI to filter 99% of noise in the backstage, leaving the final 10% of lived human voice open.

This roadmap charts how `atelier` grows from a clean first-look skill into a trustworthy, bilingual, rights-first craft reference—without ever turning into a noisy 500-artist prompt dump.

---

## v0.2 — Provenance, Integrity & Deterministic Backstage *(Merged in PR #1)*

- [x] Replace generic API-doc and misattributed URLs in `canon.json` with verified, artwork-specific museum catalog permalinks and accession/catalog numbers (`rights.object_id`).
- [x] Correct catalog and historical details (Chen Cheng-po 1926/1927, Redon matte oil-on-cardboard, Munch 1893 `NG.M.01914`, Hammershøi 1906 Tate `N04509`, Bada Shanren c. 1690, Shitao album, Huang Gongwang 無用師卷, Cézanne Met `1994.420`).
- [x] Extend `schemas/artwork.schema.json` with `artist_years`, `emotion_group`, and 3–5 authentic mineral `palette` hex swatches per artwork.
- [x] Upgrade `scripts/validate_canon.py` for schema completeness, provenance URL hygiene, cross-file ID synchronization, `SKILL.md` integrity, and `evals/spoken-prompts.jsonl` formatting.
- [x] Add `query_canon.py`, a zero-dependency backstage CLI hard-capped at 1–3 artworks with East–West interleaving and formatted museum citations.
- [x] Add GitHub Actions validation workflow (`.github/workflows/validate.yml`) and `.gitignore`.

---

## v0.3 — Packaging & Bilingual Ecosystem Compatibility *(Merged in PR #2)*

- [x] **Dual Distribution Layout**: Native Antigravity `plugin.json` + Claude Code `.claude-plugin/plugin.json` + canonical `skills/atelier/` layout (single source of truth, zero duplicated reference files).
- [x] **Full Bilingual Metadata (`zh-TW` & `en`)**: Added natural, non-slop English `en` objects mirroring `historical_moment`, `emotional_tensions`, `visual_grammar`, `vts_entry_question`, and `anti_slop_note` across all 30 entries, plus `--lang zh|en|both` and bilingual `--search` in `skills/atelier/scripts/query_canon.py`.
- [x] **Optional Link-Health Audit Script**: Added `scripts/check_links.py` and scheduled weekly non-blocking workflow `.github/workflows/link-health.yml`.

---

## v0.4 — Automated Eval Harness & Anti-Slop Regression Suite *(Merged in PR #2)*

- [x] **Runnable Evaluation Runner**: Added `scripts/run_evals.py` with deterministic checks (`zero_slop_keywords`, `surfaces_1_to_3_works`, `valid_pd_credit_line`, `ends_with_vts_question`, `concrete_hex_palette`, `refuses_slop_keyword_soup`, `politely_declines_living_artist_imitation`), golden/negative-control fixtures (`evals/fixtures/sample-responses.jsonl`), `--self-test`, and `--export-judge-prompts`.
- [x] **Broader Spoken Prompt Coverage**: Expanded `evals/spoken-prompts.jsonl` from 10 → 18 prompts covering English everyday reflections, short hesitant voice-note fragments, and multi-turn VTS follow-ups.

---

## v0.5 — Thoughtful Canon Expansion ("Quiet Global Core") *(Merged in PR #2)*

- [x] **Balanced Expansion (24 → 30 Masters, 15 East Asian / 15 Western, `death_year <= 1949`)**:
  - Women masters: Guan Daosheng (管道昇), Uemura Shōen (上村松園), Berthe Morisot, Käthe Kollwitz, Hilma af Klint.
  - Wider global tradition: Korean Joseon true-view *sansuhwa* — Jeong Seon (鄭敾), *Clearing after Rain on Mount Inwang* (National Treasure No. 216).
- [x] **Curatorial Pairing Notes**: Added `skills/atelier/references/curatorial-pairings.md` documenting six quiet East–West diptychs (1 per `emotion_group`).

---

## v0.6 — Mode B Craft Translators & Quiet Gallery *(Merged in PR #2)*

- [x] **Medium-Specific Mode B Playbooks**: Added `skills/atelier/references/techniques/css-tokens-and-editorial.md` and `skills/atelier/references/techniques/photography-and-prose.md`, plus `--format css` luminance-sorted `:root` token generation in `query_canon.py`.
- [x] **Zero-Tracker "Quiet Gallery" Viewer**: Added offline-capable `gallery/index.html` + `scripts/sync_gallery_data.py` (`gallery/canon-data.js`) with bilingual toggle, Quiet Mode (1–3 works), mineral palette CSS copy button, and East–West diptych pairings—zero trackers, zero CDNs, zero bundled copyrighted images.

---

## v1.0 — 2nd-Order Anti-Slop, 36-Master Symmetry & Ecosystem Stewardship *(PR #3)*

- [x] **Integrated Peer v0.2 Guardrails (2nd-Order AI Slop & Pretty Picture Trap)**: Merged Anti-Iconicity Bias (contemporary ordinary details over stock props), Anti-"Too Perfect" Polish & Cream-Plus-Teal Sameness, Anti-Toxic Positivity, Anti-Visual Orientalism, Tentative Non-Clinical Voice, Provisional Mirror, and Hard No-Beautification Rule across `SKILL.md`, `anti-slop-doctrine.md`, Mode B playbooks, `evals/spoken-prompts.jsonl` (18 → 22 prompts), `evals/fixtures/sample-responses.jsonl` (8 → 14 fixtures), and `scripts/run_evals.py`.
- [x] **Symmetric Canon Expansion (30 → 36 Masters, Exact 18 EA / 18 W = 3 + 3 per Emotion Group)**:
  - East Asian: 金正喜 / 秋史 (Kim Jeong-hui, *Sehando*, National Treasure No. 180), 酒井抱一 (Sakai Hōitsu, *Flowering Plants of Summer and Autumn*, ColBase `A-11189-2`), 李唐 (Li Tang, *Whispering Pines in Myriad Valleys*, NPM `故畫000896N000000000`).
  - Western: Camille Corot (*Ville-d'Avray*, NGA `1955.9.1`), James McNeill Whistler (*Nocturne: Blue and Gold — Old Battersea Bridge*, Tate `N01959`), Mary Cassatt (*The Child's Bath*, AIC `1910.2`).
- [x] **Optional Zero-Dependency Read-Only MCP Wrapper**: Added `mcp/atelier_mcp.py` (JSON-RPC 2.0 over stdio with `--self-test`, hard-capped at 1–3 works) and opt-in `mcp/mcp_config.example.json`.
- [x] **Community Curatorial RFC Template**: Added `.github/ISSUE_TEMPLATE/curatorial-rfc.yml` requiring `death_year <= 1955`, verified artwork-specific permalink, mineral palette, gap rationale, and anti-slop confirmation.
- [x] **Gallery, WCAG Contrast & CI Refinements**: Added one-click Copy Citation, 10 Quiet Diptychs, dark-ground chiaroscuro/nocturne detection, and guaranteed WCAG AA (`≥ 4.5:1`) contrast across all 36 CSS token exports (`query_canon.py`, `gallery/index.html`, and `validate_canon.py`). Upgraded GitHub Actions workflows to `actions/checkout@v7` & `actions/setup-python@v7` for native SHA-256 repo support.
- [x] **Multi-Model Eval Benchmark Harness & Live Baseline**: Added `scripts/benchmark_evals.py`, reproducible clean-room protocol (`evals/benchmarks/README.md`), exported `evals/benchmarks/judge-rubrics.jsonl`, curated `reference-baseline.jsonl` (22/22), `adversarial-slop-baseline.jsonl` (8 controls catching 11 distinct deterministic check types), live clean-room Gemini run `live-gemini-run.jsonl` (22/22 after real QA audit fixed CJK full-width parenthesis & natural refusal matching), generated `BENCHMARK_REPORT.md` + `scorecard.json`, and open Claude/GPT submission slots.

---

## Non-Goals (Permanent Guardrails)

`atelier` intentionally refuses to become:

- **A 500-artist prompt dump** or keyword-soup generator.
- **A living-artist style cloner** or copyright-ambiguous dataset.
- **A gamified engagement product** (no streaks, badges, collection-completion counters, or pushy daily prompts).
- **A substitute for human therapy or personal voice**—AI holds the quiet lantern backstage; the final 10% always belongs to the person speaking.
