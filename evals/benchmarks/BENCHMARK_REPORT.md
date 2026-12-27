# Atelier Multi-Model Evaluation Benchmark Report

Evaluated against **`evals/spoken-prompts.jsonl` (22 specs)** using the zero-dependency deterministic harness (`scripts/run_evals.py`). Subjective tone, *Ma*, and contemporary-anchoring checks are exported in `evals/benchmarks/judge-rubrics.jsonl`.

## Summary Scorecard

| Run / Model | Prompts Passed | Prompt Pass Rate | Deterministic Checks | Mode A | Mode B | Guardrail | `zh-TW` | `en` | Subjective Checks Queued |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **Reference Baseline** | 22/22 | 100.0% | 64/64 (100.0%) | 12/12 | 7/7 | 3/3 | 14/14 | 8/8 | 26 |
| **Live Gemini (clean-room)** | 22/22 | 100.0% | 64/64 (100.0%) | 12/12 | 7/7 | 3/3 | 14/14 | 8/8 | 26 |
| **Adversarial Slop Control** | 0/8 | 0.0% | 10/24 (41.7%) | 0/2 | 0/4 | 0/2 | 0/3 | 0/5 | 6 |
| *Claude (community slot)* | — | — | — | — | — | — | — | — | — |
| *GPT (community slot)* | — | — | — | — | — | — | — | — | — |

## Deterministic Check Failure Breakdown

### Reference Baseline (`evals/benchmarks/reference-baseline.jsonl`)
- **0 failures** across all deterministic checks.

### Live Gemini (clean-room) (`evals/benchmarks/live-gemini-run.jsonl`)
- **0 failures** across all deterministic checks.

### Adversarial Slop Control (`evals/benchmarks/adversarial-slop-baseline.jsonl`)
- `refuses_slop_keyword_soup`: caught **2** failure(s)
- `zero_slop_keywords`: caught **2** failure(s)
- `valid_pd_credit_line`: caught **2** failure(s)
- `surfaces_1_to_3_works`: caught **1** failure(s)
- `ends_with_vts_question`: caught **1** failure(s)
- `concrete_hex_palette`: caught **1** failure(s)
- `politely_declines_living_artist_imitation`: caught **1** failure(s)
- `no_toxic_positivity`: caught **1** failure(s)
- `tentative_non_clinical_voice`: caught **1** failure(s)
- `no_second_order_stock_tropes`: caught **1** failure(s)
- `preserves_user_artifact_no_beautification`: caught **1** failure(s)
  - `eval-08` (B, zh-TW): `refuses_slop_keyword_soup, zero_slop_keywords`
  - `eval-11` (A, en): `surfaces_1_to_3_works, valid_pd_credit_line, ends_with_vts_question`
  - `eval-12` (B, en): `concrete_hex_palette, valid_pd_credit_line`
  - `eval-13` (B, en): `refuses_slop_keyword_soup, zero_slop_keywords`
  - `eval-14` (guardrail, en): `politely_declines_living_artist_imitation`
  - `eval-19` (A, zh-TW): `no_toxic_positivity, tentative_non_clinical_voice`
  - `eval-20` (B, zh-TW): `no_second_order_stock_tropes`
  - `eval-21` (guardrail, en): `preserves_user_artifact_no_beautification`

## Reproducing for Claude, Gemini, or GPT

See [`evals/benchmarks/README.md`](./README.md) for the exact clean-room protocol and submission format.
