# `atelier` Roadmap

> Protect the quiet core: use AI to filter 99% of noise in the backstage, leaving the final 10% of lived human voice open.

The [v4.0.0 guide](docs/releases/v4.0.0.md) links the new experiments, paired lessons, notebooks and physical-size tests. Independent human and device checks are still open.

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
- [x] **Zero-Tracker "Quiet Gallery" Viewer**: Added offline-capable `gallery/collection.html` + `scripts/sync_gallery_data.py` (`gallery/canon-data.js`) with bilingual toggle, Quiet Mode (1–3 works), mineral palette CSS copy button, and East–West diptych pairings—zero trackers, zero CDNs, zero bundled copyrighted images.

---

## v1.0 — 2nd-Order Anti-Slop, 36-Master Symmetry & Ecosystem Stewardship *(PR #3)*

- [x] **Integrated Peer v0.2 Guardrails (2nd-Order AI Slop & Pretty Picture Trap)**: Merged Anti-Iconicity Bias (contemporary ordinary details over stock props), Anti-"Too Perfect" Polish & Cream-Plus-Teal Sameness, Anti-Toxic Positivity, Anti-Visual Orientalism, Tentative Non-Clinical Voice, Provisional Mirror, and Hard No-Beautification Rule across `SKILL.md`, `anti-slop-doctrine.md`, Mode B playbooks, `evals/spoken-prompts.jsonl` (18 → 22 prompts), `evals/fixtures/sample-responses.jsonl` (8 → 14 fixtures), and `scripts/run_evals.py`.
- [x] **Symmetric Canon Expansion (30 → 36 Masters, Exact 18 EA / 18 W = 3 + 3 per Emotion Group)**:
  - East Asian: 金正喜 / 秋史 (Kim Jeong-hui, *Sehando*, National Treasure No. 180), 酒井抱一 (Sakai Hōitsu, *Flowering Plants of Summer and Autumn*, ColBase `A-11189-2`), 李唐 (Li Tang, *Whispering Pines in Myriad Valleys*, NPM `故畫000896N000000000`).
  - Western: Camille Corot (*Ville-d'Avray*, NGA `1955.9.1`), James McNeill Whistler (*Nocturne: Blue and Gold — Old Battersea Bridge*, Tate `N01959`), Mary Cassatt (*The Child's Bath*, AIC `1910.2`).
- [x] **Optional Zero-Dependency Read-Only MCP Wrapper**: Added `mcp/atelier_mcp.py` (JSON-RPC 2.0 over stdio with `--self-test`, hard-capped at 1–3 works) and opt-in `mcp/mcp_config.example.json`.
- [x] **Community Curatorial RFC Template**: Added `.github/ISSUE_TEMPLATE/curatorial-rfc.yml` requiring `death_year <= 1955`, verified artwork-specific permalink, mineral palette, gap rationale, and anti-slop confirmation.
- [x] **Gallery, WCAG Contrast & CI Refinements**: Added one-click Copy Citation, 10 Quiet Diptychs, dark-ground chiaroscuro/nocturne detection, and guaranteed WCAG AA (`≥ 4.5:1`) contrast across all 36 CSS token exports (`query_canon.py`, `gallery/collection.html`, and `validate_canon.py`). Upgraded GitHub Actions workflows to `actions/checkout@v7` & `actions/setup-python@v7` for native SHA-256 repo support.
- [x] **Multi-Model Eval Benchmark Harness & Live Baseline**: Added `scripts/benchmark_evals.py`, reproducible clean-room protocol (`evals/benchmarks/README.md`), exported `evals/benchmarks/judge-rubrics.jsonl`, curated `reference-baseline.jsonl` (22/22), `adversarial-slop-baseline.jsonl` (8 controls catching 11 distinct deterministic check types), live clean-room Gemini run `live-gemini-run.jsonl` (22/22 after real QA audit fixed CJK full-width parenthesis & natural refusal matching), generated `BENCHMARK_REPORT.md` + `scorecard.json`, and open Claude/GPT submission slots.

---

## v1.1 — Cloud-Sandbox Resilience & Stateless MCP (2026-07-28) *(Merged in PR #4)*

