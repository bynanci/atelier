# Contributing to `atelier`

Thank you for helping keep art history human, quiet, and honest.

## The Five Iron Rules

1. **Global Public Domain Only (Default-Deny)**
   Every artwork added to `skills/atelier/references/canon.json` must have a verified `death_year <= 1955` (70+ years post-mortem, safe across Taiwan life+50, EU/UK life+70, and US public domain) and a verified public museum or open-access collection source. Never submit living artists or ambiguous copyright works.
2. **Preserve Moral Rights & Verified Museum Attribution**
   Always include the artist's full name, `artist_years`, creation year, museum collection, optional `rights.object_id`, and an artwork-specific catalog permalink (never generic API docs or mismatched museum domains).
3. **Maintain East–West Balance (40%–60%)**
   `atelier` intentionally resists Western-only art canons. New contributions should keep East Asian and Western representation balanced (or broaden thoughtfully into other global traditions while keeping the core tight).
4. **Zero 1st- or 2nd-Order AI Slop**
   Entries must describe concrete visual grammar (light direction, brushwork edge, spatial distance, color restraint) in **both** Traditional Chinese and natural English—never buzzwords like `8k`, `masterpiece`, `trending on artstation`, `ultra-detailed`, or `photorealistic`, and never literal stock props (misty pier traveler, chipped ceramic bowl, ancient robes, red-lantern alleys) or forced toxic positivity.
5. **Small, Deep, and Curated (Start with an RFC)**
   Open a [Curatorial RFC](./.github/ISSUE_TEMPLATE/curatorial-rfc.yml) first. Adding an entry means crafting a genuine `historical_moment`, honest `emotional_tensions`, an `emotion_group` slug, 3–5 authentic muted mineral `palette` hex swatches, transferable `visual_grammar`, a non-jargon `vts_entry_question`, and the matching `en` bilingual object. Keep `skills/atelier/references/canon-index.md`, `skills/atelier/references/emotions/emotion-tensions.md`, `skills/atelier/references/curatorial-pairings.md`, and `gallery/canon-data.js` in sync with `canon.json`. Quality and restraint always beat volume.

## Working on the studio

A passage can be a single noise, a memory, or an impossible combination. Check the relationships and corrections expressed by the speaker before proposing a mark. A personal reading stays editable. New fixtures should use fictional passages. Never commit a user's private text or exported work.

Keep the artist notes in `skills/atelier/references/emotions/resonances.json` in sync with the canon. Each ID gets cues, a Chinese note and an English note grounded in the cited work. Keep cues specific. The absence of a match is a valid result. When the matching rules change, update both `gallery/reading.js` and `skills/atelier/scripts/query_canon.py`. The cross-language test compares them on all the cues.

## Before opening a pull request

Regenerate only the affected outputs. `server.json` contains a checksum of the exact release inputs, including the README, reference files and MCP server. Building with `--update-server-json` edits local metadata and does not publish anything.

```bash
python3 scripts/sync_gallery_data.py
python3 scripts/sync_evals_json.py
python3 scripts/run_evals.py --export-judge-prompts evals/benchmarks/judge-rubrics.jsonl
python3 scripts/build_mcpb.py --update-server-json --verify
```

The core checks use Python 3.12 in CI and the runner's Node.js for the drawing rules. The runtime has no third-party Python or JavaScript dependencies.

```bash
python3 scripts/validate_canon.py
node --test tests/reading.test.cjs
python3 -m unittest discover -s tests -v
python3 skills/atelier/scripts/tactile_paint.py --self-test
python3 scripts/run_evals.py --self-test
python3 scripts/benchmark_evals.py --self-test
python3 mcp/atelier_mcp.py --self-test
python3 mcp/atelier_mcp.py --stdio-smoke-test
python3 scripts/build_mcpb.py --check-server-json --verify
```

Browser checks run separately. In a development virtual environment, install the pinned test driver and use installed Chrome or Chromium. If neither is installed, run `python3 -m playwright install chromium` once.

```bash
python3 -m pip install -r tests/requirements-browser.txt
python3 scripts/build_studio.py
python3 tests/browser_studio.py
```

The tests start a loopback server on a free port. They check the drawing, reading, source links, mobile viewport, offline use, hand marks and separate downloads. The Skill Spec workflow uses the pinned official `skills-ref` validator. If installed locally, run `skills-ref validate skills/atelier`.
