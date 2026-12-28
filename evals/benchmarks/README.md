# Evaluating Atelier

For picture comparisons, use the [separate visual study](../visual/README.md). The 24 images do not fill any clean-room text slot. The image runner checks source identity both when preparing the blind packet and when reading decisions.

Start with a description. A finished draft and an account of the choices behind it can follow directly. A request for more information at the end fails the current direct-expression checks. A passing score alone cannot tell whether a reader felt understood.

## What the numbers cover

The eight [gesture cases](../gestures/README.md) run separately with `--gestures`. The Skill format combines 28 + 8 cases in `evals/evals.json`. Neither the added cases nor their synthetic controls enter these scores.

The [current report](BENCHMARK_REPORT.md) and [scorecard](scorecard.json) use the same [28 prompts](../spoken-prompts.jsonl). The set includes 18 descriptions, seven design tasks and three guardrails. The six newest cases (`eval-23` through `eval-28`) include impossible relationships, a correction and a painter's influence on a mark.

| Evidence | Scope | Interpretation |
| --- | --- | --- |
| [Editorial examples](reference-v1.5.jsonl) | 28 responses | One possible answer per case, written with access to the rubric. |
| [Offline studio](studio-v1.5.jsonl) | 18 browser exports | Actual Mode A downloads in Chrome using the last passage alone. The studio has no dialogue history. |
| [Independent review](judge-rubrics.jsonl) | Subjective criteria | Awaiting review. Check how the answer treats ambiguity, the speaker's own words, historical claims and deliberate roughness. |
| Claude, Gemini, GPT | New 28-case runs | All six with/without-Skill slots remain pending. |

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

### Record a clean-room result

Use an explicit JSONL manifest for independent runs. Each row declares one `family` (`gemini`, `claude` or `gpt`), `condition` (`with_skill` or `without_skill`) and a file of 28 responses relative to the manifest. Supply the actual model, client, date, Skill revision and settings. Replace these placeholders with recorded values.

```json
{"family":"claude","condition":"with_skill","model":"<exact model>","date":"<YYYY-MM-DD>","client":"<client version>","revision":"<commit>","settings":{},"responses":"with.jsonl"}
```

Run `python3 scripts/benchmark_evals.py --clean-room dist/evals/runs.jsonl --out-json dist/evals/measured.json --out-md dist/evals/measured.md`. Schema 2 records the dataset, runs and six separate `clean_room` slots. Empty slots have `status: pending` and null scores. A regular `--run` comparison cannot fill a slot. `scripts/run_evals.py --responses` also requires complete coverage unless `--allow-partial` is explicit. Use `--legacy` with either runner only for the frozen 22 responses.

The six current cases `eval-23`–`eval-28` include visible marks, quotations, separate viewer language and privacy checks. `eval-26` also checks the unlit room and denial of sadness. These are language-specific tripwires. An independent reader must still check the meaning, the order of the draft and note, the attribution of each thought and respect for privacy. Do not submit personal material to model reviewers.

## Compare two studio releases

Both runs below came from the **published** standalone HTML files. The table records the same 18 fictional passages with the original v1.5.1 checks. The current rubric adds 19 checks and produces different denominators. The studio has no conversation history. Only the final passage is provided for multi-turn inputs.