- [x] **No-Shell Fallback Contract**: Update `skills/atelier/SKILL.md` with explicit fallback rules for cloud sandboxes where shell execution is restricted (read `references/canon.json` & `curatorial-pairings.md` directly) and restrict frontmatter to the 6 portable `agentskills.io` base fields.
- [x] **MCP `2026-07-28` Stateless Support**: Add `server/discover` plus `ttlMs`/`cacheScope` metadata to `mcp/atelier_mcp.py` while retaining backward-compatible `initialize` handling, `atelier://` read-only Resources, and slash-command Prompts.
- [x] **Stdio Protocol Hygiene**: Add CI smoke test asserting zero non-JSON-RPC output on `stdout` (`stderr`-only logging).

---

## v1.2 — Zero-Friction Distribution & Official Registry *(Merged in PR #5)*

- [x] **Official MCP Registry**: Add `server.json` (`2025-12-11` schema, `io.github.bynanci/atelier`) + GitHub Actions OIDC publish workflow (`.github/workflows/publish-mcp.yml`) via Sigstore-verified pinned `mcp-publisher` (`v1.8.45`), auto-syncing to GitHub MCP Registry.
- [x] **One-Click `.mcpb` Bundle**: Add deterministic zero-dependency stdlib packager `scripts/build_mcpb.py` (`atelier.mcpb`, `manifest_version: "0.3"`, isolated `--verify`, `--check-server-json`), avoiding compiled `pydantic` portability issues in desktop MCP clients.
- [x] **Standardized Skill Evals**: Add dedicated `.github/workflows/validate-skill-spec.yml` running pinned official `skills-ref validate skills/atelier` and `scripts/sync_evals_json.py` keeping `evals/evals.json` drift-free for isolated with-skill vs. baseline regression runs.

---

## v1.3 — Perceptual Color Tokens (DTCG 2025.10 / OKLCH) & Opt-In IIIF *(Merged in PR #7)*

- [x] **DTCG `2025.10` & Tailwind v4 Exports**: Extended `skills/atelier/scripts/query_canon.py` (and `mcp/atelier_mcp.py` + `atelier://artwork/{id}/tokens.dtcg.json`) with pure-stdlib OKLCH, `--format dtcg` (`oklch` object `$value` + 6-digit `hex` fallback for Style Dictionary v5.3+ GA + `--dtcg-compat hex` with string dimensions for legacy Style Dictionary v4), and `--format tailwind` (top-level `@theme` + sibling `@supports` hex fallback).
- [x] **Dual Contrast Reporting**: Kept WCAG 2.1 AA (`>= 4.5:1`) as the normative CI gate; added pure-stdlib informational APCA-W3 `0.0.98G-4g` `Lc` (`|Lc|`) readouts for ink and accent across CSS, DTCG, Tailwind, and `gallery/collection.html`.
- [x] **Opt-In Zero-Tracker IIIF Brushstroke Crops**: Added verified `iiif_manifest` / `detail_crop_url` (plus `object_id` backfills) for NPM Taiwan (CC BY 4.0, 5 verified crops + 1 fail-closed manifest-only), Rijksmuseum (`iiif.micr.io` 3.0), NGA (`openaccess=1`), and AIC (`is_public_domain=true`, allowlisted `800,` width + click-to-load & `referrerpolicy="no-referrer"`). Hard-denied Tate and 23 other permalink-only works in `validate_canon.py` and upgraded `check_links.py` with Met `/v1/objects/{id}` + `/v1.1/search`, Wikimedia-compliant UA/pacing, and `--check-iiif-cors`.

---

## v1.4 — 48-Master Symmetric Canon, Artist Thinking & Physical Painting Tactility *(PR #8)*

