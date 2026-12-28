# Transferable Visual Grammar (Anti-AI-Slop Craft)

Translate art-historical craft into five concrete, medium-agnostic dimensions (applicable to web UI, editorial layouts, photography, illustration, and prose).

---

## 1. Light & Shadow (光源與明暗)
- **Diffused North-Window Stillness (Vermeer / Hammershøi)**: Soft directional side light without harsh specular glare.
  - *Web / UI translation*: Warm matte mineral ground (`#F6F4F0` or `#EEF3F1`) with subtle 1px hairlines instead of heavy drop shadows or glowing borders.
- **Single-Source Chiaroscuro (Rembrandt / Caravaggio)**: High contrast where 70% rests in quiet warm darks so one focal element carries emotional gravity.
  - *Photography / UI translation*: Deep warm charcoal canvas (`#141517`) with one warm ochre/ivory focal area—never cold neon cyan highlights.
- **Unvarnished Contemporary Light & Friction (Kollwitz / Whistler / Kim Jeong-hui)**: Not every mood wants cozy ochre warmth. When honoring exhaustion, grief, irritation, or numbness, allow cool fluorescent bounce, stark shadow rupture, clipped darks, or dry raw ink abrasion instead of softening everything into gentle beige.

## 2. Brushwork, Physical Media & Edge (筆觸、物理媒材與邊界)
- **Linear vs. Painterly & Lost-and-Found Edges (Wölfflin / 虛實失邊)**: Crisp bounded edges convey architectural clarity; softened, bleeding, or lost edges convey breath, memory, and vulnerability. Reject uniform photographic focus across the whole frame.
- **Physical Support & Binder Tactility**: Ground every surface in real material physics—raw *xuan* capillary bleed and dry-brush *feibai* (飛白), oxidized silver *tarashikomi*, dead-matte *buon fresco* lime plaster, coarse laid-paper lithograph grain, or thick *impasto* ridges catching raking light against thin transparent shadow glazes.
- **Subtractive Pigment & Procedural Algorithms**: Real paint mixes subtractively in reflectance (`K/S` Kubelka–Munk) space rather than muddy digital RGB linear blends. See `references/techniques/physical-media-and-tactility.md` and `scripts/tactile_paint.py` for the 4-layer painting methodology and zero-dependency procedural algorithms.
  - *Digital translation*: Pair clean typography with subtle matte inline-SVG paper/canvas tooth, Kubelka–Munk pigment stops, and hand-drawn edge hierarchy rather than sterile airbrushed gradients.

## 3. Space, Perspective & Ma (空間、三遠法與留白)
- **Guo Xi's Three Distances (三遠法)**:
  - *High Distance (高遠)*: Looking upward for awe and vertical tension.
  - *Deep Distance (深遠)*: Layered planes revealing depth slowly (progressive disclosure).
  - *Level Distance (平遠)*: Open horizontal horizon for breath and tranquility.
- **Ma (間 — Hasegawa Tōhaku / Ma Yuan / Ni Zan)**: Untouched whitespace is not empty—it is mist, pause, and silence carrying structural weight. Carry these principles inside **present-day lived spaces**, never forced ancient robes or red-lantern clichés.
  - *Layout translation*: Asymmetric 65/35 grids (`Fukinsei`), generous section breathing room (`80–110px`), zero boxed cards when open typography + hairlines suffice.

## 4. Color Restraint (色調經濟學)
- Grounded in Eastern mineral ink washes and Northern European tonal quietude (also echoed in 20th-century tonal restraint such as Giorgio Morandi—referenced conceptually only).
- **Break Cream-Plus-Teal Sameness**: Vary emotional temperature deliberately rather than repeating one sterile beige template. Draw darker or cooler anchors from Kollwitz lithograph charcoal (`#2C2A27`), Whistler nocturne indigo (`#1B2632` / `#C7A86B`), or Kim Jeong-hui dry-ink frost (`#EAE4D6` / `#292826`).
- **Rule of 1+1**: One quiet natural paper surface + one deep organic ink + at most one muted earth/mineral accent (Prussian blue `#1B3A5C`, moss `#2D5A47`, raw ochre `#9A5B2F`, slate `#4A5560`).
- Reject rainbow badges, purple-blue SaaS gradients, and hyper-saturated primary hues.

## 5. Time, Patina & Human Authorship (時間包漿與真跡)
- Inspired by *Kintsugi* and iA Writer's Authorship discipline: preserve visible human traces rather than smoothing every rough edge into synthetic perfection.
- **Hard No-Beautification Rule**: When responding to a user-uploaded photo, sketch, or handwritten note, lock raw asymmetry and rough edges untouched—only ambient space around it may adjust.
- In writing and AI co-creation, explicitly separate **backstage AI curation** from **frontstage human words** so the final 10% remains unmistakably human.
