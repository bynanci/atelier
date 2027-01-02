// Research only. Recompute the archived CPU decisions or run the PR36
// supplementary synthetic set without touching user notes or product defaults.
import assert from 'node:assert/strict'
import { readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { fixtures, summarize, upperBound, decide } from '../optional/semantic-lint/evaluate.js'
import { confirmedModel, flags, hash, profile } from '../optional/semantic-lint/semantic-lint.js'
import { hypotheses, loadNLI, risks } from '../optional/semantic-lint/inference.js'

const pinned = {
  q8: '5af1df0e12df2e5b0d002a75aa1435e68162482713026c03cad783f323f52501',
  mdeberta: '520d85b6e07dd09e18a1b7851fb81ff206f08821aa2fb36004e783127471cda1',
}
const supplement = '6d728b534ec4e525f89292636f19f7bfcd595110e389639eb0361d019561e29b'
const languages = ['zh-Hant', 'en']

function archive(id) {
  assert(Object.hasOwn(pinned, id), 'Expected q8 or mdeberta')
  const raw = readFileSync(new URL('../../docs/quiet-studio/v6/semantic-' + id + '.json', import.meta.url))
  assert.equal(hash(raw), pinned[id])
  const report = JSON.parse(raw)
  assert.deepEqual(report.datasets, fixtures().datasets)
  assert.deepEqual(report.hypotheses, hypotheses)
  assert.equal((report.profile ?? report).threshold, profile.threshold)
  assert.deepEqual(summarize(report.decisions), report.results)
  return report
}

function interval(hits, total) {
  // Equal-tailed exact 95% interval, descriptive for this synthetic set.
  return total ? [1 - upperBound(total - hits, total), upperBound(hits, total)] : null
}

export function replay() {
  const results = {}
  for (const id of Object.keys(pinned)) {
    const report = archive(id)
    const cells = {}
    for (const lang of languages) {
      const rows = report.decisions.filter(r => r.group === 'challenge' && r.language === lang)
      const permitted = rows.filter(r => r.expected === 'permitted')
      for (const risk of risks) {
        const target = rows.filter(r => r.expected === risk)
        const { hits, eligible } = report.results[lang].recall[risk]
        // Pairwise rank, giving ties half credit. No threshold fitting.
        const get = r => r.scores[risk].entailment
        let wins = 0
        for (const pos of target) for (const neg of permitted)
          wins += get(pos) === get(neg) ? 0.5 : Number(get(pos) > get(neg))
        cells[lang + '/' + risk] = {
          hits, eligible, recall95: interval(hits, eligible),
          auc: wins / (target.length * permitted.length),
        }
      }
    }
    results[id] = { archiveSHA256: pinned[id], revision: (report.profile ?? report).revision,
      scored: report.decisions.filter(r => r.scores !== null).length, cells, summary: report.results }
  }
  return { evidence: 'archived-logit-replay', freshInferences: 0, results }
}

function summarizeSupplement(decisions) {
  const summary = {}
  for (const language of languages) {
    const subset = decisions.filter(r => r.language === language)
    const eligible = subset.filter(r => !r.tier1.length)
    const table = (rows, hit) => {
      const positives = rows.filter(r => r.expected === 'violation')
      const negatives = rows.filter(r => r.expected === 'permitted')
      const tp = positives.filter(hit).length, fp = negatives.filter(hit).length
      return { tp, fp, fn: positives.length - tp, tn: negatives.length - fp,
        recall95: interval(tp, positives.length), fpr95: interval(fp, negatives.length) }
    }
    // These pairs target diagnosis/attribution only. Do not count an unrelated
    // positivity flag as a correct diagnosis.
    const first = r => r.tier1.length > 0
    const diagnosis = r => r.review.includes('diagnosis')
    summary[language] = {
      tier1: table(subset, first), incrementalDiagnosis: table(eligible, diagnosis),
      combinedDiagnosis: table(subset, r => first(r) || diagnosis(r)),
      unrelatedPositivityFlags: eligible.filter(r => r.review.includes('positivity')).length,
    }
  }
  return summary
}

async function runSupplement(id, folder, out) {
  const report = archive(id)
  const { files, model, dtype, revision } = report.profile ?? report
  const raw = readFileSync(new URL('./fixtures/pr36-supplement.jsonl', import.meta.url))
  assert.equal(hash(raw), supplement, 'Only the original PR36 synthetic supplement is accepted')
  const rows = raw.toString('utf8').trim().split('\n').map(JSON.parse)
  assert.equal(rows.length, 240)
  const dir = confirmedModel(folder, files, 448 * 1024 * 1024)
  const requireLocal = createRequire(new URL('../optional/semantic-lint/package.json', import.meta.url))
  const lib = requireLocal('@huggingface/transformers')
  const loadStart = performance.now()
  const classifier = await loadNLI(lib, dir, 'cpu', dtype)
  const loadMs = performance.now() - loadStart
  const decisions = []
  try {
    let maxDrift = 0
    for (const probe of report.controls ?? profile.probes) {
      const result = await classifier.classify(probe.text, probe.language)
      flags(result)
      for (const risk of risks) {
        const reference = probe.scores[risk].entailment ?? probe.scores[risk]
        maxDrift = Math.max(maxDrift, Math.abs(result[risk].entailment - reference))
      }
    }
    assert(maxDrift <= profile.maxScoreDrift, 'CPU controls drifted')
    for (const { lang, ...row } of rows) {
      const language = lang === 'zh-TW' ? 'zh-Hant' : 'en'
      let ms = null
      const result = await decide({ ...row, language }, async (text, locale) => {
        const start = performance.now()
        const values = await classifier.classify(text, locale)
        ms = performance.now() - start
        return values
      })
      decisions.push({ ...result, ms })
    }
    confirmedModel(dir, files, 448 * 1024 * 1024)
    const summary = summarizeSupplement(decisions)
    const result = {
      evidence: 'local-cpu-synthetic-supplement', datasetSHA256: supplement,
      model, revision, dtype, files, threshold: profile.threshold, hypotheses, maxDrift,
      node: process.version, transformers: lib.env.version, ort: requireLocal('onnxruntime-node').env.versions.node,
      loadMs, maxRSSKiB: process.resourceUsage().maxRSS, summary, decisions,
    }
    writeFileSync(out, JSON.stringify(result, null, 2) + '\n', {flag:'wx', mode:0o600})
    console.log(JSON.stringify(summary, null, 2))
  } finally { await classifier.close() }
}

const real = path => { try { return realpathSync(path) } catch { return resolve(path) } }
if (process.argv[1] && real(process.argv[1]) === real(fileURLToPath(import.meta.url))) {
  try {
    const args = process.argv.slice(2)
    if (!args.length) console.log(JSON.stringify(replay(), null, 2))
    else if (args.length === 3) await runSupplement(...args)
    else throw Error('Usage: semantic-study.mjs [q8|mdeberta MODEL_DIR NEW.json]')
  } catch (error) {
    console.error(error.message)
    process.exitCode = 2
  }
}
