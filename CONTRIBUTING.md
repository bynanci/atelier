# Contributing to `atelier`

Thank you for helping keep art history human, quiet, and honest.

## The Five Iron Rules

1. **Global Public Domain Only (Default-Deny)**
   Every artwork added to `skills/atelier/references/canon.json` must have a verified `death_year <= 1955` as an initial cutoff, a separate check of publication and rights in applicable jurisdictions, and a verified public museum or open-access collection source. Never submit living artists or ambiguous copyright works.
2. **Preserve Moral Rights & Verified Museum Attribution**
   Always include the artist's full name, `artist_years`, creation year, museum collection, `rights.object_id` (accession number, documented series number or explicitly named work identifier), and an artwork-specific catalog permalink (never generic API docs or mismatched museum domains).
3. **Keep the symmetric collection**
   `atelier` intentionally resists Western-only art canons. Keep all 48 core records, 24 East Asian and 24 Western, with four per tradition in each curatorial group. Additional paper lessons stay outside the canon.
4. **Zero 1st- or 2nd-Order AI Slop**
   Entries must describe concrete visual grammar (light direction, brushwork edge, spatial distance, color restraint) in **both** Traditional Chinese and natural English—never buzzwords like `8k`, `masterpiece`, `trending on artstation`, `ultra-detailed`, or `photorealistic`, and never literal stock props (misty pier traveler, chipped ceramic bowl, ancient robes, red-lantern alleys) or forced toxic positivity.
5. **Small, Deep, and Curated (Start with an RFC)**
   Open a [Curatorial RFC](./.github/ISSUE_TEMPLATE/curatorial-rfc.yml) first. Adding an entry means crafting a genuine `historical_moment`, honest `emotional_tensions`, an `emotion_group` slug, 3–5 authentic muted mineral `palette` hex swatches, transferable `visual_grammar`, a non-jargon `vts_entry_question`, and the matching `en` bilingual object. Keep `skills/atelier/references/canon-index.md`, `skills/atelier/references/emotions/emotion-tensions.md`, `skills/atelier/references/curatorial-pairings.md`, and `gallery/canon-data.js` in sync with `canon.json`. Quality and restraint always beat volume.

## Working on the studio

A passage can be a single noise, a memory, or an impossible combination. Check the relationships and corrections expressed by the speaker before proposing a mark. A personal reading stays editable. New fixtures should use fictional passages. Never commit a user's private text or exported work.

Keep the artist notes in `skills/atelier/references/emotions/resonances.json` in sync with the canon. Each ID gets cues, a Chinese note and an English note grounded in the cited work. Keep cues specific. The absence of a match is a valid result. The v6 implementation lives in `v5/` for continuity with existing automation. Preserve `gallery/` and the Python scripts as independent v4 reference implementations for the cross-language comparisons.

## Before opening a pull request

Build the staged Node distribution before testing. For core engine work, use the pinned Rust 1.91.1 toolchain with the `wasm32-unknown-unknown` target and compare the release Wasm to the vendored bytes. Only the optional C2PA worker needs Rust 1.96.0.

```sh
npm ci
npm run check
npm run build
node scripts/check-release-consistency.mjs
npm test
python3 -B v5/tests/install.py
```

Regenerate only the affected outputs. `server.json` contains a checksum of the exact release inputs, including the README, reference files and MCP server. Building with `--update-server-json` edits local metadata and does not publish anything.

```bash
python3 scripts/sync_gallery_data.py
python3 -IS scripts/check_lessons.py --sync
python3 scripts/sync_evals_json.py
python3 scripts/run_evals.py --export-judge-prompts evals/benchmarks/judge-rubrics.jsonl
python3 scripts/run_evals.py --gestures --export-judge-prompts evals/gestures/judge-rubrics.jsonl
npm run build
python3 scripts/build_mcpb.py --update-server-json --verify
node scripts/check-release-consistency.mjs
```

The core checks use Python 3.12 in CI. The drawing rules run on Node.js 18.20.4, 20, 22 and 24. The stdio runtime is also checked on Python 3.10 and 3.14. The Python Skill, MCP and WebGL 2 viewer use no external runtime libraries. Video export uses the [local MPL 2.0 muxer](v5/vendor/mediabunny.md). Keep it isolated from the core and load it on explicit video export only.

```bash
python3 scripts/validate_canon.py
python3 -IS scripts/check_lessons.py
node --test tests/*.test.cjs
python3 -m unittest discover -s tests -v
python3 skills/atelier/scripts/tactile_paint.py --self-test
python3 -IS scripts/verify_chronicle_chain.py --self-test
python3 scripts/run_evals.py --self-test
python3 scripts/benchmark_evals.py --self-test
python3 scripts/eval_2afc.py --self-test
python3 -IS scripts/eval_visual.py --self-test
python3 -IS scripts/eval_gestures.py --self-test
python3 scripts/audit_no_beautification.py --self-test
python3 scripts/check_design_examples.py
python3 mcp/atelier_mcp.py --self-test
python3 mcp/atelier_mcp.py --stdio-smoke-test
python3 scripts/build_mcpb.py --check-server-json --verify
```

Browser checks run separately. In a development virtual environment, install the pinned test driver and use installed Chrome or Chromium. If neither is installed, run `python3 -m playwright install chromium` once.

