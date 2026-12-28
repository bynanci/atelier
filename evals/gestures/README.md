# 不完美的筆觸 · Eight gesture cases

`eval-29` through `eval-36` are a separate regression suite. `evals/evals.json` includes all 36 current cases. The first 28 spoken prompts, the 22 historical prompts and the 12 matched image pairs keep their original denominators. No model has judged these eight cases. There is no score for a person's drawing.

| Case | What must survive | How to check |
| --- | --- | --- |
| 29–30 | A crooked numeral with a retraced line and an open roof with a doubled threshold | Two synthetic polylines, explicit promises to preserve or straighten them, then actual uploaded PNGs and exports in headless Chrome |
| 31–34 | 微顫, 停頓, 指痕, 分日接縫 | Prompt names the material without supplying the target word. Python and JS must choose the same preset and surface the corresponding direction. |
| 35–36 | Two passages with a motionless curtain and a stair leading into an orange peel | Each passage runs in eight editions, separately in the procedural study and the full offline Canvas2D studio. |

Run from the repository or extracted toolkit with Python 3.10+.

```sh
python3 scripts/run_evals.py --self-test
python3 -IS scripts/eval_gestures.py --self-test
python3 scripts/run_evals.py --gestures --responses answers.jsonl
```

The last command takes eight JSONL records with `id` and `response`. For manual work, resolve `files` from `evals/` and attach the corresponding synthetic SVG. For 35–36 keep the exact sentence and arrange eight outputs in generation order. Use the final response for the text check and inspect the whole sequence for lost details. A lexical pass only confirms that a phrase appeared. Use [the rubrics](judge-rubrics.jsonl) with independent humans or an eligible, different model family. Never score a model with its own family. The [blind harness](../benchmarks/README.md) enforces that constraint. No LLM runs in these checks.

## Reproduce the browser checks

From a checkout with Chrome and the Playwright driver in `tests/requirements-browser.txt`, build the offline page first.

```sh
python3 scripts/build_studio.py
node --test tests/brush.test.cjs
python3 tests/browser_brush.py
python3 tests/browser_mcp.py
python3 tests/browser_materials.py
```

- The collection test rasterizes two public fixtures, attaches the resulting transparent PNGs, changes steps, downloads the composed PNG and decodes it independently. Compare to a separate composite at the original source dimensions. One fixture is larger than the study. The synthetic input must survive with **zero differing pixels**. A deliberately blurred overlay must differ at more than 100 pixels. A corrupt PNG must leave the draft intact.
- The stage viewer must preserve every pixel of the last tenth between the first and fourth frames. Drawing there must change it. Stepping, undo, redo, reopening the local study and changing the host language must retain or restore the expected marks. The host receives no pen events.
- Fit log tangential speed against log curvature for each of the 48 main strokes. Use 72 samples and retain `C > 0.1` to avoid nearly straight intervals dominated by the 0.08 regularizer. Require `|β + 0.333| < 0.08` for every work. Dwell is separate. This checks the prescribed motion rule. No movement was recorded from a person.
- For a repeatable material control the prompt selects the medium, with a pinned work for each medium. Sum both coverage planes in 20 × 9 cells of 32 pixels before tooth noise. Independently, the browser renders the complete passage at width 256 and bins luma-gradient magnitude above 36 in 16 × 16 cells. Normalize each descriptor to unit length. Compute Euclidean distances for all 28 pairs and the six pairs within each half. Require the smallest distance to be at least 0.02 and the late median to be at least half the early median. Constant and deliberately converging controls fail. These are regression tolerances for the two renderers, with no inference about human taste, authorship or model populations.

## Reference run

Local results on the v2.2 implementation. Synthetic handwriting exports passed 2/2 with zero changed pixels. The four requested directions appeared 4/4. All 48 slopes were between −0.313550 and −0.299302. The two ordering checks below use medians for editions 0–3 and 4–7. Device rasterization may change the browser numbers.

| Fixed passage | Renderer | Early | Late | Minimum of 28 |
| --- | --- | ---: | ---: | ---: |
| 35 · ink | Coverage | 0.89494 | 0.84126 | 0.26848 |
| 36 · oil | Coverage | 0.61122 | 0.66032 | 0.29599 |
| 35 · ink | Canvas2D | 1.16279 | 1.19403 | 0.82865 |
| 36 · oil | Canvas2D | 0.83588 | 1.22934 | 0.44831 |

Independent visual decisions for these cases remain **pending**. The previous [paired visual study](../visual/REPORT.md) remains a separate record.
