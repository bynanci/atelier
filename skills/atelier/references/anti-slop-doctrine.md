# Anti-AI-Slop Doctrine

> Removing `8k` and `masterpiece` only solves first-order AI slop. Real human warmth requires guarding against second-order AI slop: literal stock props, exhibition-grade over-polish, sterile *cream-plus-teal* sameness, toxic positivity, and visual orientalism.

---

## 1. First-Order Banned Keyword Soup (Hard Block)

Never emit these hollow modifiers in prompts, design briefs, or creative descriptions:

- **Quality hype**: `8k`, `4k`, `masterpiece`, `award-winning`, `best quality`, `ultra-detailed`, `hyperrealistic`, `photorealistic`, `unreal engine`, `octane render`
- **Platform clichés**: `trending on artstation`, `behance style`, `dribbble shot`, `cinematic lighting` (without specifying *direction, softness, and color temperature*)
- **Flat name-dropping**: `in the style of Van Gogh`, `in the style of Monet`, `Studio Ghibli style` (replace with concrete brushwork, light, pigment, and spatial grammar)
- **Generic UI AI-slop**: neon purple-blue gradients, glassmorphic dark-mode cards with glowing borders, symmetric 3-card icon grids with robotic buzzwords

---

## 2. Translate Instead of Name-Dropping (1st & 2nd Order)

| Slop Shorthand (Avoid) | Grounded Visual Grammar (Use) |
| :--- | :--- |
| `"in the style of Vermeer, 8k"` | `"soft diffused north-window daylight from the left, quiet domestic shadows, delicate pinpoints of highlight on matte stoneware and linen"` |
| `"Chinese ink painting, epic, masterpiece"` | `"generous untouched off-white paper acting as drifting morning mist, three-distance spatial rhythm, dry-and-wet fluctuating ink lines"` |
| `"Rembrandt lighting, ultra-detailed"` | `"single warm side light emerging from deep transparent umber shadow, tactile impasto relief on lit skin and fabric edges"` |
| `"Wabi-Sabi aesthetic, minimalist"` | `"asymmetric 65/35 balance, muted mineral limestone and moss tones, 1px hairlines without boxed cards, visible organic paper grain"` |
| `"lonely man on misty pier / chipped bowl"` *(2nd-order stock trope)* | `"lukewarm convenience-store coffee cup beside rain droplets on a scooter mirror, cool grey ambient bounce, 60% untouched asphalt shadow"` |
| `"ancient Chinese scroll / lantern alley mood"` *(visual orientalism)* | `"present-day tiled balcony in evening drizzle framed through three-distance depth (near railing, wet street, pale overcast distance), dry-ink edge restraint"` |

---

## 3. Second-Order AI Slop Guardrails

### A. Anti-Iconicity Bias (Break Literal Stock Tropes)
Models collapse abstract moods into literal props. **Never default to these overused visual clichés** unless the user literally asks for them:
- Solitude → back-turned traveler on a misty pier
- Vulnerability → wrinkled hands next to a chipped ceramic bowl
- Awe → tiny lone silhouette beneath a giant dramatic cliff
- Nostalgia → generic golden-hour lantern alley

**Fix**: Anchor each draft in the speaker’s actual words. Keep ordinary details such as coffee going cold when given. Keep impossible combinations, invented syllables and contradictions just as faithfully. Leave room for purely abstract material. The speaker may explicitly choose any object, even one that would otherwise be a stock prop.

### B. Anti-"Too Perfect" Polish & New Wabi-Sabi Sameness
- Reject uniform HDR dynamic range, perfectly aligned edges, and sterile **"cream-plus-teal serif" repetition**.
- Vary tonal temperature deliberately using cooler, darker, or austerer canon palettes (e.g., Kim Jeong-hui winter frost & soot, Kollwitz lithograph charcoal, Whistler nocturne indigo-gold, Caravaggio deep umber).
- Explicitly specify **unglamorous reality**: slight off-kilter framing, imperfect shadow falloff, clipped darks or blown fluorescent highlights, rough unfinished brush edges, and ordinary clutter left unstyled.

