# Atelier Agent Map (`AGENTS.md`)

> Enforce invariants, not micromanaged steps. Keep this map under 150 lines; load deep references only on demand.

## Repository Boundaries

| Path | Responsibility |
| :--- | :--- |
| `skills/atelier/SKILL.md` | Lean skill entry map (`<= 800` body words, 6 portable `agentskills.io` frontmatter fields). |
| `skills/atelier/references/` | 48-work bilingual PD canon (`canon.json`), thinking, doctrine, techniques, and tiered `workflows/structured-playbook.md`. |
| `skills/atelier/scripts/` | Zero-dependency Python 3.10+ stdlib CLI tools (`query_canon.py`, `tactile_paint.py`, `media_transfer.py`, `lint_output.py`). |
| `gallery/` | Offline-pure browser Studio (`index.html`), collection (`collection.html`), `media.js`, `paint.js`, `brush.js`, `studio.js`. |
| `mcp/` | Optional zero-dependency dual-era (`2026-07-28` + legacy) read-only stdio MCP server and SEP-1865 UI templates. |
| `harness/` & `schemas/` | Machine-readable JSON acceptance contract (`harness/acceptance.json`) and its JSON Schema. |
| `scripts/` | Deterministic validators, packagers, eval harnesses, and `harness_gate.py`. |
| `evals/` | Frozen historical benchmarks, current rubrics, gesture controls, and visual eval specs. |
| `tests/` | Node unit tests (`*.test.cjs`), Python `unittest` suites, and Playwright Chrome E2E tests. |

## Non-Negotiable Invariants

1. **Zero Runtime Dependencies**: All Python code under `skills/atelier/scripts/` and `mcp/`, plus core CI checks, must use Python 3.10+ stdlib only (verified by AST import audit in `scripts/harness_gate.py`).
2. **Offline Gallery Purity**: Zero external CDNs, trackers, fonts, or unallowlisted remote fetches in `gallery/` (only click-to-load IIIF crops on allowlisted open-access hosts).
3. **Hard No-Beautification**: User-shared traces, handwriting, photos, and `#marks` canvas layers stay untouched—never smooth, straighten, sharpen, or blend them.
4. **Frozen Benchmark Integrity**: Never edit files listed in `harness/acceptance.json` `frozen_artifacts` (enforced by SHA-256 verification and `.claude/settings.json` deny/hook guards).
5. **Context & Bundle Budgets**: Keep `SKILL.md <= 800` body words (`<= 120` lines), `AGENTS.md <= 150` lines, `CLAUDE.md <= 40` lines, and deterministic `atelier.mcpb < 256,000` bytes. Do not inflate `README.md` (it is bundled inside `atelier.mcpb`).
6. **6-File Version Parity**: Keep semver synced across `plugin.json`, `.claude-plugin/plugin.json`, `gemini-extension.json`, `skills/atelier/SKILL.md`, `mcp/atelier_mcp.py`, and `server.json`.
7. **Canon & Anti-Slop Rules**: Maintain 48 global PD masters (`death_year <= 1955`, 24 EA / 24 W, 4+4 per emotion group) with museum credit and zero banned AI-slop keywords.

## Verification Commands

- **Fast harness gate (seconds)**: `python3 scripts/harness_gate.py --check && python3 scripts/harness_gate.py --self-test && python3 skills/atelier/scripts/lint_output.py --self-test`
- **Full validation suite**:
  - `python3 scripts/validate_canon.py`
  - `for f in gallery/*.js; do node --check "$f"; done && node --test tests/*.test.cjs`
  - `python3 -m unittest discover -s tests -v`
  - `python3 scripts/check_design_examples.py`
  - `python3 skills/atelier/scripts/tactile_paint.py --self-test && python3 skills/atelier/scripts/media_transfer.py --self-test && python3 -IS scripts/verify_artist_styles.py --self-test && python3 -IS scripts/verify_chronicle_chain.py --self-test`
  - `python3 scripts/run_evals.py --self-test && python3 scripts/benchmark_evals.py --self-test && python3 scripts/eval_2afc.py --self-test && python3 scripts/audit_no_beautification.py --self-test && python3 -IS scripts/eval_gestures.py --self-test && python3 -IS scripts/eval_visual.py --self-test`
  - `python3 -I mcp/atelier_mcp.py --self-test && python3 -I mcp/atelier_mcp.py --stdio-smoke-test`
  - `python3 scripts/build_mcpb.py --check-server-json --verify`
- **Browser E2E suite (Chrome)**: run `python3 scripts/build_studio.py --include-benchmark`, then `tests/browser_{studio,brush,chronicle,recorder,spacetime,mcp,voice,materials,paper,benchmark,blind,styles_multimodal}.py`, then `rm -rf dist`.

## Review & Merge Policy (`full-stop`)

- **Never push directly to `main`** or force-push shared branches. Always open a PR.
- **Stop hook cap**: max `2` automated Stop-hook blocks per session (`scripts/harness_gate.py --stop-hook --max-blocks 2`) to prevent infinite loops.
- **One-shot fresh review**: generate `python3 scripts/harness_gate.py --review-packet` and run at most **one** clean-context subagent review before opening the PR—do not run looping multi-agent debates.
- **Human merge gate**: leave the final merge to the human maintainer once CI checks (`validate`, `studio`, `validate-skill-spec`) pass green.

## Deep References

- Harness 2×2 architecture: `docs/harness-architecture.md`
- Acceptance contract: `harness/acceptance.json`
- Claude Code hooks & deny list: `.claude/settings.json`
- Release & contributor workflow: `CONTRIBUTING.md`
