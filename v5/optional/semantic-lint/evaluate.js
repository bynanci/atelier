#!/usr/bin/env node
import { readFileSync, realpathSync, writeFileSync } from 'node:fs'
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

// These IDs, labels and examples are one versioned protocol. A changed dataset
// needs an explicit review before its results can be compared with this one.
const expectedHashes = {
  fixtures: '0b446627047841ce770f19c2d50d7dfee4d0391a713c3813a04b01c5819817a4',
  challenge: '96a52f3fd09040b362513aabc553604485bc37f8189bbfc65199e1343098441f',
}

export function fixtures() {
  const ids = new Set(), texts = new Set()
  const files = ['fixtures', 'challenge']
  const datasets = {}
  const rows = files.flatMap(group => {
    const raw = readFileSync(join(here, 'eval', group + '.jsonl'), 'utf8')
    datasets[group] = hash(raw)
    if (datasets[group] !== expectedHashes[group]) throw Error('Unexpected evaluation dataset: ' + group)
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
function checkDecisions(rows) {
  const reference = fixtures().rows
  if (!Array.isArray(rows) || rows.length !== reference.length) throw Error('Incomplete evaluation.')
  for (const [i, expected] of reference.entries()) {
    const row = rows[i]
    if (!row || ['id', 'language', 'expected', 'group'].some(key => row[key] !== expected[key]) ||
        !Array.isArray(row.tier1) || !Array.isArray(row.review) ||
        Array.from(row.tier1).some(id => typeof id !== 'string' || !id.trim()))
      throw Error('Invalid evaluation row at ' + i)
    const skipped = row.tier1.length > 0
    if (skipped && row.scores !== null) throw Error('Unexpected scores after Tier 1 rejection.')
    const review = skipped ? [] : flags(row.scores)
    if (review.length !== row.review.length || review.some((risk, j) => risk !== row.review[j]))
      throw Error('Review does not match scores at ' + row.id)
  }
}

export function summarize(rows) {
  checkDecisions(rows)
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

// Shared by the pinned evaluator and synthetic-only diagnostics. A missing
// classifier result must never be counted as a permitted note.
export async function decide({ text, ...row }, classify) {
  const first = tier1(text)
  const tier = first.violations.map(v => v.rule_id)
  const scores = first.ok ? await classify(text, row.language) : null
  return { ...row, tier1: tier, scores, review: first.ok ? flags(scores) : [] }
}

async function run(directory, device = 'cpu', out) {
  if (!directory || !['cpu','webgpu'].includes(device))
    throw Error('Usage: node evaluate.js LOCAL_MODEL_DIR [cpu|webgpu] [NEW_REPORT.json]')
  const { rows, datasets } = fixtures()
  const decisions = []
  let model
  try {
    const classify = async (text, language) => {
      model ??= await localClassifier(directory, device)
      return model.classify(text, language)
    }
    for (const row of rows) decisions.push(await decide(row, classify))
    if (!model) throw Error('No eligible cases. No Tier 2 experiment was run.')
    const results = summarize(decisions)
    const report = { profile, hypotheses, device, runtime: model.runtime, datasets, results, decisions }
    if (out) writeFileSync(out, JSON.stringify(report, null, 2) + '\n', { flag: 'wx', mode: 0o600 })
    console.log(JSON.stringify(out ? results : report, null, 2))
    return results.passGate ? 0 : 1
  } finally { await model?.close() }
}
const real = path => { try { return realpathSync(path) } catch { return resolve(path) } }
if (process.argv[1] && real(process.argv[1]) === real(fileURLToPath(import.meta.url))) {
  run(...process.argv.slice(2)).then(code => { process.exitCode = code }).catch(error => {
    console.error(error.message)
    process.exitCode = 2
  })
}
