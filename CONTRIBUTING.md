# Contributing to `atelier`

Thank you for helping keep art history human, quiet, and honest.

## The Five Iron Rules

1. **Global Public Domain Only (Default-Deny)**
   Every artwork added to `references/canon.json` must have a verified `death_year <= 1955` (70+ years post-mortem, safe across Taiwan life+50, EU/UK life+70, and US public domain) and a verified public museum or open-access collection source. Never submit living artists or ambiguous copyright works.
2. **Preserve Moral Rights & Museum Attribution**
   Always include the artist's full name, creation year, museum collection, and open-access source URL.
3. **Maintain East–West Balance (40%–60%)**
   `atelier` intentionally resists Western-only art canons. New contributions should keep East Asian and Western representation balanced (or broaden thoughtfully into other global traditions while keeping the core tight).
4. **Zero AI-Slop Keyword Soup**
   Entries must describe concrete visual grammar (light direction, brushwork edge, spatial distance, color restraint)—never buzzwords like `8k`, `masterpiece`, `trending on artstation`, `ultra-detailed`, or `photorealistic`.
5. **Small, Deep, and Curated**
   Adding an entry means crafting a genuine `historical_moment`, honest `emotional_tensions`, transferable `visual_grammar`, and a non-jargon `vts_entry_question`. Quality and restraint always beat volume.

## Before Opening a Pull Request

Run the zero-dependency validator locally and ensure it passes with exit code `0`:

```bash
python3 scripts/validate_canon.py
```
