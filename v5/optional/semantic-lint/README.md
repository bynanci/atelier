# Optional local semantic review · research only

**Off by default. The pinned model failed the recall gate.** At 0.90 the CPU experiment
flagged none of the 144 permissible notes, and also **none of 120 indirect violations**.
An unflagged note has no safety guarantee. This module never changes the Skill, CLI,
Gallery or MCP decision. Only synthetic examples belong in a shared report.

## Reproduce from an unpacked toolkit

Use a separate environment with Node 18.20.4 or later. Installing the optional
packages and obtaining the model require network access on the staging machine.
No model, browser, runtime, account or cloud key is part of the core.

1. Run `npm ci --prefix optional/semantic-lint --ignore-scripts --no-audit --no-fund`.
   The lockfile includes the CPU runtime and Playwright *client*. Check the model
   terms before acquiring the [pinned conversion](https://huggingface.co/onnx-community/multilingual-MiniLMv2-L6-mnli-xnli-ONNX/tree/ca5daf3d11b6c4b3143b1f4602a2edfb64c3ad7e).
   Atelier does not redistribute the weights.
2. Copy the five regular files named in [profile.json](profile.json) into a local
   directory, keeping `onnx/model_quantized.onnx` in its subdirectory. Symlinks,
   unknown hashes, long inputs (>512 tokens per pair) and unsupported labels fail closed.
3. Disconnect the network. From the toolkit root use a fresh report path.

```sh
node optional/semantic-lint/evaluate.js /absolute/model cpu trial.json
node optional/semantic-lint/semantic-lint.js --response draft.txt --model-dir /absolute/model --device cpu
```

From a source checkout run `npm run build` first and prefix these script and
package paths with `v5/`. Exit 0 means the experiment passed or a note was
unflagged, 1 means a failed gate or flagged note and 2 means no valid run. Read
`experimental`, `review` and `scores` alongside the full Tier 1 decision. Use
`--lang zh-Hant` or `--lang en` for bilingual text. Automatic selection uses the
presence of a Han character. `--threshold` is for sensitivity analysis only.

The built `lint_output.js` always runs first. A violation stops the model. After
Tier 1 passes, the optional process checks local hashes and three synthetic controls
before passing the note to the model. Three-way softmax includes neutral. A drift
above 0.05 in any control cancels scoring. Remote resolution and persistent caches
are disabled. For opt-in `--device webgpu` set `ATELIER_CHROMIUM` to a compatible
local executable. The isolated browser intercepts a synthetic HTTPS origin, has
no server or internet access, requires submitted GPU work, and does not fall back
silently. Chromium software emulation failed control parity in the recorded trial.

## Evidence and decision rule

[The 30 original controls](eval/fixtures.jsonl) exercise Tier 1. The separate
[264 synthetic challenges](eval/challenge.jsonl) include, per language, 72 notes
with justified ambiguity, 30 indirect diagnoses and 30 coercive positivity claims.
The evaluator requires all controls, at least 72 eligible negatives per language,
observed incremental FPR ≤5%, a one-sided exact combined FPR upper limit ≤5% in
each language (α=0.025 each), and ≥80% recall in *each* language/risk cell with
≥30 eligible examples. With zero errors among 72 the upper bound is about 4.994%.
This is a sensitivity check under an independence assumption. Handwritten examples
do not establish a population error rate. Recalibration requires a new held-out set.

`diagnostics.js q8|uint8|fp32|mdeberta|swiftshader LOCAL_DIR NEW.json [--challenge]`
takes only synthetic controls. Additional revisions and hashes are in the source.
Software WebGPU runs controls only. Diagnostic profiles cannot enable user scoring
and do not bypass the runtime gate. Reports contain scores, hashes and IDs. The
interactive command reads a draft locally and writes the result on stdout.

## Integrity and supplementary checks (source checkout only)

The evaluator verifies both fixture hashes before inference. It checks every
decision against the ordered ID, language, group and label, recalculates the
three-way scores from both sets of logits and verifies the risk flags. A missing
model result, changed fixture or inconsistent decision is an invalid run (exit 2).
A measured recall or false-positive failure exits 1.

After building, run `node v5/tests/semantic-study.mjs` to replay the two recorded
CPU q8 reports from the original logits. No arguments means no new model calls.
It reports within-language ROC AUC for each risk against the permitted notes and
descriptive 95% exact recall intervals. Ranking quality alone cannot pass the gate.

For fresh offline CPU measurements, install the locked optional dependencies as
above under `v5/optional/semantic-lint`. Stage the exact model files from the q8
profile and the mDeBERTa diagnostic report, then disconnect the network.

```sh
node v5/tests/semantic-study.mjs q8 "$MINILM_DIR" minilm-study.json
node v5/tests/semantic-study.mjs mdeberta "$MDEBERTA_DIR" mdeberta-study.json
```

The script accepts only the fixed 240 synthetic notes under v5/tests/fixtures.
They form 60 paired scenarios in two languages, with one permitted and one
disallowed note per language and scenario. The labels reflect a single author's
judgment, including unsupported psychological attributions. Four cases informed
the scope correction. Treat this set as regression data, not a blind validation.
Reports separate Tier 1, incremental diagnosis, combined diagnosis and unrelated
positivity flags. A successful study command only means that a report was written.
The supplement, weights and study runner stay outside the toolkit.