```bash
python3 -m pip install -r tests/requirements-browser.txt
python3 scripts/build_studio.py --include-benchmark
python3 tests/browser_studio.py
python3 tests/browser_brush.py
python3 tests/browser_chronicle.py
python3 tests/browser_gesture.py
python3 tests/browser_review.py
python3 tests/browser_recorder.py
python3 tests/browser_spacetime.py --benchmark --frames 45
python3 tests/browser_materials.py
python3 tests/browser_paper.py
python3 tests/browser_surface.py
python3 tests/browser_archive.py
python3 tests/browser_lessons.py
python3 tests/browser_scale.py
python3 tests/browser_styles_multimodal.py
python3 tests/browser_voice.py
python3 tests/browser_mcp.py
python3 tests/browser_benchmark.py
python3 tests/browser_blind.py
```

The tests start a loopback server on a free port. They check the drawing, reading, source links, mobile viewport, offline use, hand marks and separate downloads. The Skill Spec workflow uses the pinned official `skills-ref` validator. If installed locally, run `skills-ref validate skills/atelier`.

The [replay tests](docs/chronicle.md) use synthetic pen data, local files and actual browser codecs. The same file and pen checks can also run with `python3 tests/browser_chronicle.py --engine firefox` or `--engine webkit` after installing the corresponding Playwright engines and their OS libraries. The [device benchmark](docs/chronicle.md#verify-a-device-locally) is separate from the studio. Only a physical integrated GPU run counts toward the desktop frame-rate target.

The voice test emulates only the platform’s recognition, Web Audio and permission boundary. It measures actual canvas pixels. It needs no microphone or model. The MCP Apps test uses an offline sandbox and a simulated parent host. The optional [local ASR](optional/voice-companion/README.md) and [C2PA signature](optional/c2pa-provenance/README.md) checks use isolated environments. Keep personal files, model weights, signing keys and test credentials out of Git and the toolkit.

The studio tests simulate denied adapters and missing GPU APIs. For a separate shader parity check, run `python3 tests/browser_paper.py` on Chromium with SwiftShader support. The isolated test enables software WebGPU and WebGL 2, denies external traffic and runs only the repository shader on synthetic strokes. Keep those test flags out of daily browsing.

## Review evidence

Changes to `material-directions.json`, brush dynamics and the tactile parameters require `python3 scripts/sync_gallery_data.py`. The [visual protocol](evals/visual/README.md) pins 24 generation prompts. Use a new study for any prompt change. Keep raw files, response packets and blind keys outside version control. Install optional image decoders only under `evals/`.

The [evaluation guide](evals/benchmarks/README.md) covers scoring, browser evidence and the frozen comparison. Use fictional text only. For link audits, keep the online job separate from offline PR checks.

```bash
python3 -IS scripts/check_lessons.py --online
python3 scripts/check_links.py --verify-museum-apis --strict --report dist/links.json
python3 scripts/check_links.py --check-iiif-cors --strict --report dist/iiif.json
```

A warning identifies a gated page or restricted browser access. Inspect the accompanying API fields. A wrong accession, invalid IIIF payload or dead link fails the strict run. Only a timed-out endpoint gets one more attempt. The report preserves the first timeout and a repeated failure still fails the job. GitHub Actions keeps the JSON evidence for 30 days.

The [v4 demo](docs/quiet-studio/README.md) is a snapshot. After changing the studio, rebuild the [offline kit](docs/quiet-studio/README.md) with `python3 -IS scripts/build_studio_demo.py`. Compare the checked-in ZIP to the current build with `python3 -IS scripts/build_studio_demo.py --check`. Use `--output dist/demo.zip` for a new local copy. The earlier v3 brush demo stays fixed as the motion control.

For a change to the passage reader, run `node evals/meaning/measure.cjs` and inspect the per-class counts. After checking the public examples, regenerate only `evals/meaning/current.json` with the same command redirected to that file. Keep the original pair list and baseline available for comparison. See the [offline study](evals/meaning/README.md) before testing with creators. Keep participant data out of Git.

## Prepare a version

Update the package manifests and lockfiles, plugin and Skill metadata, MCP servers and Registry descriptor together. The [consistency check](scripts/check-release-consistency.mjs) enumerates the expected versions and paths. Add release notes in `docs/releases/vX.Y.Z.md`. Check the expected asset names in CI and the extraction tests. Regenerate the descriptor from a clean, staged build and review its diff.

```sh
npm ci
npm run build
python3 scripts/build_mcpb.py --update-server-json --verify
node scripts/check-release-consistency.mjs
python3 scripts/validate_canon.py
python3 -B v5/tests/descriptions.py
node v5/tests/tactile-parity.mjs
```

The toolkit, Skill, MCPB, single-file Studio, Registry descriptor and checksum list are under `dist/v5/`. The extended browser and media experiments are documented in the [v6 research log](docs/quiet-studio/v6/README.md). Keep all personal notes and local model weights out of the packages.

In **Build and publish Atelier**, a manual run defaults to a dry run. Inspect the build artifact before publishing. For an approved release, run from `main` with `dry_run=false` and select `create_release`, `publish_registry` or both. Tags alone never publish. The release job uses the verified artifact from the reusable compatibility workflow. A registry-only run verifies the existing public file before OIDC login. A mismatched file or an existing release blocks replacement. Never recycle a published version.

After publication, check out the corresponding tag and run `python3 scripts/verify_publication.py X.Y.Z --registry`. Omit `--registry` for a GitHub-only release. Verify all five assets alongside the checksum list with `sha256sum -c SHA256SUMS.txt`.
