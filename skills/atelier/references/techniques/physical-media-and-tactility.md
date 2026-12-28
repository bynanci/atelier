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

## 4. Five Mathematical & Procedural Painting Algorithms

All five algorithms below are implemented with **zero external dependencies** (pure Python 3.10+ stdlib) in `scripts/tactile_paint.py` and mirrored client-side in `gallery/collection.html` for offline inspection.

### Algorithm A — Kubelka–Munk Subtractive Pigment Mixing (`K/S` Optics)
Linear RGB interpolation (`0.5 * Blue + 0.5 * Yellow`) averages light additively into lifeless grey. Real paint mixes **subtractively** via absorption `K` and scattering `S` coefficients per spectral channel `c ∈ {R, G, B}`:

$$\left(\frac{K}{S}\right)_c = \frac{(1 - R_c)^2}{2 R_c}, \qquad \left(\frac{K}{S}\right)_{\text{mix}, c} = (1 - t)\left(\frac{K}{S}\right)_{a, c} + t\left(\frac{K}{S}\right)_{b, c}$$

$$R_{\text{mix}, c} = 1 + \left(\frac{K}{S}\right)_{\text{mix}, c} - \sqrt{\left(\frac{K}{S}\right)_{\text{mix}, c}^2 + 2\left(\frac{K}{S}\right)_{\text{mix}, c}}$$

- **Result**: Mixing Prussian blue (`#1B3A5C`) with raw yellow ochre (`#C49A52`) naturally produces a muted **mineral olive-green**—never muddy digital grey—matching Vermeer, Cézanne, and Japanese mineral washes.
- **Usage**: `tactile_paint.py` computes physically mixed intermediate stops for every artwork's mineral palette (exported in `--format markdown|css|svg|json`).

### Algorithm B — Anisotropic Capillary Ink Diffusion & Wet-Edge Granulation (`毛細滲墨 / 破墨 / 垂込`)
Models water (`W`) and suspended carbon/mineral pigment (`P`) separately over a directional paper-fiber permeability field `D_x(x,y), D_y(x,y)` and paper-tooth elevation `T(x,y)`:

1. **Water front outruns pigment** (`α_W > α_P`):
   $$W^{t+1} = W^t + \alpha_W \nabla \cdot \big(D(x,y)\nabla W^t\big) - \gamma_{\text{evap}}$$
2. **Pigment advects along wet capillary gradients and settles into paper valleys** (`1 - T(x,y)`) plus a boundary "coffee-ring" / *tarashikomi* flocculation term where `W` approaches drying threshold `W_min`:
   $$P_{\text{dep}} \propto (1 - T(x,y)) \cdot \max(0, \text{evap\_rate}) \cdot P_{\text{wet}}$$
- **Result**: Produces authentic organic bleeding halos on `raw_xuan_ink`, controlled soft rims on `sized_silk_ink`, and mineral pooling rings on `silver_foil_tarashikomi`.

### Algorithm C — Bristle Kinematics, Ink Depletion & Dry-Brush *Feibai* (`筆毫動力學與飛白`)
Models a brush stroke as `N` discrete elastic micro-bristles offset laterally across stroke normal `n(s)`, parameterized by normalized arc length `s ∈ [0, 1]`, hand speed `v(s)`, downward pressure `p(s)`, and remaining ink reservoir `L(s)`:

$$L(s + \Delta s) = L(s) \cdot \exp\big(-k_{\text{absorb}} \cdot p(s) \cdot \Delta s\big)$$

$$\text{deposit}_i(s) = \begin{cases} \text{clamp}\big(\frac{L_i(s) \cdot p(s) - T(x_i, y_i)}{1 - T(x_i, y_i)}, 0, 1\big) & \text{if } L_i(s) \cdot p(s) > T(x_i, y_i) \\ 0 \text{ (飛白 skip)} & \text{otherwise} \end{cases}$$

- **Result**: Fast or parched strokes (Ni Zan, Kim Jeong-hui, Xu Wei, Kollwitz crayon) naturally fracture into parallel bristle streaks that skip paper valleys instead of fading uniformly like an airbrush.

### Algorithm D — Impasto & Bas-Relief Heightfield Raking Light (`厚塗與淺浮雕高度場光照`)
Maintains a continuous physical paint/plaster elevation field `H(x,y)` stamped with bristle-ridge grooves (`cos(ω · u_perp)`) and raised stroke rims. Surface normals derive from finite differences `N = normalize(-∂H/∂x, -∂H/∂y, 1 / height_scale)` and shade under a directional raking light vector `L_dir` using **Oren–Nayar / matte Lambertian diffuse** with near-zero dielectric specular:

$$I_{\text{relief}}(x,y) = I_{\text{base}}(x,y) \cdot \Big(k_{\text{amb}} + (1 - k_{\text{amb}}) \max(0, N \cdot L_{\text{dir}})\Big)$$

- **Result**: Gives Rembrandt/Van Gogh/Chen Cheng-po oil ridges and Huang Tu-shui monochrome plaster bas-relief physical tactile micro-shadows without glossy plastic CGI highlights.

### Algorithm E — Structure-Preserving Edge Hierarchy & Anti-Photorealism Simplification (`虛實失邊與結構簡化`)
To eliminate uniform photographic micro-detail in painterly rendering or post-processing shaders:
1. **Directional Kuwahara / Anisotropic Sector Filter**: Partitions each pixel's neighborhood into directional wedge sectors aligned to the local structure tensor (`J = ∇I ⊗ ∇I`), outputting the mean color of the **lowest-variance sector**. This collapses camera noise into clean, crisp flat-brush planes (Cézanne, Cassatt, Bruegel) while preserving edge boundaries.
2. **Focal-Distance Edge Decay**: Modulates filter radius `r(x,y)` by distance from the focal anchor (`r_focal` small & crisp → `r_far` wide & dissolved), reproducing Hishida Shunsō's fading forest depth, Corot's feathered birches, and Vermeer's optical softness.

---

## 5. Applying Tactility in Practice (CLI & Mode B Translations)

Run the zero-dependency engine directly on any of the 48 masters:

```bash
# Inspect full physical medium profile, Kubelka-Munk pigment mixes & algorithm presets
python3 skills/atelier/scripts/tactile_paint.py --id xu-wei-miscellaneous-flowers-1575 --format markdown

# Export offline-pure CSS matte paper/canvas grain (inline SVG feTurbulence) + Kubelka-Munk stops
python3 skills/atelier/scripts/tactile_paint.py --id rembrandt-jewish-bride-1667 --format css

# Generate an abstract procedural tactile brushstroke & pigment study SVG (zero external assets)
python3 skills/atelier/scripts/tactile_paint.py --id tohaku-pine-trees-1595 --format svg > study.svg

# Export full mathematical parameters + simulation telemetry JSON for Canvas/WebGL/Krita/Procreate
python3 skills/atelier/scripts/tactile_paint.py --id huang-tu-shui-water-buffalo-1930 --format json
```

### Tactile Prompt & Direction Guardrails (No 1st-Order Slop)
- **Never write**: `photorealistic, 8k, hyper-detailed, oil painting filter, masterpiece`.
- **Instead specify the 4 physical layers**: e.g., *"Painted on absorbent unvarnished coarse linen with chalk-matte mineral pigment; visible weave tooth showing through thin shadow passes; dry-bristle scumbled edges that lose precision into the wall; zero glossy varnish glare or camera depth-of-field bokeh."*
