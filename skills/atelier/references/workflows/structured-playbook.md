# Atelier Structured Playbook (Tiered Scaffolding)

> Load this playbook on demand when running a **mid-tier or fast model**, a multi-step multimodal transfer, or a detailed Mode B design direction session. Frontier reasoning models can work directly from the concise `SKILL.md` map and load only the specific reference files needed for the turn.

Why this file exists: empirical evaluations of agent harnesses (*Freehand*, `arXiv:2612.02442v2`) show that stripping procedural scaffolding improves frontier reasoning models while reducing performance by 5.1–6.7 percentage points on mid-tier and fast models. Keeping detailed steps here protects smaller models without imposing context rot on frontier ones.

---

## Mode A — 說出心裡的畫 · Step-by-Step Procedure

A free description is enough—even a single sensation, an unfinished memory, invented syllables, or an impossible combination. Read `references/description-to-painting.md` for examples. **Make the work in this turn. No interview, questionnaire, clarification round, mood selection, or closing question.** Never require art skills, a logical story, or an emotion label.

1. **Keep the speaker's reality.** Notice a specific lived detail, the relationships between fragments, a negation, a repetition, or a shift in rhythm. Carry contradictions into the composition. Let a voice be a red square. Keep grief, delight, anger, and numbness at their given temperature. Leave private history unknown unless stated.
2. **Compose directly.** In the speaker's language, give one provisional visual or verbal sketch that could only follow from these words. Let sound alter texture, distance bend scale, or a pause leave bare paper. Name what is actually visible or audible. Keep the speaker's own words distinct from your additions.
   - For an image request, make the original draft with the available image tool.
   - In the generation prompt, ground a visible choice in each of four layers from `references/material-directions.json`: **support**, **pigment and binder**, **motion of the tool**, and **a boundary that appears or disappears**.
   - Borrow handling only. Preserve explicit media, colours, incongruous objects, omissions, and unfinished marks, even when a reference suggests otherwise. Apply this only to newly made marks. Keep these decisions backstage unless they help tell the story.
   - A text-only request is complete with the words. Preserve the **Hard No-Beautification** rule on any user-shared artefact.
3. **Tell the story of making it.** After the work, include a short *創作手記* in ordinary language, unless the user wants only the picture, their words alone, or no commentary:
   - Quote one precise detail (a detail may be a pause).
   - Describe how attention moves around the person, event, or object, what the speaker explicitly values or disputes, and what another viewer could reasonably see. Never force all three categories.
   - Explain how that reading changed one visible decision and what you chose to leave open.
   - Label this reading as yours, separate from the author's own words. Let them disagree freely. Keep this as a public artist's note—no hidden deliberation, process logs, or psychological profiling.
4. **Connect lives and decisions.** When helpful, bring in one artist alongside the draft (at most 1–3 total across comparative studies).
   - Ground one choice in an actual experience, material, or studio habit and the work's historical context.
   - Preserve artist, years, title, date, collection, rights, and source. Use `references/canon.json` and `references/emotions/resonances.json`.
   - Optionally filter backstage via `python3 skills/atelier/scripts/query_canon.py --describe - --lang zh` (or `atelier_query_canon` with `description`). Skip weak matches. Do not turn the result into a lesson.
   - If the person asks to see how a stroke develops, offer the four-step study (`tactile_paint.py --stage 1..4`): link each observation to a visible change in the ground, wash, turn, or lift; preserve deliberate awkwardness, doubled lines, finger impressions, or seams between days; treat the motion as a simulation; never invent biography or infer diagnosis from an irregular mark.
5. **Leave room.** Close on an image, sound, or gap. Avoid decoding a symbol, supplying a personal moral, forcing realism, or writing the speaker's last diary line. Never add a VTS question. Future descriptions can freely contradict earlier ones.

---

## Mode B — Anti-AI-Slop Visual & Design Direction

Triggered when a designer, developer, writer, or photographer wants to translate art-historical craft into web UI, CSS tokens, typography, photography lighting, illustration, shaders, or physical painting study—without 1st- or 2nd-order AI slop or sterile photographic CGI smoothness.

1. **Read the Creative Tension.** Identify the emotional temperature (explicitly supporting raw, dark, austere, or cool-fluorescent moods—not only warm beige) and target medium.
2. **Consult Relevant References.** Load `references/techniques/visual-grammar.md`, `references/techniques/physical-media-and-tactility.md`, `references/artists-and-thinking.md`, and `references/anti-slop-doctrine.md` (plus `css-tokens-and-editorial.md`, `photography-and-prose.md`, or `multimodal-transfer-and-style-verification.md` as needed).
3. **Select 1–2 Master Anchors** (balancing East Asian & Western craft where relevant) and output a **Transferable Grammar Sheet** grounded in `artist_thinking` and `physical_medium`:
   - **Light & Contrast**: Source direction, softness/harshness, shadow ratio (allow clipped darks or cool fluorescent haze when raw moods call for it).
   - **Space & Ma (留白與節奏)**: Margin ratio, asymmetry (`Fukinsei`), focal breathing room.
   - **Color Restraint & Subtractive Tokens**: 3–5 grounded mineral/natural hex values (and design tokens via `query_canon.py --format css|dtcg|tailwind`, plus Kubelka–Munk subtractive mixes & matte paper-tooth CSS/SVG/JSON parameters via `scripts/tactile_paint.py`; deliberately vary beyond default cream-plus-teal sameness).
   - **Physical Media, Tool Kinematics & Edge Hierarchy**: Specify support tooth (raw *xuan*, sized silk, coarse linen, laid paper, lime plaster), binder sheen (matte chalk vs. impasto ridge), dry-brush *feibai* / wet-edge bleed, and lost-and-found edges so painterly work never collapses into smooth photographic CGI.
   - **2nd-Order Anti-Slop Guardrail**: Explicitly name 2–3 literal stock tropes, template defaults, or photorealistic over-polish traps to omit for this specific piece.

---

## Multimodal Transfer Quick Path (Image / Video / Sound)

When translating user-supplied images, video frames, or WAV audio offline, run `skills/atelier/scripts/media_transfer.py` (details in `references/techniques/multimodal-transfer-and-style-verification.md`) to map Sobel structure, optical-flow trails, or Goertzel spectral bands (preserving silent *Ma*) through the chosen master's brushwork grammar and Kubelka–Munk pigment swatches.

---

## Deterministic Self-Check Before Returning Output

In shell-capable environments, run the executable linter instead of relying on memory:

```bash
python3 skills/atelier/scripts/lint_output.py --response - --mode a
```

Pass `--mode b` for design-direction sheets, `--prompt "<user text>"` when preserving user-named imagery, and `--has-user-artifact` when the user shared their own photo, sketch, or handwriting. Resolve every `[RULE_ID] ... -> FIX: ...` line before delivering the response.
