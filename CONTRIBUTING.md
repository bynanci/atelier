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

## Before Opening a Pull Request

Sync the offline gallery data if you edited `canon.json`, then run the full zero-dependency validator, eval self-test, and MCP self-test locally:

```bash
python3 scripts/sync_gallery_data.py
python3 scripts/validate_canon.py
python3 scripts/run_evals.py --self-test
python3 mcp/atelier_mcp.py --self-test
```
