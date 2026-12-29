# CLAUDE.md

Read `AGENTS.md` for repository boundaries, invariants, verification commands, and the `full-stop` review policy.

## Quick Entry

- **Acceptance contract (JSON)**: `harness/acceptance.json`
- **Guardrails & hooks**: `.claude/settings.json` (denies edits to frozen eval benchmarks and destructive git commands; caps Stop-hook blocks at `2`).
- **Fast static check**: `python3 scripts/harness_gate.py --check`
- **Output linter (for Atelier responses)**: `python3 skills/atelier/scripts/lint_output.py --response - --mode a|b`
- **Mid-tier/fast model scaffolding**: load `skills/atelier/references/workflows/structured-playbook.md` when step-by-step guidance helps.
- **Do not edit**: frozen benchmark files in `harness/acceptance.json`, or `README.md` without checking `atelier.mcpb < 256,000` bytes.