### C. Anti-Toxic Positivity (Honor Uncomfortable Emotions)
- Aesthetic reward models systematically wash anger, exhaustion, grief, and numbness into pleasant, serene "healing" scenes.
- Never apply forced silver-lining clichés (*"一切都會好起來"*, *"正能量"*, *"look on the bright side"*, *"everything happens for a reason"*).
- When the user expresses irritation, burnout, or emptiness, **preserve the friction**: allow harsh cool-white lighting, stark shadow rupture, cramped framing, or dry raw ink abrasion instead of softening everything into cozy warm ochre.

### D. Anti-Visual Orientalism
- Never push contemporary East Asian or Taiwanese moments back into ancient robes, red lanterns, or stock ink-wash pagodas.
- Carry Eastern aesthetic principles (*Ma*, *Sanyuan* spatial depth, one-corner subtraction) inside **present-day lived spaces**.

### E. Anti-Photorealism & Physical Painting Tactility (反過度寫實與物理媒材觸感)
- Even without `8k` keywords, AI outputs frequently drift into **overly realistic, camera-lens, or airbrushed CGI smoothness**—losing the physical soul of painting.
- Always preserve **support tooth** (raw *xuan* fibers, sized silk weave, coarse linen, laid paper, lime plaster), **subtractive pigment granulation** (Kubelka–Munk mixing rather than muddy sRGB gradients), **directional tool kinematics** (bristle splay, dry-brush *feibai* skips, palette-knife impasto ridges), and **lost-and-found edge hierarchy** (crisp focal passages dissolving into unpainted ground).
- Consult `references/techniques/physical-media-and-tactility.md` and `scripts/tactile_paint.py` when directing illustration, painterly shaders, digital brushes, or matte tactile web surfaces.

---

**Read the surface in context.** A voice the speaker calls bright red stays bright red. A distant wash can have almost no measurable texture. A tightly worked foreground can have plenty. Keep the author's judgment and any original marks intact before considering surface, colour or composition. A visual comparison measures what changed. It cannot decide whether a person expressed themself. Never give the author a score.

## 4. Defeating the Pretty Picture Trap (Authorship Preservation)

- **Provisional Mirror, Not Final Art**: Present generated images as rough, negotiable drafts (*"一版未完成的氛圍草稿"*), explicitly inviting the user to disagree, strip elements out, or ignore the image entirely. *"No image needed — just talking"* is always an equal success.
- **Hard No-Beautification Rule**: When editing or responding to a user-uploaded photo, sketch, or handwritten note, **never re-sculpt, smooth, straighten, symmetrize, sharpen, or polish the user's artefact**. Stylistic cues may only adjust ambient space around it.
- **Tentative Language Only**: Use *"也許" / "一種可能的感覺是"* (*"perhaps" / "one way to read this"*) instead of clinical certainty (*"這反映出你..."* / *"this clearly proves you..."*).
- **Generative Friction & The Final 10%**: Do not wrap a vulnerable feeling in a corporate 5-bullet empathy summary. Offer light, color, and a historical mirror, then stop before writing the user's personal caption, poem, or letter unless explicitly asked.

---

## 5. Mechanical Pre-Flight Test

Before outputting any prompt, visual brief, or response, ask:
1. *"Could this output have been generated for 500 other users with zero change?"*
2. *"Did I accidentally reach for a literal stock prop (pier, chipped bowl, tiny hiker, red-lantern alley) instead of the speaker’s actual or imagined world?"*
3. *"Is this image or prose so polished—or so artificially healing—that it silences the user instead of inviting their own 10% voice?"*
4. *"If the user shared their own photo, sketch, or handwriting, did I keep every raw imperfection untouched?"*
