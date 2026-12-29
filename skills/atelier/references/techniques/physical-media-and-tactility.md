# Physical Media, Hand-Painted Tactility & Procedural Algorithms (物理媒材、手繪觸感與繪畫演算法)

> Real paintings are never flat pixels or camera captures—they are **physical dialogues between hand velocity, gravity, pigment particles, binder chemistry, and absorbent fibers**. When AI output looks "too real" (photographic, airbrushed, or CGI-smooth), it strips away the exact tactile friction that makes painting feel human.

This guide defines Atelier's **Anti-Photorealism Painting Methodology** and pairs it with **5 verifiable, zero-dependency procedural algorithms** implemented in `scripts/tactile_paint.py`.

---

## 1. Why "Too Real" Destroys Painterly Feeling (反過度寫實與手繪觸感原則)

Modern image generators and digital rendering pipelines default to **optical camera realism** (uniform focus, smooth sRGB gradients, synthetic Gaussian blur, plastic specular sheen). Genuine painting departs from camera optics across five tactile dimensions:

| Camera / CGI "Too Real" Trap (Avoid) | Physical Hand-Painted Tactility (Build This) |
| :--- | :--- |
| **Zero-tooth digital plane** — smooth gradients floating in empty pixel space | **Visible physical support** — raw *xuan* mulberry fibers, sized silk weave, woven linen tooth, coarse laid paper, wet lime plaster, or oxidized silver leaf breathing *through* the image |
| **Additive / linear sRGB blending** — blue + yellow collapses into dead neutral grey | **Subtractive pigment optics (Kubelka–Munk)** — mineral pigments absorb and scatter light physically, yielding earthy olive/moss intermediates and luminous underlayer glazes |
| **Uniform razor-sharp micro-detail** everywhere across the frame | **Deliberate edge hierarchy (虛實與失邊)** — crisp focal strokes (e.g., foreground bark, eyes, sleeve cuff) paired with lost, feathered, or unpainted peripheral passages |
| **Smooth airbrush stroke opacity** — mechanical digital taper with identical edges | **Tool kinematics & ink depletion** — directional bristle tracks, split-hair *feibai* (飛白) dry skips over paper valleys, palette-knife ridges, and uneven hand pauses |
| **Plastic / wet CGI specular glare** | **Binder-specific sheen contrast** — dead-matte chalk/fresco/xuan absorption contrasted selectively against bodied oil impasto ridges or subtle mineral granulation |

---

## 2. Four-Layer Painting Technique Methodology (繪畫技巧四層方法論)

Whenever directing illustration, painting study, digital brushes, shaders, or Mode B visual craft, specify **all four physical layers** instead of vague style labels:

### Layer 1 — Support & Surface Tooth (`載體與底紋`)
- **Absorbency (`absorbency`)**: Raw *xuan* / *hanji* paper pulls water instantly into fibers (irreversible capillary bleed); sized silk (*shu-juan*) and oak panels hold crisp brush lift-offs; absorbent cardboard (Redon) and unvarnished chalk-primed linen (Gwen John, Hammershøi) drink oil binder to produce hushed, glare-free matte surfaces.
- **Tooth Frequency & Anisotropy (`tooth_scale`, `fiber_anisotropy`)**: Long irregular mulberry fibers (East Asian *xuan*/*kozo*) vs. orthogonal warp-and-weft linen grid vs. ribbed laid-paper lines (Kollwitz lithographs).
- **Bare Ground Participation (`bare_ground_ratio`)**: Let unpainted paper, silk, or primed canvas serve directly as mist, sky light, or breathing seams (Ma Yuan, Ni Zan, Cézanne).

### Layer 2 — Pigment & Binder Physics (`顏料粒子與介質`)
- **East Asian Five-Tone Ink (`墨分五色`: 焦、濃、重、淡、清)**: Carbon soot concentration + water dilution creates both density and edge temperature. Wet-into-wet **broken ink (`破墨`)** and Rinpa **`tarashikomi` (`垂込`)** rely on water advancing faster than heavy mineral/carbon particles, depositing flocculated rings along drying boundaries.
- **Western Thin-Over-Dark vs. Thick-in-Light (`罩染與厚塗`)**: Dark *imprimatura* grounds (Caravaggio, Rembrandt, La Tour, Chardin) keep shadows thin and transparent (`glazing`) while building lit planes in dense, scumbled, or palette-knife `impasto` relief.
- **Dead-Matte Mineral Binders**: *Buon fresco* lime carbonation (Fra Angelico), oyster-shell *gofun* and *iwa-enogu* mineral powders (Uemura Shōen, Hishida Shunsō), and lean chalk-extended oil (Gwen John, Paula Modersohn-Becker).

### Layer 3 — Tool Kinematics & Hand Velocity (`筆具動力學與運筆`)
- **Brush Posture (`中鋒 / 側鋒 / 逆鋒`)**: Centered tip (`zhongfeng`) produces buoyant, rounded seal-script strength (Shen Zhou, Bada Shanren); slanted side-belly (`cefeng`) carves wide axe-cut facets (`大斧劈皴`, Li Tang) or lateral folded-ribbon strokes (`折帶皴`, Ni Zan).
- **Velocity × Pressure × Depletion (`運筆速度與乾筆飛白`)**: As a brush accelerates or runs low on ink/paint, hairs separate into micro-bristles that touch only the peaks of paper tooth, leaving airy **`feibai` (飛白)** / dry-brush scumble gaps.
- **Non-Brush Physical Marks**: Palette-knife scraping (Rembrandt, Turner), brush-handle scoring (Caravaggio, Paula Modersohn-Becker), hand-rubbed *baren* woodblock pressure (Hokusai, Hiroshige), and clay-modeling bas-relief knives (Huang Tu-shui).

### Layer 4 — Edge Economy & Structural Simplification (`虛實、失邊與筆觸歸納`)
- **Lost-and-Found Edges (`藏鋒與失邊`)**: Never trace continuous 100%-contrast outlines around every object. Dissolve shadowed or distant edges directly into the ground (Corot feathered birches, Hishida Shunsō *mōrōtai* saplings, Rembrandt shadow mergers).
- **Brushstroke Grouping (`大筆歸納`)**: Replace photographic micro-noise with deliberate, readable brush planes (Cézanne masonry *taches*, Monet criss-crossing water slabs, Liang Kai 5-stroke *jianbi*).

---

## 3. Nine Physical Medium Presets Across the 48 Masters

Every entry in `references/canon.json` declares `physical_medium.medium_preset`, which selects a group of simulation parameters in `scripts/tactile_paint.py`.

Presets describe a family of handling choices. Use the individual work’s `physical_medium.support` for its actual historical surface. Hishida uses washi with shell white, even though this simulation groups his controlled washes with `sized_silk_ink`. A nearly bare wash, a dense field of Fan Kuan’s raindrop strokes and Ma Yuan’s handful of precise lines can all be appropriate. Read edge placement in relation to what the speaker chose. A blanket texture minimum or colour cap would erase these differences.

For concise instructions without borrowing the original subject, use `scripts/tactile_paint.py --id <id> --format brief --lang en` or read `references/material-directions.json` directly. Protect supplied traces. In a new draft, adapt each layer to the stated medium and colours. A reference never licenses a change to a named detail.

| `medium_preset` | Support & Binder | Key Tactile Behavior | Representative Masters |
| :--- | :--- | :--- | :--- |
| `raw_xuan_ink` | Unsized *xuan* / *washi* / *hanji* + soot ink | High capillary bleed, water-front halo, *feibai* dry-bristle skips | Xu Wei, Sesshū, Tōhaku, Ni Zan, Huang Gongwang, Shen Zhou, Shitao, Jeong Seon, Kim Jeong-hui |
| `sized_silk_ink` | Alum-sized silk / *eginu* + ink & mineral wash | Controlled wash edges, crisp calligraphic lift-offs, woven silk tooth | Fan Kuan, Guo Xi, Li Tang, Mi Youren, Ma Yuan, Liang Kai, Guan Daosheng, Bada Shanren, Hishida Shunsō, Uemura Shōen |
| `silver_foil_tarashikomi` | Oxidized silver leaf + mineral pools | Non-absorbent wet-into-wet pigment flocculation & pooled outer rims | Sakai Hōitsu |
| `woodblock_bokashi` | Damp *kozo* mulberry paper + cherrywood blocks | Knife-crisp keyblock lines + hand-wiped *bokashi* tonal gradient | Hokusai, Hiroshige |
| `buon_fresco_plaster` | Wet lime plaster (`intonaco`) + earth watercolors | Dead-matte chemical wall absorption, subtle *giornata* seam grain | Fra Angelico |
| `oil_impasto_glaze` | Woven linen / oak panel + oil glazes & impasto | Thin dark shadows + raised impasto heightfield catching raking light | Caravaggio, Rembrandt, Vermeer, Chardin, Bruegel, Turner, Millet, Van Gogh, Chen Cheng-po, Monet, Cézanne, Morisot, Cassatt, Friedrich, Corot, Munch, La Tour |
| `chalk_matte_oil` | Absorbent board/canvas + lean chalk oil / tempera | Zero specular gloss, dry chalk dabs, scraped earthen grit | Gwen John, Hammershøi, Whistler, Redon, Paula Modersohn-Becker, Hilma af Klint |
| `lithograph_laid_paper` | Coarse laid paper + greasy litho crayon | High-contrast valley skipping & granular charcoal matte black | Käthe Kollwitz |
| `plaster_bas_relief` | Modeled plaster / cast bronze relief | Monochrome elevation heightfield `H(x,y)` lit solely by raking light | Huang Tu-shui |

---

## 4. What the study actually simulates

`scripts/tactile_paint.py` runs on Python 3.10+ with the standard library. Keep the five operations below on the **generated layer**. An uploaded sketch, erasure or note and a person's actual pen path bypass them all. Leave the final tenth of a study available to the person. Describe visible changes in order. A hesitation in a mark gives no evidence of an artist's health, age, intentions or private history.

### Algorithm A — Ten-band Kubelka–Munk mixing

Decode sRGB and project linear RGB into ten approximate reflectances, 420 through 690 nm in 30 nm steps. The three basis curves sum to one per band. These are model curves. A hex value cannot recover the measured spectrum of a particular tube of paint.

For each reflectance `R` use `q = K/S = (1 − R)²/(2R)`. Mix the two `q` values by weight and recover `R = 1 + q − √(q² + 2q)`. A dual projection, clipping and sRGB encoding give the display colour. Equal parts `#1B3A8A` and `#E8C547` give `#226764`. The browser tests every canon palette against Python in both orders.

### Algorithm B — Wet paper, drying rate and seepage

Paper tooth combines seeded noise with the support's weave or fibres. Each preset sets `drying_rate` and `seepage_rate` alongside `capillary_bleed` and `absorbency`: high-seepage supports (`raw_xuan_ink`, `buon_fresco_plaster`) pull ink deeper into fibres, slow-drying oil (`oil_impasto_glaze`) stays open for glazing, and dry chalk or litho crayon (`lithograph_laid_paper`, `chalk_matte_oil`) sets along tooth ridges. Evaporation deposits pigment in valleys and drying rims.

### Algorithm C — Curvature, tapered cones, micro-tremor, overshoot and rough charcoal edges

1. Resample invented tool contacts at equal arc length. Tangential speed follows `v = pace × (C + 0.08)^(−1/3)` (approaching the two-thirds power law away from straight segments).
2. Relax pressure via `dwell = pause × (Δs/v) × turn²`, then multiply by a smooth entry landing cone (`entry_taper`) and concave lift-off cone (`exit_taper`, reaching `0` at the tip). Bristle splay narrows into cones at both tips with outer hairs lifting slightly earlier.
3. Normal drift and micro-tremor intensify gently on slow curved bends (`tremor=0` keeps exact `0`). Inertial outward `corner_overshoot` swings slightly past sharp corners (exact `0` on straight lines) before settling onto the outgoing heading.
4. Turns pool ink via `seepage_rate` and deplete according to `drying_rate`. Single-stroke deposits merge by `max_ink_mask` (never double-darkening crossings).
5. Invented studies include a faint opening revision pass (`ghost`) merged via `max` into `broad`, grainy charcoal powder smudge (`smudge`/`charcoal_bloom`), two-scale rough fiber tooth bite (`rough`/`edge_roughness`), and optical `multiply` glazing (`layer_glaze`) when `fine` crosses earlier passes.

### Algorithm D — Raking light on relief

Along and across the stroke, a seeded height field carries uneven bristle ridges, a mound biased to one side of the bend and an interrupted knife scrape. Plaster adds curved finger channels. Finite differences give normals. Matte Oren–Nayar diffuse shading uses the preset's light direction, a front-facing viewer and 42% ambient light. `binder_specular` remains descriptive here. The result modulates the broad stroke's coverage.

### Algorithm E — Selective loss of edges

For the generated underwash only, a local structure tensor rotates eight neighbourhood sectors and narrows their reach across coherent boundaries. Choose the mean of the lowest-variance populated sector. Radius and blending towards a local mean increase with distance from the focal turn. The stroke masks and personal layers stay outside this pass.

### Where these decisions travel

The collection uses 48 precomputed public recipes and Quiet Studio builds matching recipes in Python. Both share one local canvas renderer whose pigment masks (including `ghost`, charcoal `smudge`, and `rough` tooth bite) match Python byte for byte across all nine supports. The main studio reads taper, overshoot, drying/seepage, charcoal bloom, relief and depletion in its procedural passes and counted-stroke stamps.

---

## 5. Applying Tactility in Practice (CLI & Mode B Translations)

Use an artwork ID from the 48-work canon.

```bash
# Inspect full physical medium profile, Kubelka-Munk pigment mixes & algorithm presets
python3 skills/atelier/scripts/tactile_paint.py --id xu-wei-miscellaneous-flowers-1575 --format markdown

# Export offline-pure CSS matte paper/canvas grain (inline SVG feTurbulence) + Kubelka-Munk stops
python3 skills/atelier/scripts/tactile_paint.py --id rembrandt-jewish-bride-1667 --format css

# Generate an abstract procedural tactile brushstroke & pigment study SVG (zero external assets)
python3 skills/atelier/scripts/tactile_paint.py --id tohaku-pine-trees-1595 --format svg > study.svg

# Read all four cumulative frames with bilingual notes or isolate a step of the same edition
python3 skills/atelier/scripts/tactile_paint.py --id tohaku-pine-trees-1595 --format stages --edition 2 > steps.json
python3 skills/atelier/scripts/tactile_paint.py --id tohaku-pine-trees-1595 --format svg --edition 2 --stage 3 > edge.svg

# Export preset parameters and simulation telemetry
python3 skills/atelier/scripts/tactile_paint.py --id huang-tu-shui-water-buffalo-1930 --format json
```

`--format stages` returns `id`, `edition`, `source`, `reserved_right` and `frames`. Each frame has `step`, `stage`, `note` and a self-contained `svg`. Choose `--lang zh|en|both` for the notes. The four steps are paper, wash, edge and lift. `--format svg` defaults to step 4. Each SVG has a separate `your-marks` group above the procedural clip. Edition 0 is the gallery study. Editions 0–9999 replay deterministically.

### Tactile Prompt & Direction Guardrails (No 1st-Order Slop)
- **Never write**: `photorealistic, 8k, hyper-detailed, oil painting filter, masterpiece`.
- **Instead specify the 4 physical layers**: e.g., *"Painted on absorbent unvarnished coarse linen with chalk-matte mineral pigment; visible weave tooth showing through thin shadow passes; dry-bristle scumbled edges that lose precision into the wall; zero glossy varnish glare or camera depth-of-field bokeh."*