- [x] **Symmetric Canon Expansion (36 → 48 Masters, Exact 24 EA / 24 W = 4 + 4 per Emotion Group, `death_year <= 1949`)**:
  - East Asian: 菱田春草 Hishida Shunsō (*Fallen Leaves*, Eisei Bunko), 米友仁 Mi Youren (*Cloudy Mountains*, CMA `1933.220`), 沈周 Shen Zhou (*Walking with a Staff*, NPM `cid=3238`), 徐渭 Xu Wei (*Miscellaneous Flowers and Plants*, Tokyo National Museum `TA-304`), 黃土水 Huang Tu-shui (*Herd of Water Buffaloes / Southern Land*, Taipei Zhongshan Hall / TFAM `CID=3138`), 梁楷 Liang Kai (*Poet Strolling by a Marshy Bank*, Met `1989.363.14`).
  - Western: Gwen John (*Dorelia in a Black Dress*, Tate `N05910`), Fra Angelico (*Annunciation, San Marco North Corridor*, Museo Nazionale di San Marco), Pieter Bruegel the Elder (*Hunters in the Snow*, KHM Vienna `GG 1838`), Paula Modersohn-Becker (*Self-Portrait with a Camellia Branch*, Museum Folkwang `G 137`), Jean-Siméon Chardin (*Soap Bubbles*, Met `49.24`), Georges de La Tour (*The Penitent Magdalen*, Met `1978.517`).
- [x] **Structured Bilingual `artist_thinking` & `physical_medium` Across All 48 Entries**: Extended `schemas/artwork.schema.json`, `canon.json`, and `validate_canon.py` with required `artist_thinking` (`core_philosophy`, `primary_voice_or_text`, `lived_context_and_habit`) and museum-accurate `physical_medium` (`medium_preset` across 9 presets, `support`, `pigment_and_binder`, `tactile_signature`) in both `zh-TW` and `en`, scanned against banned AI-slop terms and indexed by bilingual `--search`.
- [x] **Anti-Photorealism Painting Methodology & Zero-Dependency Procedural Algorithms**: Added `skills/atelier/references/techniques/physical-media-and-tactility.md` (4-layer painting methodology countering dead photographic CGI smoothness) and pure-stdlib `skills/atelier/scripts/tactile_paint.py` implementing 10-band spectral Kubelka–Munk (`420–690 nm`) subtractive pigment mixing, anisotropic capillary ink / *tarashikomi* diffusion, dry-brush *feibai* (飛白) bristle kinematics, impasto/bas-relief raking-light heightfield shading, and structure-preserving Kuwahara simplification (`--format markdown|css|svg|json` + `--self-test`).
- [x] **Intellectual Lineages Guide, 16 Diptychs, MCP Resources & Offline Gallery Lab**: Added `skills/atelier/references/artists-and-thinking.md`, exposed `atelier://canon/thinking`, `atelier://techniques/tactility`, `atelier://artwork/{id}/tactility.json`, and `tactile-css`/`tactile-json` in `mcp/atelier_mcp.py`, expanded `curatorial-pairings.md` from 10 → 16 diptychs, and added an offline HTML5 `<canvas>` Tactile Brush Study + Tactile CSS export to `gallery/collection.html`.

---

## v1.5 · 心裡的畫 · Creative studio

- [x] Compose directly from the speaker's words, including contradictory imagery, repetition or silence. Follow the draft with a short studio note that keeps a viewer's reading separate from the speaker's own judgment.
- [x] Offer a bilingual, offline drawing surface in [`gallery/index.html`](gallery/index.html) with phrase-by-phrase studies, editable notes, a separate hand-drawn layer and independent PNG and text downloads.
- [x] Connect one relevant painter's life and practice to a passage through optional local lookup. Keep the earlier [collection](gallery/collection.html), the four MCP tools and the design workflow.
- [x] Preserve the historical 22-prompt benchmark and add current checks for direct composition, negative constraints, privacy, editability and offline operation.

## [v1.5.1](https://github.com/bynanci/atelier/releases/tag/v1.5.1) · Installation, provenance and repeatable checks

