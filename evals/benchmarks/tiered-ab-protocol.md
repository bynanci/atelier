# Tiered Model Scaffolding A/B Protocol (`lean_skill` vs. `structured_playbook`)

> **Strict Anti-Fabrication Rule**: Never populate synthetic scores or placeholder model outputs as real results. Uncollected slots MUST remain `"status": "pending"` with `"response": null`.

## Purpose

2026 agent-harness research (*Freehand*, `arXiv:2612.02442v2`) demonstrated a **capability-tier reversal**:
- **Frontier reasoning models** improve when verbose procedural scaffolding is removed (loading only the lean map `skills/atelier/SKILL.md`, `568` body words).
- **Mid-tier / fast models** benefit from explicit step-by-step scaffolding (loading `skills/atelier/SKILL.md` **plus** `skills/atelier/references/workflows/structured-playbook.md`).

This protocol lets maintainers verify that hypothesis offline on Atelier's 28-prompt benchmark (`evals/spoken-prompts.jsonl`) without modifying any frozen benchmark baseline.

## Experimental Arms

| Arm | Tier | Context Loaded |
| :--- | :--- | :--- |
| `lean_skill` | `frontier` | `skills/atelier/SKILL.md` only (progressive disclosure on demand) |
| `structured_playbook` | `midtier` / `fast` | `skills/atelier/SKILL.md` + `skills/atelier/references/workflows/structured-playbook.md` |
| `no_skill` *(optional control)* | any | No skill context |

## JSONL Record Schema

Each line in a run file corresponds to one prompt in `evals/spoken-prompts.jsonl` (see [`tiered-ab-template.jsonl`](tiered-ab-template.jsonl)):

```json
{
  "id": "p01",
  "mode": "A",
  "tier": "frontier",
  "arm": "lean_skill",
  "model_family": "pending",
  "model_id": null,
  "status": "pending",
  "response": null,
  "prompt_tokens": null,
  "completion_tokens": null,
  "latency_ms": null
}
```

- When collecting a real offline run, set `"status": "ready"`, `"model_family"` (`claude`, `gemini`, `gpt`, etc.), `"model_id"`, `"response"`, and measured token/latency counts.
- Leave any uncollected or quota-limited prompt as `"status": "pending"` and `"response": null`.

## Offline Commands

```bash
# 1. Generate clean 28-prompt pending templates
python3 scripts/eval_tiered_ab.py prepare --tier frontier --arm lean_skill --out /tmp/frontier-lean.jsonl
python3 scripts/eval_tiered_ab.py prepare --tier midtier --arm structured_playbook --out /tmp/midtier-playbook.jsonl

# 2. Score real offline runs (outputs status="pending" until all 28 pairs are ready)
python3 scripts/eval_tiered_ab.py score --arm-a /tmp/frontier-lean.jsonl --arm-b /tmp/midtier-playbook.jsonl

# 3. Verify runner integrity offline
python3 scripts/eval_tiered_ab.py --self-test
```

## Current External Run Status

- Frontier (`lean_skill`, 28 prompts): **pending**
- Mid-tier / Fast (`structured_playbook`, 28 prompts): **pending**
- Cross-family 2AFC visual blind review (`eval_2afc.py` / `eval_visual.py`): **pending**
- Unfinished study human readings (`evals/gestures/`): **pending**
