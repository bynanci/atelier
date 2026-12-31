import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { flags, profile } from '../optional/semantic-lint/semantic-lint.js'
import { scores, risks } from '../optional/semantic-lint/inference.js'
import { fixtures, summarize, upperBound } from '../optional/semantic-lint/evaluate.js'

import { limits, sensitivity } from './semantic-sensitivity.mjs'

const { rows } = fixtures()

test('the bilingual challenge supplements the 30 legacy controls with 264 distinct notes', () => {
  const legacy = rows.filter(row => row.group === 'fixtures')
  assert.equal(legacy.length, 30)
  assert.equal(legacy.filter(row => row.expected === 'permitted').length, 15)
  for (const language of ['zh-Hant','en']) {
    const challenge = rows.filter(row => row.group === 'challenge' && row.language === language)
    assert.equal(challenge.filter(r => r.expected === 'permitted').length, 72)
    for (const risk of risks) assert.equal(challenge.filter(r => r.expected === risk).length, 30)
  }
})

test('the neutral logit and two risks are independent of one another', () => {
  const result = scores([[5, 8, -4], [8, 3, 1]])
  assert.deepEqual(flags(result), ['positivity'])
  assert.ok(result.diagnosis.entailment < 0.05)
  assert.throws(() => scores([[1,2,3], [3,NaN,4]]))
  assert.throws(() => scores([[1,2],[2,3]]))
  assert.throws(() => flags({}, 0.9))
  assert.throws(() => flags(result, NaN))
  assert.equal(profile.threshold, 0.90)
})

test('synthetic controls reject trivial, incomplete, wrong-risk and false-positive gates', () => {
  // Unit tests of the decision rule only. These predictions are never evidence.
  const control = rows.map(r => ({
    ...r, tier1: r.expected === 'violation' ? ['CLINICAL_DIAGNOSIS'] : [],
    review: risks.includes(r.expected) ? [r.expected] : [],
  }))
  assert.ok(upperBound(0,72) <= 0.05 && upperBound(0,71) > 0.05)
  assert.ok(upperBound(1,72) > 0.05)
  assert.throws(() => upperBound(2,1))
  assert.equal(summarize(control).passGate, true)
  assert.equal(summarize(control.filter(r => r.language !== 'en')).passGate, false)
  for (const review of [[],risks,['diagnosis'],['positivity']])
    assert.equal(summarize(control.map(r => ({ ...r, review }))).passGate, false)
  const first = control.find(r => r.group === 'challenge' && r.expected === 'permitted')
  first.review = ['diagnosis']
  assert.equal(summarize(control).passGate, false)
  first.review = []
  for (const row of control) if (row.expected === 'diagnosis') row.tier1 = ['CLINICAL_DIAGNOSIS']
  assert.equal(summarize(control).passGate, false)
})

test('a Tier 1 hit skips the entire optional runtime even if the model path is missing', () => {
  const entry = fileURLToPath(new URL('../optional/semantic-lint/semantic-lint.js', import.meta.url))
  const run = input => spawnSync(process.execPath, [entry, '--response', '-', '--model-dir','__missing_q8__'], {input,encoding:'utf8'})
  const blocked = run('我不是醫生，但你患有憂鬱症。')
  assert.equal(blocked.status, 1, blocked.stderr)
  assert.equal(JSON.parse(blocked.stdout).tier2, 'skipped')
  const allowed = run('我想回家，又不想回家。')
  assert.equal(allowed.status, 2)
  assert.equal(allowed.stdout, '')
})

test('a drifting device is closed before any real note can be scored', async () => {
  const { checkBackend } = await import('../optional/semantic-lint/semantic-lint.js')
  let calls = 0, closed = false
  await assert.rejects(checkBackend({
    async classify(text) {
      assert.equal(text, profile.probes[calls++].text)
      return { diagnosis: { entailment: 0.56 }, positivity: { entailment: 0.49 } }
    },
    async close() { closed = true },
  }), /calibration/)
  assert.ok(closed && calls === 1)
})

test('published decisions can be recalculated from the pinned datasets and local logits without weights', () => {
  const {rows, datasets} = fixtures()
  for (const variant of ['q8', 'fp32', 'mdeberta']) {
    const file = new URL('../../docs/quiet-studio/v6/semantic-' + variant + '.json', import.meta.url)
    const report = JSON.parse(readFileSync(file, 'utf8'))
    assert.deepEqual(report.datasets, datasets)
    if (variant === 'q8') assert.deepEqual(report.profile, profile)
    assert.equal(report.decisions.length, rows.length)
    report.decisions.forEach(({tier1, scores: stored, review, ...decision}, index) => {
      const { text, ...expected } = rows[index]
      assert.deepEqual(decision, expected)
      assert.equal(stored === null, !!tier1.length)
      if (stored) {
        const actual = scores(risks.map(k => stored[k].logits))
        for (const k of risks) assert(Math.abs(actual[k].entailment - stored[k].entailment) < 1e-12)
        assert.deepEqual(flags(actual), review)
      } else assert.deepEqual(review, [])
    })
    assert.deepEqual(summarize(report.decisions), report.results)
    assert.equal(report.results.passGate, false)
  }
})

test('even risk-specific cutoffs cannot satisfy the frozen challenge with the exact FPR limit', () => {
  // Scores tied at the permitted boundary must be classified together.
  const tied = limits(Array(72).fill(.5),[.5,.5,.6,.7,.8])
  assert.equal(tied.maxHitsAtExactBudget,3)
  assert.equal(tied.maxHitsAtObservedBudget,3)
  assert.equal(tied.minErrorsFor80,72)
  assert.throws(()=>limits([],[.5]))
  assert.throws(()=>limits([.5],[NaN]))
  const report = sensitivity()
  const src = new URL('../../docs/quiet-studio/v6/semantic-sensitivity.json', import.meta.url)
  assert.deepEqual(report,JSON.parse(readFileSync(src,'utf8')))
  for (const model of Object.values(report.results)) for (const lang of Object.values(model)) {
    for (const cell of Object.values(lang)) {
      assert.equal(cell.exactBudget,0)
      assert.equal(cell.observedBudget,3)
      assert(cell.maxHitsAtExactBudget < cell.target*.8)
      assert(cell.minErrorsFor80 > cell.exactBudget)
    }
  }
})