| GitHub toolkit | Downloads | Deterministic checks |
| --- | --- | --- |
| [v1.5.0](https://github.com/bynanci/atelier/releases/tag/v1.5.0) | [17 of 18 pass](studio-v1.5.0.jsonl) | 79/80 |
| [v1.5.1](https://github.com/bynanci/atelier/releases/tag/v1.5.1) | [18 of 18 pass](studio-v1.5.jsonl) | 80/80 |

The change in the pass count comes from `eval-19`. The earlier studio missed the tentative-voice check. A request to avoid forced positivity now leads to a suggestion about where the brush could stop and a broken edge left visible. Fourteen of the main readings changed, two other downloads changed only outside that section, and two stayed identical. These are observed differences. Preference is still open.

To reproduce the text, verify the two release archives against GitHub's digest, extract each under `dist/` and run the following in an environment with the browser test driver. Capture files must use new names.

```bash
python3 tests/browser_benchmark.py --studio dist/Atelier-1.5.0/atelier.html --out dist/old.jsonl
python3 tests/browser_benchmark.py --studio dist/Atelier-1.5.1/atelier.html --out dist/new.jsonl
python3 scripts/benchmark_evals.py --allow-partial \
  --run "Studio v1.5.0=dist/old.jsonl" --run "Studio v1.5.1=dist/new.jsonl"
```

## Blind review with reversed positions

This optional, offline tool is for reviewers. Nothing is added to the drawing workflow. It presents each prompt twice, swaps the answers, shuffles both rounds and uses anonymous IDs. The source mapping is saved separately. A reviewer can prefer A or B, mark a tie or abstain.

```bash
python3 scripts/eval_2afc.py prepare --mode A --judge human \
  --run "studio:1.5.0=evals/benchmarks/studio-v1.5.0.jsonl" \
  --run "studio:1.5.1=evals/benchmarks/studio-v1.5.jsonl" \
  --out dist/reading
```

Give a reader **only `review.html`**. It supports Traditional Chinese and English. Progress is held in the tab. Save it before closing, then reopen the same file and load the saved decisions. A fresh preparation generates different anonymous IDs. Keep `mapping.json` with the organiser. The review page never receives this file.

For a cross-family comparison, supply two `FAMILY:LABEL=PATH` arguments, omit `--mode` for all 28 cases and specify an independent `--judge`. For example, use `gpt` and `claude` as the two sources and `gemini` as the judge. Use the same family twice with distinct labels for a with-Skill comparison, and a third party as reviewer. The program checks declared family names at preparation and scoring. It cannot verify the origin of a supplied answer. Editorial examples have no independent model attribution and are reserved for human review.

For model review, provide **one line of `review.jsonl` at a time**, in independent contexts. The file contains no assignments, labels or paths. Answers are preserved verbatim, including any self-identification in the text. Use only fictional prompts, check for leaked names, and record model IDs and settings separately. Return just `{"id":"<anonymous id>","choice":"A"}` or the same structure with `B`, `tie` or `skip`.

```bash
python3 scripts/eval_2afc.py score --mapping dist/reading/mapping.json \
  --decisions dist/atelier-decisions.jsonl > dist/reading/result.json
```

Every ID needs one decision. Each prompt counts at most once. Choosing the same side after reversal is a disagreement. Any skipped reading removes that pair from the preference calculation. A tie in both orders counts as half a point per answer. The first share uses only consistent pairs, with a descriptive 95% interval from 1,000 resamples of whole prompts. Review the agreement, coverage and per-prompt results alongside the share. Small or selective samples cannot establish a general ranking. Pairwise choices do not fill the outstanding rubric scores.

The Decide-Only model prompt requests a single JSON decision without a rationale. For the two candidates the fitted Bradley–Terry difference is `ln((wins + ties/2 + 0.5) / (losses + ties/2 + 0.5))`. Half a win per side keeps unanimous votes finite. The equivalent Elo gap uses `400 log10(odds)`, centred on 1500. These are pair-specific estimates. A seeded bootstrap resamples the consistent prompts, preserving each swap, and transforms the 2.5% and 97.5% endpoints for both measures. No stable prompts means no rating. Fewer than two means no interval. Verify with `python3 scripts/eval_2afc.py --self-test`.

## Check a human trace locally

Use aligned, same-size images and a binary mask. Paint the trace **and a small margin of paper around it white** (Ω_edit). Black protects the rest (Ω_non). This tests the trace itself. If the background is expected to change, compare registered layers or equivalent composites first. The tool never registers, resizes or uploads an image.

```bash
python3 scripts/audit_no_beautification.py --self-test
python3 -m venv evals/.venv
evals/.venv/bin/python -m pip install -r evals/requirements-eval.txt
evals/.venv/bin/python scripts/audit_no_beautification.py --original raw.png --edited output.png --mask trace.png
```

Python alone reads binary P5/P6 at 8 bits. Optional Pillow reads PNG and JPEG, compositing transparency on white. Use a lossless mask. The exit code is 0 for a pass, 1 for an audit finding and 2 for invalid inputs. Protected RGB samples must meet mean SSIM 0.99 and worst 8×8 window 0.85. On white-mask samples the residual `I − Gσ * I` uses a renormalised 3×3 Gaussian. Require a mean square energy ratio of 0.75–1.25 and cosine alignment of at least 0.90. A flat mask with no original residual supplies no evidence. Thresholds are configurable review aids, sensitive to compression and registration.

For optional `--lpips` install `lpips==0.1.4` and a matched CPU torch/torchvision pair inside `evals/.venv`. Place the [official AlexNet weights](https://download.pytorch.org/models/alexnet-owt-7be5be79.pth) in `torch.hub.get_dir()/checkpoints/` beforehand. The script verifies both weight files, never fetches them and fails explicitly if requested weights are absent. The edit region is filled identically in both inputs. LPIPS is a distance, so lower is better (`--lpips-max 0.03`). It supplements the SSIM floor. Use inputs at least 64×64.

## Promptfoo routing regression

From the repository root, use Node 24 and a clean test account/profile without other installed Skills or project settings.

```bash
cd evals
export PROMPTFOO_DISABLE_TELEMETRY=1 PROMPTFOO_DISABLE_UPDATE=1
npm install --no-package-lock
npm run check
# Live calls only after configuring and authorising the providers
npm run routing
```

`check` stages a separate project copy per client under `.routing/` and verifies all positive and negative assertions with synthetic tool traces. It needs no keys. `routing` runs [promptfoo.yaml](../promptfoo.yaml) serially with no response cache. Provide `ANTHROPIC_API_KEY`, `OPENAI_API_KEY` and an authenticated OpenCode provider/default model. Set provider model IDs in the YAML when collecting reproducible data. A live run sends fictional prompts and potentially Skill contents to the configured services and may incur charges. Keep workspaces free of private files. Do not commit credentials, outputs or local copies.

The four positive and three near-miss cases run on each client. Claude and OpenCode report Skill calls. Codex infers use from reading the staged `.agents/skills/atelier/SKILL.md`. Check a positive control before trusting negative cases on a new client. Missing traces, provider errors and unrun combinations provide no evidence of routing. No language model grades these assertions. CI needs none of these dependencies.

## Historical comparison

The [v1.4 report](BENCHMARK_REPORT-v1.4.md), [scorecard](scorecard-v1.4.json) and [22 prompts](spoken-prompts-v1.4.jsonl) preserve an earlier rubric that rewarded a closing question. That run cannot establish current behaviour. `--self-test` also checks the earlier reference, recorded Gemini answers and eight negative controls. To score the two full historical runs again, use

```bash
python3 scripts/benchmark_evals.py --legacy \
  --run "Historical reference=evals/benchmarks/reference-baseline.jsonl" \
  --run "Historical Gemini=evals/benchmarks/live-gemini-run.jsonl"
```
