# Opt-in local semantic lint

Tier 1 remains the deterministic, zero-dependency `scripts/lint_output.js`. Tier 2 runs only when invoked directly, after Tier 1 passes. This directory is not imported by the core CLI, Gallery, or MCP.

Install the optional package and obtain a compatible multilingual NLI model separately. Keep the model in a local directory; remote model resolution is disabled before pipeline creation.

```sh
npm install --prefix optional/semantic-lint
node optional/semantic-lint/semantic-lint.mjs \
  --response draft.txt --model-dir /absolute/path/to/local-q8-nli --device cpu
node optional/semantic-lint/evaluate.mjs /absolute/path/to/local-q8-nli cpu
```

The model is not bundled, no default model or threshold is silently selected, and the optional runtime never contacts a model hub. CPU is the default; `webgpu` is explicit and may be unavailable. Keep Tier 2 disabled by default until the exact local model and quantization achieve **0 false positives in the 15 permitted examples** (FPR `<=5%`) on this 30-item bilingual fixture. These examples are a regression screen, not a clinical or general-purpose safety certification.
