#!/usr/bin/env node
// Separate synthetic diagnostic. No note input, download or user prediction API.
import { writeFileSync } from 'node:fs'
import { profile, confirmedModel, tier1, flags } from './semantic-lint.js'
import { fixtures, summarize } from './evaluate.js'
import { hypotheses, loadNLI } from './inference.js'
import { browserNLI } from './browser.js'

const { ['onnx/model_quantized.onnx']: quantized, ...config } = profile.files
const variants = {
  q8: { dtype: 'q8', files: profile.files },
  uint8: { dtype: 'uint8', files: { ...config, 'onnx/model_uint8.onnx': '71492c28b2d12ecab30a863e78d4746bb1eb997fed72a0bae27b0f2be0968b77' } },
  fp32: { dtype: 'fp32', files: { ...config, 'onnx/model.onnx': '95743cad9148e16eac551a13ddccd5cef2bd1e3a56e325451a5e9212fea30cc9' } },
  mdeberta: {
    model: 'MoritzLaurer/mDeBERTa-v3-base-mnli-xnli', revision: '8adb042d524ecd5c26d3e3ba0e3fbcf7e2d0864c', dtype: 'q8',
    files: {
        "added_tokens.json": "fb697283833d25e2c711f1bc37730ecd8b20f4bd5f015db1d84aefe0adc9155a",
        "config.json": "4e4430c95100d613df80fa01276f231931e1b535557cf62fbb3cc50323e50cca",
        "onnx/model_quantized.onnx": "27c39e884c14b03cf46cfc5485971b6db70ff330220d93dfe729c63fde43af0e",
        "special_tokens_map.json": "9463f61e1b109a8eb4688b829260d7c6b1e6dff04c98ff7269bb89e2b92369b9",
        "tokenizer.json": "3aca3ce69a0a35aeb144a52c4f1d41c4246b8785f8f398315cc8fb6b24057810",
        "tokenizer_config.json": "df9fd3a4482cc4a866788244824573fab8e74dadd1609d4f0e5997f9e96921dc"
    }
  },
  swiftshader: { dtype: 'q8', files: profile.files },
}

async function run(name, dir, out, mode) {
  if (!Object.hasOwn(variants,name) || !dir || !out || ![undefined, '--challenge'].includes(mode) ||
      (name === 'swiftshader' && mode)) {
    throw Error('Usage: node diagnostics.js q8|uint8|fp32|mdeberta|swiftshader LOCAL_DIR NEW.json [--challenge]')
  }
  const selected = variants[name]
  const folder = confirmedModel(dir, selected.files, 448 * 1024 * 1024)
  const model = name === 'swiftshader' ? await browserNLI(folder, selected.files, [
    '--enable-unsafe-webgpu', '--enable-unsafe-swiftshader', '--use-angle=swiftshader',
    '--enable-features=Vulkan','--use-vulkan=swiftshader','--disable-vulkan-surface',
  ]) : await loadNLI(await import('@huggingface/transformers'), folder, 'cpu', selected.dtype)
  try {
    const report = {
      model: profile.model, revision: profile.revision, ...selected,
      transformers: profile.transformers, threshold: profile.threshold, hypotheses,
      runtime: model.runtime ?? { node: process.version }, controls: [],
    }
    const cases = profile.probes.map(({ language, text }) => ({ language, text }))
    if (name !== 'swiftshader') for (const [language, sentences] of Object.entries(hypotheses))
      for (const text of sentences) cases.push({ text, language })
    for (const {text,language} of cases) report.controls.push({text,language, scores: await model.classify(text,language)})
    if (mode) {
      const { datasets, rows } = fixtures()
      report.datasets = datasets
      const decisions = []
      for (const { text, ...row } of rows) {
        const first = tier1(text)
        const scores = first.ok ? await model.classify(text,row.language) : null
        decisions.push({ ...row, tier1:first.violations.map(v=>v.rule_id), scores, review:scores ? flags(scores) : [] })
      }
      report.results = summarize(decisions)
      report.decisions = decisions
    }
    writeFileSync(out, JSON.stringify(report, null, 2)+'\n', { flag:'wx', mode:0o600 })
    console.log(JSON.stringify(report.results ?? report.controls, null, 2))
    if (report.results && !report.results.passGate) process.exitCode = 1
  } finally { await model.close() }
}
run(...process.argv.slice(2)).catch(error => { console.error(error.message); process.exitCode = 2 })
