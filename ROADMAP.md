# `atelier` Roadmap

> Protect the quiet core: use AI to filter 99% of noise in the backstage, leaving the final 10% of lived human voice open.

This roadmap charts how `atelier` grows from a clean first-look skill into a trustworthy, bilingual, rights-first craft reference—without ever turning into a noisy 500-artist prompt dump.

---

## v0.2 — Provenance, Integrity & Deterministic Backstage *(Current PR)*

- [x] Replace generic API-doc and misattributed URLs in `references/canon.json` with verified, artwork-specific museum catalog permalinks and accession/catalog numbers (`rights.object_id`).
- [x] Correct catalog and historical details (Chen Cheng-po 1926 first vs. 1927 second version, Redon matte oil-on-cardboard medium, Munch 1893 `NG.M.01914`, Hammershøi 1906 Tate `N04509`, Bada Shanren *Birds in a Lotus Pond* c. 1690, Shitao *Landscapes of the Four Seasons*, Huang Gongwang 無用師卷, Cézanne Met `1994.420`).
- [x] Extend `schemas/artwork.schema.json` with `artist_years`, `emotion_group`, and 3–5 authentic mineral `palette` hex swatches per artwork (ready for Mode B).
- [x] Upgrade `scripts/validate_canon.py` to enforce schema completeness, provenance URL hygiene, cross-file ID synchronization (`canon-index.md` & `emotion-tensions.md`), `SKILL.md` frontmatter/path integrity, and `evals/spoken-prompts.jsonl` formatting.
- [x] Add `scripts/query_canon.py`, a zero-dependency backstage CLI hard-capped at 1–3 artworks with East–West interleaving and formatted museum citations.
- [x] Add GitHub Actions validation workflow (`.github/workflows/validate.yml`) and `.gitignore`.
- [x] Align `README.md`, `SKILL.md`, and `CONTRIBUTING.md` with actual repository layout and validation behavior.

---

## v0.3 — Packaging & Bilingual Ecosystem Compatibility

- **Dual Distribution Layout**: Package a native Antigravity plugin (`plugin.json` + `skills/atelier/` layout evaluation) alongside `npx skills add bynanci/atelier`, verified end-to-end so neither installation path breaks.
- **Full Bilingual Metadata (`zh-TW` & `en`)**: Mirror `historical_moment`, `emotional_tensions`, `visual_grammar`, `vts_entry_question`, and `anti_slop_note` in natural, non-machine-translated English and Traditional Chinese so global creators receive the same poetic restraint as Taiwanese Mandarin speakers.
- **Optional Link-Health Audit Script**: Add a non-blocking scheduled script (`--check-links`) to detect museum permalink rot or moved collection IDs without slowing down offline PR CI.

---

## v0.4 — Automated Eval Harness & Anti-Slop Regression Suite

- **Runnable Evaluation Runner**: Build a lightweight harness for `evals/spoken-prompts.jsonl` combining:
  - *Deterministic checks*: 1–3 artwork cap, zero banned slop keywords, valid public-domain credit line presence, hex swatch formatting for Mode B prompts.
  - *LLM-as-judge rubric*: warm non-preachy tone, VTS closing question that leaves the final 10% open, living-artist refusal + PD redirect.
- **Broader Spoken Prompt Coverage**: Add English everyday prompts, short voice-note transcripts, and multi-turn VTS follow-up evaluations where the user responds to the closing question.

---

## v0.5 — Thoughtful Canon Expansion ("Quiet Global Core")

Grow cautiously from **24 → ~36 works** *only* where a genuine emotional tension or visual-grammar gap exists—never for volume:

- **Underrepresented Women Masters (Global PD `death_year <= 1955`)**: e.g., Berthe Morisot, Mary Cassatt, Hilma af Klint, Uemura Shōen (上村松園), Guan Daosheng (管道昇).
- **Wider Global Traditions**: Korean Joseon *sansuhwa* (e.g., Jeong Seon 鄭敾), Persian/Islamic geometric light and calligraphy restraint, and additional East Asian pioneers strictly as their global PD windows clear (never lowering the `death_year <= 1955` gate).
- **Curatorial Pairing Notes**: Document quiet East–West diptychs (e.g., Tōhaku × Hammershøi on *Ma* and mist; Ma Yuan × Friedrich on solitary threshold) without imposing rigid formulas.

---

## v0.6 — Mode B Craft Translators & Optional Quiet Gallery

- **Medium-Specific Mode B Playbooks**: Concrete, anti-slop reference sheets under `references/techniques/` for:
  - Web UI CSS custom-property token sheets (`--surface`, `--ink`, `--hairline`, `--accent`) derived from `canon.json` mineral palettes.
  - Editorial typography pairing & generous vertical rhythm (`Ma`).
  - Photography natural-light diagrams (north-window diffusion vs. single-source chiaroscuro).
  - Prose rhythm guides (cutting corporate filler, protecting human voice).
- **Optional Zero-Tracker "Quiet Gallery" Viewer**: A static, single-page HTML reference browser driven by museum IIIF open-access manifests—zero bundled images, zero analytics, 100% artist/museum attribution intact.

---

## Non-Goals (Permanent Guardrails)

`atelier` intentionally refuses to become:

- **A 500-artist prompt dump** or keyword-soup generator.
- **A living-artist style cloner** or copyright-ambiguous dataset.
- **A gamified engagement product** (no streaks, badges, collection-completion counters, or pushy daily prompts).
- **A substitute for human therapy or personal voice**—AI holds the quiet lantern backstage; the final 10% always belongs to the person speaking.
