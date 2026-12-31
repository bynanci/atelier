// Offline diagnosis of the frozen scores. Deliberately optimistic on the
// evaluation set, never a calibration method or a new runtime threshold.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { fixtures, upperBound } from '../optional/semantic-lint/evaluate.js'
import { risks, scores } from '../optional/semantic-lint/inference.js'

export function limits(permitted, target) {
  if (!permitted.length || !target.length ||
      [...permitted,...target].some(v => !Number.isFinite(v) || v < 0 || v > 1))
    throw Error('Missing or invalid entailment scores')
  const sorted = permitted.slice().sort((a,b) => b-a)
  // At most k errors ⇒ threshold strictly greater than the (k+1)-th
  // permitted score. Ties at that boundary cannot be split by threshold.
  const maximumHits = k => target.filter(v => v > sorted[k]).length
  const at80 = target.slice().sort((a,b) => b-a)[Math.ceil(.8 * target.length)-1]
  let exactBudget = -1
  while (exactBudget+1 <= permitted.length && upperBound(exactBudget+1, permitted.length) <= .05) exactBudget++
  const observedBudget = Math.floor(.05 * permitted.length)
  return {
    permitted: permitted.length, target: target.length,
    observedBudget, exactBudget,
    maxHitsAtObservedBudget: maximumHits(observedBudget),
    maxHitsAtExactBudget: exactBudget < 0 ? null : maximumHits(exactBudget),
    minErrorsFor80: permitted.filter(v => v >= at80).length,
  }
}

export function sensitivity() {
  const { rows, datasets } = fixtures()
  const results = {}
  for (const id of ['q8','fp32','mdeberta']) {
    const src = new URL('../../docs/quiet-studio/v6/semantic-' + id + '.json', import.meta.url)
    const report = JSON.parse(readFileSync(src,'utf8'))
    assert.deepEqual(report.datasets, datasets)
    assert.equal(report.decisions.length,rows.length)
    const eligible = []
    report.decisions.forEach(({tier1, scores:stored, review, ...item}, i) => {
      const {text,...original} = rows[i]
      assert.deepEqual(item,original)
      if (item.group === 'challenge') {
        assert.deepEqual(tier1,[])
        eligible.push({...item, values:scores(risks.map(r=>stored[r].logits))})
      }
    })
    const result = results[id] = {}
    for (const language of ['zh-Hant','en']) {
      result[language] = {}
      for (const risk of risks) {
        const select = expected => eligible
          .filter(r=>r.language===language && r.expected===expected)
          .map(r=>r.values[risk].entailment)
        result[language][risk] = limits(select('permitted'),select(risk))
      }
    }
  }
  return { datasets, analysis:'independent per-risk thresholds, in-sample upper bounds only', results }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  console.log(JSON.stringify(sensitivity(),null,2))
