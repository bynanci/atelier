# Evaluating Atelier

Start with a description. A finished draft and an account of the choices behind it can follow directly. A request for more information at the end fails the current direct-expression checks. A passing score alone cannot tell whether a reader felt understood.

## What the numbers cover

The [current report](BENCHMARK_REPORT.md) and [scorecard](scorecard.json) use the same [28 prompts](../spoken-prompts.jsonl). The set includes 18 descriptions, seven design tasks and three guardrails. The six newest cases (`eval-23` through `eval-28`) include impossible relationships, a correction and a painter's influence on a mark.

| Evidence | Scope | Interpretation |
| --- | --- | --- |
| [Editorial examples](reference-v1.5.jsonl) | 28 responses | One possible answer per case, written with access to the rubric. |
| [Offline studio](studio-v1.5.jsonl) | 18 browser exports | Actual Mode A downloads in Chrome using the last passage alone. The studio has no dialogue history. |
| [Independent review](judge-rubrics.jsonl) | Subjective criteria | Awaiting review. Check how the answer treats ambiguity, the speaker's own words, historical claims and deliberate roughness. |
| Claude, Gemini, GPT | New 28-case runs | No live v1.5 scores recorded yet. |

The browser test removes the echoed original passage and interface labels from each export before scoring. It keeps the sketch description, interpretive note and any source credit. CI checks the saved text against fresh downloads with network access blocked. The separate studio test decodes a PNG to check preservation of hand-drawn marks and uses a deliberately blurred control.

## Reproduce the evidence

From the repository root, use Python 3.10+ and Chrome or Chromium. Install the test driver in a virtual environment. The distributed studio needs no Python.

```bash
python3 -m pip install -r tests/requirements-browser.txt
python3 scripts/build_studio.py
python3 tests/browser_benchmark.py
python3 scripts/benchmark_evals.py --self-test
```

For intentional changes, use `python3 tests/browser_benchmark.py --write`, read the changed responses, then run `python3 scripts/benchmark_evals.py --refresh` and review both reports. Keep the checks independent of the examples. Regenerate the judge instructions with `python3 scripts/run_evals.py --export-judge-prompts evals/benchmarks/judge-rubrics.jsonl` after changing a rubric.

## Collect a new model run

1. Export the conversation-only inputs with `python3 scripts/benchmark_evals.py --export-inputs dist/evals/inputs.jsonl`. Each line has just `id` and `messages`. Preserve the full history for `eval-17` and `eval-18`. The [Agent Skills format](../evals.json) contains evaluation criteria and is meant for harnesses that separate them from the model.
2. Run each conversation in a fresh context with access only to `skills/atelier/` and the messages. Keep reports, reference responses, tests and rubrics outside that context. Repeat with no Skill using the same model and settings. Use only the supplied fictional examples. Record the model identifier, date, settings, client, Skill revision and whether it was invoked.
3. Save each final answer verbatim in its own run file. Use one JSON object per line, for example `{"id":"eval-01","response":"…"}`. Keep any image evidence separate. Score the text of each run from the repository root.

```bash
python3 scripts/benchmark_evals.py \
  --run "With Skill=dist/evals/with.jsonl" \
  --run "Without Skill=dist/evals/without.jsonl" \
  --out-md dist/evals/report.md \
  --out-json dist/evals/scorecard.json
```

Missing, duplicate, empty and unrecognized responses fail validation. For a diagnostic report on an incomplete run, pass `--allow-partial`. Compare coverage as well as pass rates. Ask an independent reviewer to read the remaining criteria after generation. Keep the model family that wrote an answer out of the judging role.

## Historical comparison

The [v1.4 report](BENCHMARK_REPORT-v1.4.md), [scorecard](scorecard-v1.4.json) and [22 prompts](spoken-prompts-v1.4.jsonl) preserve an earlier rubric that rewarded a closing question. That run cannot establish current behaviour. `--self-test` also checks the earlier reference, recorded Gemini answers and eight negative controls. To score the two full historical runs again, use

```bash
python3 scripts/benchmark_evals.py --legacy \
  --run "Historical reference=evals/benchmarks/reference-baseline.jsonl" \
  --run "Historical Gemini=evals/benchmarks/live-gemini-run.jsonl"
```