- [x] Register [v1.5.1](https://registry.modelcontextprotocol.io/v0.1/servers/io.github.bynanci%2Fatelier/versions/1.5.1) and the [v1.5.0 release](https://registry.modelcontextprotocol.io/v0.1/servers/io.github.bynanci%2Fatelier/versions/1.5.0) via GitHub OIDC. Verify public bytes before registration and compare the version, status and SHA-256 after publication.
- [x] Share one Skill across Claude Code, Gemini CLI, Antigravity and Codex. Validate version consistency, MCPB 0.3 prompt bodies, icons, Traditional Chinese resources and standalone installs.
- [x] Require a work identifier on all 48 records. Check 11 IIIF manifests and ten opt-in crops separately from catalog pages. Report access restrictions separately from broken links.
- [x] Preserve a speaker's corrections and the order of overlapping colours. Connect a painter's circumstances to a visible mark only when the passage supports it.
- [x] Publish the [current scorecard](evals/benchmarks/BENCHMARK_REPORT.md) for 28 editorial references and 18 offline studio downloads. Retain the [22-case historical report](evals/benchmarks/BENCHMARK_REPORT-v1.4.md) with its earlier rubric.
- [x] Compare the hand-drawn layer and exported PNG pixels. Detect blurring using a controlled example, local SSIM and high-frequency residuals inside the drawn region.

## v1.6 · Human judgment and cross-model evaluation

- [x] Freeze the 22 historical prompts. Synchronise [28 prompts and rubric records](evals/benchmarks/README.md) and strengthen the six direct-expression checks. Reserve separate Gemini, Claude and GPT slots with and without the Skill.
- [x] Build an offline, position-swapped [blind review](evals/benchmarks/README.md#blind-review-with-reversed-positions) with Decide-Only responses. Reject same-family judges at preparation and scoring. Report Bradley–Terry and Elo estimates with a paired 1,000-draw bootstrap.
- [x] Check protected paper and raw traces separately using local SSIM, optional LPIPS and masked Gaussian residuals. Reject smoothed, displaced and over-sharpened traces in offline CI.
- [x] Add opt-in [Promptfoo routing checks](evals/promptfoo.yaml) for Claude Agent SDK, Codex SDK and OpenCode. Include indirect speech and near misses.
- [ ] Collect independent 28-case model runs, live routing traces and actual reader preferences. Keep missing evidence pending. Ask readers how a specific mark follows from the speaker's words and where the note leaves interpretation open.

## v1.7 · Materials, design tokens and museum details

- [x] Share ten-band Kubelka–Munk mixing across the gallery and studio. Verify 1,450 test vectors against Python. Add WebGPU and WebGL 2 paper and ink passes with an independent Canvas2D fallback.
- [x] Ship [Style Dictionary v5.3.1+ and v4, Tailwind v4 and Figma Variables examples](examples/design-tokens/README.md) and verify generated inputs in CI. Keep WCAG 2.1 AA ≥4.5:1 normative and APCA-W3 0.0.98G-4g Lc informational.
- [x] Inspect IIIF details using one opt-in, anonymous, no-referrer image and local zoom. Show museum attribution, honour the NPM licence split and AIC limits and keep the catalogue available when CORS fails. Account for all 48 object IDs, 11 manifests and ten image endpoints.

---

## v2.0 · Quiet Studio, local voice and provisional AI drafts

- [x] Negotiate [MCP Apps 2026-01-26](mcp/README.md#quiet-studio--optional-mcp-apps) per modern request or legacy session. Serve `ui://atelier/studio` and `ui://atelier/palette/{id}` in a network-isolated view. Share notes only by explicit action. Retain text-only tools and verify the bundle with both client types.
- [x] Add on-device `zh-TW` and `en-US` dictation with an editable transcript, pauses as bare paper and volume as stroke weight. Keep text input available and provide a [local companion](optional/voice-companion/README.md) using Breeze-ASR-25 and Breeze-ASR-26 for Taiwan Mandarin and Taigi.
- [x] Strip inherited metadata before signing a separate [Atelier Provisional Mirror](optional/c2pa-provenance/README.md). Verify the v3 model ingredient, C2PA 2.5 AI disclosure, unfinished designation, signature and image binding. Enforce a patched native SDK floor.
- [x] Prepare [v2.0.0 release notes](docs/releases/v2.0.0.md), a deterministic MCPB with `icons[]`, `zh-Hant` and `en-US` strings, and an offline toolkit with isolated optional scripts.

---

## v2.1 · Visual fidelity and independent review

- [x] Share scene-free support, pigment and binder, tool motion and edge directions across the Skill, MCP prompts and [offline studio](gallery/index.html). Let named materials, colours and exclusions take precedence. Keep the hand layer separate.
- [x] Exercise all nine material settings on Canvas2D, WebGL 2 and WebGPU with no tracking, external runtime packages or change to the 48 works.
- [x] Freeze [12 matched prompts](evals/visual/cases.jsonl), collect 24 new images and publish [descriptive measurements](evals/visual/REPORT.md) with paired intervals, exact signed ranks and Holm adjustment. Keep the earlier report, its 11 embedded previews and local renderer controls separate.
- [x] Prepare offline image review, independent labels, family checks on preparation and scoring, swapped positions and paired binary tests. Include the reproducible study tools in the [v2.1.0 toolkit](docs/releases/v2.1.0.md).
- [ ] Collect independent human or eligible cross-family decisions. Keep preference separate from fidelity and report abstentions. No reviewer outcome has been recorded.

---

## v2.2 · Brush dynamics and the last mark

- [x] Drive nine procedural brushes with curvature, dwell and lagged pressure. Use maximum ink coverage within a gesture, asymmetric relief and a focal wash. Document the [five actual algorithms](skills/atelier/references/techniques/physical-media-and-tactility.md).
- [x] Share stroke data across CLI, collection and the optional MCP Apps view. Show four cumulative steps with bilingual notes. Keep an editable last tenth, with protected local PNG and pen layers in the collection.
- [x] Add [eight independent cases](evals/gestures/README.md) for two slanted traces, four material cues and two eight-edition sequences. Retain the 28-case scorecard and the frozen 22-case historical comparison.
- [x] Prepare [v2.2.0 notes](docs/releases/v2.2.0.md) and add offline mask, stroke, bundle and export checks to CI.
- [ ] Collect independent readings of the unfinished studies. Keep synthetic motion separate from physiological measurements and human preference.

---

## v2.3 · Kinematic brush tactility & drying calibration *(Merged in PR #17)*

- [x] Added hand-drawn brush kinematics (`gallery/brush.js`, `gallery/paint.js`, `skills/atelier/scripts/tactile_paint.py`): entry/exit taper cones, low-speed curved micro-tremor, corner overshoot, pentimento revision traces, drying/seepage calibration, and charcoal smudge/rough edges ([v2.3.0 notes](docs/releases/v2.3.0.md)).

---

## v2.4 · 48-master style verification & offline multimodal transfer *(merged in PR #18)*

- [x] Verified cross-artist differentiation across all 48 public-domain masters, 9 physical media presets, and 11 brushwork grammars (`scripts/verify_artist_styles.py`, side-by-side 6-master `#compare` modal cycling all 48 works in `gallery/studio.js`).
- [x] Added offline Image, Video (optical-flow kinetic trails), and Sound (PCM Goertzel spectral bands preserving silent *Ma*) transfer in both browser Studio (`gallery/media.js`, `gallery/paint.js`) and zero-dependency Python CLI (`skills/atelier/scripts/media_transfer.py`), verified by 9 headless Chrome E2E tests ([v2.4.0 notes](docs/releases/v2.4.0.md)).

---

## v2.5 · 2026 Agent Harness engineering upgrade & organic stroke transfer *(PR #19 changes landed with v2.5.1 in PR #20)*

- [x] Pruned `skills/atelier/SKILL.md` (`1,886 → 568` body words, `-69.9%`, `119 → 75` lines) into a lean map while moving step-by-step Mode A/B scaffolding to `skills/atelier/references/workflows/structured-playbook.md` for mid-tier/fast models ([v2.5.0 notes](docs/releases/v2.5.0.md), [harness architecture](docs/harness-architecture.md)).
- [x] Added root `AGENTS.md` (55 lines), `CLAUDE.md` (12 lines), standalone `skills/atelier/scripts/lint_output.py`, `.claude/settings.json` deny/hook guardrails, immutable `harness/acceptance.json` (+ JSON Schema), and `scripts/harness_gate.py` (AST stdlib audit, SHA-256 frozen-benchmark tamper protection, bounded Stop hook `--max-blocks 2`, and one-shot `--review-packet`).
- [x] **`v2.5.1` organic stroke transfer fix (`fix/v2.5.1-organic-stroke-transfer`)**: eliminated the `48×52` pill-grid artifact in `skills/atelier/scripts/media_transfer.py` via adaptive aspect-ratio bilinear analysis (up to 96–128 long edge), separable Gaussian structure tensor (`E, F, G`, `σ=2.0`) with anisotropy-guided curved Bézier/polyline strokes, deterministic Bridson Poisson-disk sampling (`r/√2`, `k=30`) + shuffled Z-order, 3-layer Hertzmann coarse-to-fine residual painting, and pure-stdlib 2D DFT radial peak-ratio + spatial autocorrelation anti-grid gates at `240×260` in `scripts/verify_artist_styles.py`.

---

## v2.8 · Stroke chronicle and layer replay

- [x] [Canonical JSONL](docs/chronicle.md) with exact coordinates, relative timing, pressure, orientation, pigment recipes and separate study and hand origins.
- [x] Offline bilingual playback of five teaching layers plus an independent pen layer, adjustable pauses and native keyboard seeking. All 48 final study frames match the four-step viewer.
- [x] Strengthen final-pass luminance weighting on synthetic transfers. At 240×260, require lag autocorrelation below 0.05 alongside the existing spectral gate.

---

## v2.9 · Offline time-lapse and provenance

- [x] Native WebCodecs and an isolated local muxer for MP4/WebM, canvas and annotated exports, streaming and PNG ZIP fallback. Stress tests close all 1,000 native frames.
- [x] Standard-library lossless frame CLI, independent SHA-256 verifier, and [optional signed replay](optional/c2pa-provenance/README.md) with separate algorithmic and digital pen actions. No automatic uploads or signatures.

---

## v3.0 · Three views of the same strokes

- [x] Switch between the original 2D drawing, isolated CSS layers and an opt-in WebGL 2 time sculpture. [Explore the log](docs/chronicle.md#three-views-of-one-log) with keyboard sliders, a cutting plane and projection back to the paper.
- [x] Cap display vertices, preserve pressure changes and corners, and fall back to layers after budget exhaustion or context loss. Verify no change to pen data or rendered marks.
- [x] [Continuous brush motion](docs/chronicle.md#watch-the-tip-move) across the three views and offline movies. Group bristles on a shared clock, retain dry breaks, settle wet ink and keep the original v1 records available. Default video to 30 fps with optional 60 fps. Preserve PNG and CLI record stepping.
- [ ] Confirm sustained ≥55 FPS at 20,000 vertices on a physical desktop integrated GPU and exercise the layer fallback on a low-end phone. The [offline benchmark](tests/benchmark_spacetime.html) separates software results from device measurements.

---

## v3.1.0 · Let the speaker decide how a stroke ends

- [x] Document the [v3.0.0 brush audit](docs/brush-audit/README.md), [offline demo](docs/brush-audit/demo.html) and [reproducible measurements](docs/brush-audit/METHOD.md). The baseline covers 48 simulated studies, 28 phrasing controls and 102 local movie exports. Independent preferences remain pending.
- [x] Bind ordinals, pressure and negation to the named stroke. Keep the draft, the linked material exercise and the person's unaltered hand layer distinguishable. Start with explicitly counted strokes.
- [x] Distinguish deceleration, a loaded turn, a dry break and lift. Compare the same final marks at the same duration. Preserve the original v1 logs and manual timing.
- [x] Verify offline save and reopen across supported contexts. Test quiet holds and faint ink together during movie export. Keep the physical hardware checks above open until measured.
- [x] Ship [reproducible matched-frame comparisons](docs/quiet-studio/README.md) and an [offline review kit](evals/brush-trial/README.md) with balanced orders, separate cue fidelity and work-level uncertainty.
- [ ] Run a preregistered, position-swapped review with independent readers. Report ties, uncertainty and cue fidelity separately. See the [proposed acceptance tests](docs/brush-audit/PLAN.md).

## v3.2.0 · Water and friction on the study sheet

- [x] Add an opt-in 320 × 144 WebGL 2 feedback field, a half-size Canvas fallback and a 640 × 288 WebGPU D2Q9 experiment with fibre drag, pigment transport and reflecting edges. Verify repeatable state on each backend, dry end frames and no redraw at rest.
- [x] Record optional dry and blot events in [a separate, root-bound surface file](docs/quiet-studio/README.md#v32--水與摩擦聲). Keep archived v1 bytes and all hand samples intact.
- [x] Generate paper friction locally with Web Audio. Keep it off by default and mute for reduced motion, silence and playback teardown.
- [ ] Compare diffusion and sound with physical supports and devices. The local control uses software GPU drivers.

## v3.3.0 · Keep separate sittings together

- [x] Save, reopen and print [local notebooks](docs/archives.md) with explicit wall times, RO-Crate 1.2, full BagIt checksums, exact cross-runtime round trips and optional attachments.
- [x] Export IIIF Presentation 3.0 Choice layers and video fragments. Check against the IIIF validator's schema using a local copy. Preserve source bytes and require an explicit hand-layer flag.
- [x] Add [app-only public paging and opt-in sharing](mcp/README.md#翻頁與分享--public-pages-and-private-marks) below 64 KiB. Exercise the four-tool fallback, sandbox, no-network path, stale replies and rejected shares.
- [ ] Collect compatibility notes from external repositories, IIIF viewers and live MCP hosts before claiming broad interoperability.

## v4.0.0 · Paper lessons and physical scale

- [x] Add two [paired lessons](lessons/README.md) with independent historical records from Iran, Taiwan, India and Mexico. Keep the 48-work core unchanged. Include object and maker Q-items, dates, credits, measured extent and explicit digital rights. Taipei's scan stays link-only.
- [x] Offer four original stroke demonstrations on a shared time slider in both languages. Keep the editor, hand layer and teaching materials separate. No sign-in, submission, activity feed, ranking or automatic external loads.
- [x] Check the four records against live museum pages, policies and Wikidata with `scripts/check_lessons.py --online`. Enforce offline checks in CI. Page the Met search fallback through `v1.1/search`, retaining the documented `v1/objects/{id}` lookup.
- [x] Package the [offline studio demo](docs/quiet-studio/atelier-v4-demo.zip?raw=1), two synthetic sittings, device check and [silent paper studies](docs/quiet-studio/README.md). Check the extracted files and replay without a connection.
- [x] Add [local ruler calibration, true-size print crops, GLB and USDZ](docs/scale.md). Read back a PDF crop and both file formats, preserving the visible sheet and its proportions. Include a reproducible USDC packaging example.
- [ ] Check physical print scaling, iPad Quick Look and Android viewers with a measured support. Keep Apple Pencil twist, mobile GPU timings and the independent blind review open until measured.

## v4.1.0 · Recognising a change of mind

- [x] Interpret a single description locally. Keep the original spans for corrections, tentative colour, coexistence, opposing wishes and explicit exclusions. Keep author marks, attachments and the 48-work canon separate.
- [x] Give an uncertain colour a short, interrupted edge. Carry a return across a lift. Revisit affirmative states in order and apply exclusions before the first frame. Include [the same words and viewing steps](docs/guide.zh-Hant.md) in the saved note.
- [x] Check [60 bilingual pairs](evals/meaning/README.md), isolated pigment regions on nine materials, anonymous count exports and the [offline comparison](docs/quiet-studio/README.md). Align the Skill and MCP prompt with the same decisions.
- [ ] Run the opt-in study with six consenting creators, nine original passages each, twice with positions reversed. Report all three classes separately. The 70% criterion is pending for each. Do not infer recognition from structural or browser checks.

---

## Non-Goals (Permanent Guardrails)

`atelier` intentionally refuses to become:

- **A 500-artist prompt dump** or keyword-soup generator.
- **A living-artist style cloner** or copyright-ambiguous dataset.
- **A gamified engagement product** (no streaks, badges, collection-completion counters, or pushy daily prompts).
- **A substitute for human therapy or personal voice**—AI holds the quiet lantern backstage; the final 10% always belongs to the person speaking.

## v5.0.0 — Shared Rust engine and TypeScript clients (released)

- [x] Stage the standalone Studio, Node Skill, CLI, MCPB and toolkit separately in `dist/v5`. See the [migration guide](v5/README.md) and [preview notes](docs/releases/v5.0.0.md).
- [x] Compare chronicle seals, hand marks, study packets, PNG frames and ZIP containers with v4. Keep v4 as the independent oracle.
- [x] Add independent Rust workers for [local voice](v5/optional/voice/README.md), [JPEG/WebP](v5/optional/decode/README.md) and [C2PA signing and verification](v5/optional/c2pa/README.md). Keep the Studio, MCPB and Skill free of native binaries and model weights.
- [x] Reduce cold query startup, isolate reusable public data in MCP and compare fresh processes against v4 with [the query benchmark](v5/tests/benchmark.py).
- [x] Verify Node 22 and 24 packages on Linux, Windows and macOS, offline Chromium, Firefox and WebKit, Rust voice/image/C2PA workflows, reproducible assets, and the [release gates](docs/releases/v5.0.0.md#review-gates). Physical GPU and live speech-model coverage remain hardware dependent.
- [x] Publish the GitHub Release and v5.0.0 MCP Registry entry. Keep the published 4.x artifacts available.

## v6.0.0 — Offline studio candidate

See the [upgrade notes](docs/releases/v6.0.0.md), [measured results and reproduction commands](docs/quiet-studio/v6/README.md) and [frame-by-frame comparison](docs/quiet-studio/v6/lens.html).

The [2028 architecture scenarios](docs/Atelier-2028.md) are an exploratory design note, not committed roadmap scope.

- [x] **Build and compatibility.** Align the release metadata, Rust 1.91.1 core and 1.96.0 optional C2PA worker. Check the staged package, standalone HTML, byte-identical Skill entry, Node 18 ESM files, licenses, bundle budget and MCPB digest before publication.
- [x] **Paint and paper.** Compare 38-band mixing against 88,830 MIT spectral.js 3.0.0 reference mixes. Offer glaze and strand dynamics separately from the original. Render bounded wet fields with half-float feedback, 8-bit, WebGL2 and CPU fallbacks. Keep relief and fluid out of the author's marks. Check undo, dense seeks and round trips through the 3D view.
- [x] **Provenance.** Distinguish an internal seal, a pending receipt with a checked digest and a block confirmed by an external verifier. Preserve optional OTS attachments. Test CAWG 1.1 permissions, local dHash and opt-in ISCC binding with the native C2PA worker.
- [x] **Meaning.** Scope attribution, negation and local museum credits in both languages. Retain reproducible per-item scores for three local NLI profiles, 30 controls and 264 challenges. All three missed the recall gate. Leave the second tier disabled.
- [x] **Media and pauses.** Share Hann-window STFT features across clients, protect quiet areas and original SVG marks, and retain legacy audio output on request. Bound encoder queues, coalesce holds and verify AV1, VP9 and AVC files and seeks in three Linux browser engines. Check decoded GPU colours before capture. Reuse the 2D compositor if capture fails and keep PNG sequences available.
- [x] **Originals and reproducibility.** Compare 48 profiles, 144 motion packets and logs, 912 reference PNGs and sealed archive bytes against the previous engine. Ship a self-contained comparison of the moving tip before and after AVC tuning.
- [ ] **Physical devices.** Two [Windows rounds](docs/quiet-studio/v6/README.md#windows-第二輪與後續修正) produced four [observations](docs/quiet-studio/v6/hardware-matrix.json) on one AMD GPU. All exceeded 16 ms at 1080p. Retest the revised D2Q9 shader, readback and AAC profiles on hardware. Collect [qualifying reports](docs/quiet-studio/v6/README.md#實體硬體回報方式) from Windows or Linux and a separate Mac running installed Safari 26+ with MP4/AAC. SwiftShader and Playwright WebKit remain development controls.
- [ ] **Independent trials.** Collect consented, position-balanced artist feedback before promoting a simulation to the default. Require fresh, held-out bilingual evidence for any new semantic model.
- [ ] **Publication.** Review the head commit, confirm all required jobs, obtain release approval and verify the public artifacts before registering v6.0.0.
