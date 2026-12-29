# Atelier 2026 Agent Harness Architecture

`atelier` v2.5.0 aligns its skill layout, guardrails, and verification pipeline with the **2×2 Harness Control Matrix** (Feedforward vs. Feedback × Semantic vs. Deterministic) distilled from 2025–2026 agent-harness research (*Freehand* `arXiv:2612.02442v2`, *EfficientSkill* `arXiv:2611.19823v1`, OpenAI *Harness Engineering*, Anthropic *Best Practices* & *Effective Harnesses for Long-Running Agents*, Gui *Reward Hacking* `arXiv:2611.10404`, Chroma *Context Rot*, Arize *IFScale-2026*, and UC Berkeley *MAST*).

## Design Principle

> **Enforce invariants, do not micromanage implementations.**

Prose instructions that frontier models already infer are pruned into compact maps to prevent context rot and quadratic token replay. Deterministic rules that models can overlook—or game—are moved out of prompts into executable Python stdlib scripts, JSON acceptance contracts, deny lists, bounded hooks, and real Chrome E2E verification.

## The 2×2 Matrix in `bynanci/atelier`

| Quadrant | Role | Atelier Implementation |
| :--- | :--- | :--- |
| **Feedforward × Semantic** | Lean map, progressive disclosure, tiered scaffolding | `AGENTS.md` (`<= 150` lines), `CLAUDE.md` (`<= 40` lines), `skills/atelier/SKILL.md` (`1,886 → 568` body words, `-69.9%`), plus on-demand `skills/atelier/references/workflows/structured-playbook.md` for mid-tier/fast models. |
| **Feedforward × Deterministic** | Physical boundaries, deny rules, zero-token tools | `.claude/settings.json` (`permissions.deny` on destructive git & frozen eval files + `PreToolUse` edit block), `scripts/harness_gate.py` AST stdlib audit (`ZERO_DEP_AST`), standalone `skills/atelier/scripts/lint_output.py`, `query_canon.py`, `tactile_paint.py`, `media_transfer.py`. |
| **Feedback × Deterministic** | Mechanical E2E verification, immutable contract, bounded Stop hook | `harness/acceptance.json` (+ `schemas/harness-acceptance.schema.json`) with SHA-256 frozen benchmark hashes and 12 invariants, `scripts/harness_gate.py --stop-hook --max-blocks 2`, `scripts/validate_canon.py`, 34 Node tests, 90+ Python unit tests, 9 headless Chrome Playwright E2E tests (Canvas2D, WebGPU/WebGL2, multimodal image/video/audio, offline standalone `file://`), and CI `skills-ref` + `mcpb validate`. |
| **Feedback × Semantic** | Restrained independent review, human merge gate | `scripts/harness_gate.py --review-packet` feeding **at most one** clean-context read-only subagent review prior to PR. `full-stop` merge policy leaves final merge to the human maintainer. |

## Why Tiered Scaffolding Exists

*Freehand* reported a double-difference reversal across model capability tiers: removing harness scaffolding improved frontier reasoning models (`+5.1 pp`, `-45.4%` cost) while reducing Terminal-Bench 4 accuracy by `5.1–6.7 pp` on mid-tier and fast models. Atelier therefore keeps both layers cleanly separated:

- **Frontier reasoning models**: load `skills/atelier/SKILL.md` directly (`568` body words), pull only needed references from the Progressive Disclosure Map, and run `skills/atelier/scripts/lint_output.py`.
- **Mid-tier / fast models**: explicitly load `skills/atelier/references/workflows/structured-playbook.md` for step-by-step Mode A/B scaffolding without polluting frontier context windows.

## Defending Against Reward Hacking & Runaway Loops

- **Immutable JSON Acceptance Contract**: `harness/acceptance.json` pins SHA-256 digests for all five frozen benchmark and fixture files (`spoken-prompts-v1.4.jsonl`, `studio-v1.5.jsonl`, `reference-baseline.jsonl`, `adversarial-slop-baseline.jsonl`, `sample-responses.jsonl`). Editing any frozen file triggers `.claude/settings.json` deny rules, `PreToolUse` exit code `2`, and `FROZEN_TAMPER` failures in `harness_gate.py`.
- **Bounded Stop Hook**: `scripts/harness_gate.py --stop-hook --max-blocks 2` tracks per-session blocks in a temporary state file and stops blocking after 2 attempts so agents never stall in an infinite loop.
- **No Looping Multi-Agent Debates**: Following *MAST* failure and token-overhead findings, Atelier uses deterministic E2E checks as the primary gate and at most one fresh-context review before human merge.
- **Actionable Linter Remediation**: Both `lint_output.py` and `harness_gate.py` format every failure as `[RULE_ID] <message> -> FIX: <concrete action>` so repair guidance enters context directly.

```bash
printf 'An 8k photorealistic masterpiece.\n' | python3 skills/atelier/scripts/lint_output.py --response - --mode a --json
```

```json
{
  "ok": false,
  "mode": "a",
  "violations": [
    {
      "rule_id": "FIRST_ORDER_SLOP",
      "message": "Detected banned AI-slop keywords: 8k, masterpiece, photorealistic.",
      "fix": "Replace generic buzzwords with concrete craft nouns (pigment, paper grain, light direction, brush edge).",
      "formatted": "[FIRST_ORDER_SLOP] Detected banned AI-slop keywords: 8k, masterpiece, photorealistic. -> FIX: Replace generic buzzwords with concrete craft nouns (pigment, paper grain, light direction, brush edge)."
    }
  ]
}
```

## Context & Artifact Budgets

| Artifact | Limit | Current |
| :--- | :--- | :--- |
| `skills/atelier/SKILL.md` body | `<= 800` words (`<= 120` lines) | `568` words (`75` lines) |
| `AGENTS.md` | `<= 150` lines | `55` lines |
| `CLAUDE.md` | `<= 40` lines | `12` lines |
| `dist/atelier.mcpb` | `< 256,000` bytes | Verified per build (`scripts/build_mcpb.py --verify`) |
