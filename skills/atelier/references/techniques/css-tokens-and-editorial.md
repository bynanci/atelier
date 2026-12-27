# Mode B Playbook — CSS Tokens, Typography & Editorial Ma

Translate `references/canon.json` mineral palettes into calm, honest web and editorial systems—zero purple-blue SaaS gradients, zero neon borders, zero cluttered card grids.

---

## 1. Generating Tokens Directly from `canon.json`

Use the deterministic helper instead of inventing random hex values (100% Python 3.10+ stdlib):

```bash
# CSS custom properties (hex + OKLCH comments + WCAG AA normative + APCA Lc informational)
python3 skills/atelier/scripts/query_canon.py --id tohaku-pine-trees-1595 --format css

# W3C Design Tokens 2025.10 JSON (native OKLCH + hex fallback; Style Dictionary v5.3+ GA)
python3 skills/atelier/scripts/query_canon.py --id whistler-nocturne-battersea-1872 --format dtcg

# Legacy Style Dictionary v4 compat (6-digit hex color strings + string dimensions)
python3 skills/atelier/scripts/query_canon.py --id whistler-nocturne-battersea-1872 --format dtcg --dtcg-compat hex

# Tailwind CSS v4 native @theme block (OKLCH + sibling @supports hex fallback)
python3 skills/atelier/scripts/query_canon.py --id caravaggio-calling-st-matthew-1600 --format tailwind
```

Each export sorts the artwork's authentic pigments by luminance, enforces **WCAG 2.1 AA (`>= 4.5:1`)** as the normative contrast gate, and reports informational **APCA-W3 `0.0.98G-4g` `Lc` (`|Lc|`)** polarity-aware readability bands (especially useful on dark nocturne/chiaroscuro grounds like Whistler, Caravaggio, Millet, and Hiroshige where WCAG 2.1 ratios can overestimate small-text accent legibility):

| Token | Role | Anti-Slop Rule |
| :--- | :--- | :--- |
| `--atelier-surface` | Primary matte paper/mineral background | Never pure glaring `#FFFFFF` or pitch `#000000`. |
| `--atelier-muted` | Subtle wash for alternating sections or quotes | Use sparingly; prefer whitespace over tinted boxes. |
| `--atelier-accent` | Single restrained earth/mineral accent | At most one accent per screen region (links, focus ring, rule); check APCA `|Lc|` before using as small text. |
| `--atelier-ink` | Primary body copy ink | High contrast (`>= 4.5:1` WCAG AA verified), organic soot/umber undertone. |
| `--atelier-hairline` | `1px solid` structural rule | Replaces heavy drop shadows and glassmorphic borders. |
| `--atelier-ma-section` | Vertical section breath (`clamp(4rem, 9vw, 7rem)`) | Empty vertical space *is* content (*Ma*). |

---

## 2. Asymmetric Grid (`Fukinsei`) & Hairline Rhythm

- **Prefer 65 / 35 or 62 / 38 editorial columns** over symmetric 3-column SaaS card grids.
- **Collapse boxed cards**: Let open typography rest directly on `--atelier-surface`, separated by generous vertical rhythm and a single `1px solid var(--atelier-hairline)` divider.
- **Constrain reading measure**: Keep long-form prose between `58ch` and `68ch` so eyes move slowly without fatigue.

## 3. Typography Pairing Rules

- **Display / Reflections**: High-craft serif (`"Noto Serif TC"`, `"Iowan Old Style"`, `Georgia`, serif) with generous line-height (`1.45`–`1.65`) and slightly relaxed letter spacing.
- **UI Metadata & Credits**: Clean humanist sans or subtle monospace (`ui-monospace`, `SFMono-Regular`) sized `0.78rem`–`0.85rem` for museum catalog numbers, years, and pigment hex codes.
- **Restraint check**: Never stack more than two font families on one page. Keep headings calm rather than screaming `font-weight: 900` uppercase banners.

## 4. Breaking "Cream-Plus-Teal" Sameness

Quiet editorial UI can easily collapse into one repetitive beige-plus-sage template. Match the emotional temperature with distinct verified palettes directly from `canon.json`:

| Emotional Temperature | Canon Anchor | Surface / Ink Direction |
| :--- | :--- | :--- |
| **Austere winter clarity** | `kim-jeong-hui-sehando-1844` | Stark hanji frost `#EAE4D6`, dry stone ash `#6E6A62`, pine-soot `#292826` |
| **Raw monochrome endurance** | `kathe-kollwitz-self-portrait-1915` | Paper rag grey-ivory, heavy lithographic charcoal, zero sweetening accent |
| **Sleepless nocturnal quiet** | `whistler-nocturne-battersea-1872` | Deep twilight slate `#1B2632`, river indigo `#2C3E4F`, single distant gold spark `#C7A86B` |
| **Shadowed gravity** | `caravaggio-calling-st-matthew-1600` | Deep umber shadows occupying 65–70% of the viewport with one warm focal shaft |

## 5. Reference Checklist Before Shipping UI

- [ ] No purple-to-cyan gradients, glowing neon rings, or stacked glassmorphism blur panels.
- [ ] Not defaulting blindly to sterile cream-plus-teal serif sameness when the mood calls for dark, cool, or austere tension.
- [ ] Primary surface, ink, and accent come from a verified PD artwork's mineral palette.
- [ ] At least 35–45% of the viewport remains calm untouched space (*Ma*).
- [ ] Every museum reference includes artist, years, title, collection, and source link.
