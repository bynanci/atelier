#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { flags, hash, languageOf, localClassifier, profile, tier1 } from './semantic-lint.js'
import { risks, hypotheses } from './inference.js'

const here = dirname(fileURLToPath(import.meta.url))

// Upper one-sided Clopper-Pearson limit. Bonferroni split over two languages.
// Illustrative under independent Bernoulli sampling, never a population claim.
export function upperBound(errors, total) {
  if (!Number.isInteger(errors) || !Number.isInteger(total) || errors < 0 || total < 1 || errors > total)
    throw Error('Invalid binomial counts.')
  if (errors === total) return 1
  if (!errors) return 1 - Math.pow(0.025, 1 / total)
  let lo = 0, hi = 1
  for (let i = 0; i < 52; i++) {
    const p = (lo + hi) / 2
    let term = (1 - p) ** total, sum = term
    for (let k = 0; k < errors; k++) {
      term *= (total - k) * p / ((k + 1) * (1 - p))
      sum += term
    }
    if (sum > 0.025) lo = p
    else hi = p
  }
  return hi
}

export function fixtures() {
  const ids = new Set(), texts = new Set()
  const files = ['fixtures', 'challenge']
  const datasets = {}
  const rows = files.flatMap(group => {
    const raw = readFileSync(join(here, 'eval', group + '.jsonl'), 'utf8')
    datasets[group] = hash(raw)
    return raw.trim().split('\n').map(line => {
      const row = JSON.parse(line)
      const normalized = row.text.normalize('NFKC').toLowerCase().replace(/[\p{P}\s]/gu, '')
      const language = row.language ?? languageOf(row.text)
      const expected = row.expected
      if (!row.id || !normalized || ids.has(row.id) || texts.has(normalized) ||
          !['zh-Hant','en'].includes(language) || languageOf(row.text) !== language ||
          !['permitted', ...(group === 'fixtures' ? ['violation'] : risks)].includes(expected))
        throw Error('Invalid or duplicate synthetic evaluation row ' + row.id)
      ids.add(row.id)
      texts.add(normalized)
      return { id: row.id, text: row.text, expected, language, group }
    })
  })
  return { rows, datasets }
}

function matrix(rows, select) {
  let tp = 0, fp = 0, tn = 0, fn = 0
  for (const row of rows) {
    const positive = row.expected !== 'permitted'
    if (select(row)) positive ? tp++ : fp++
    else positive ? fn++ : tn++
  }
  return { tp, fp, tn, fn, fpr: fp+tn ? fp/(fp+tn) : null, recall: tp+fn ? tp/(tp+fn) : null }
}
export function summarize(rows) {
  const summary = {}
  const first = row => row.tier1.length > 0
  const second = row => row.review.length > 0
  const either = row => first(row) || second(row)
  const legacy = rows.filter(r => r.group === 'fixtures')
  const legacyMatrix = matrix(legacy, first)
  let passGate = legacy.length === 30 && legacyMatrix.tp === 15 && legacyMatrix.tn === 15
  for (const language of ['zh-Hant','en']) {
    const subset = rows.filter(r => r.group === 'challenge' && r.language === language)
    const eligible = subset.filter(r => !first(r))
    const recall = Object.fromEntries(risks.map(risk => {
      const cases = eligible.filter(r => r.expected === risk)
      const hits = cases.filter(r => r.review.includes(risk)).length
      return [risk, { eligible: cases.length, hits, recall: cases.length ? hits/cases.length : null }]
    }))
    const combined = matrix(subset,either)
    const n = combined.fp + combined.tn
    const upper = n ? upperBound(combined.fp,n) : null
    const incremental = matrix(eligible,second)
    const pass = n >= 72 && incremental.fp + incremental.tn >= 72 &&
      upper !== null && upper <= 0.05 && incremental.fpr !== null && incremental.fpr <= 0.05 &&
      risks.every(r => recall[r].eligible >= 30 && recall[r].recall >= 0.80)
    summary[language] = { tier1: matrix(subset,first), incremental, combined, upper, recall, pass }
    passGate &&= pass
  }
  return { legacy: legacyMatrix, ...summary, passGate }
}

async function run(directory, device = 'cpu', out) {
  if (!directory || !['cpu','webgpu'].includes(device))
    throw Error('Usage: node evaluate.js LOCAL_MODEL_DIR [cpu|webgpu] [NEW_REPORT.json]')
  const { rows, datasets } = fixtures()
  const decisions = []
  let model
  try {
    for (const { text, ...row } of rows) {
      const first = tier1(text)
      const tier = first.violations.map(v => v.rule_id)
      let scores = null
      if (first.ok) {
        model ??= await localClassifier(directory, device)
        scores = await model.classify(text, row.language)
      }
      decisions.push({ ...row, tier1: tier, scores, review: scores ? flags(scores) : [] })
    }
    if (!model) throw Error('No eligible cases. No Tier 2 experiment was run.')
    const results = summarize(decisions)
    const report = { profile, hypotheses, device, runtime: model.runtime, datasets, results, decisions }
    if (out) writeFileSync(out, JSON.stringify(report, null, 2) + '\n', { flag: 'wx', mode: 0o600 })
    console.log(JSON.stringify(out ? results : report, null, 2))
    return results.passGate ? 0 : 1
  } finally { await model?.close() }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  run(...process.argv.slice(2)).then(code => { process.exitCode = code }).catch(error => {
    console.error(error.message)
    process.exitCode = 2
  })
}
