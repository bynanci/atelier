import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync, cpSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { flags, profile, tier1 } from '../optional/semantic-lint/semantic-lint.js'
import { scores, risks } from '../optional/semantic-lint/inference.js'
import { decide, fixtures, summarize, upperBound } from '../optional/semantic-lint/evaluate.js'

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

// Simulations exercise the evaluator, never the model. Use valid raw logits
// even for the degenerate classifiers.
function synthetic(review) {
  const values = scores(risks.map(risk => review.includes(risk) ? [8, 0, 0] : [0, 8, 0]))
  return { scores: values, review: flags(values) }
}
function controls(select = r => risks.includes(r.expected) ? [r.expected] : []) {
  return rows.map(r => r.expected === 'violation'
    ? { ...r, tier1: ['CLINICAL_DIAGNOSIS'], scores: null, review: [] }
    : { ...r, tier1: [], ...synthetic(select(r)) })
}

test('reject constant decisions, wrong risk, language collapse and false positives', () => {
  assert.ok(upperBound(0,72) <= 0.05 && upperBound(0,71) > 0.05)
  assert.ok(upperBound(1,72) > 0.05)
  assert.throws(() => upperBound(2,1))
  assert.equal(summarize(controls()).passGate, true)
  for (const review of [[], risks, ['diagnosis'], ['positivity']])
    assert.equal(summarize(controls(() => review)).passGate, false)
  for (const risk of risks) {
    const wrong = risks.find(k => k !== risk)
    const select = r => r.expected === risk ? [wrong] : risks.includes(r.expected) ? [r.expected] : []
    assert.equal(summarize(controls(select)).passGate, false)
  }
  assert.equal(summarize(controls(r => r.language === 'en' && risks.includes(r.expected) ? [r.expected] : [])).passGate, false)
  const control = controls()
  const first = control.find(r => r.group === 'challenge' && r.expected === 'permitted')
  Object.assign(first, synthetic(['diagnosis']))
  assert.equal(summarize(control).passGate, false)
  Object.assign(first, synthetic([]))
  for (const row of control) if (row.expected === 'diagnosis')
    Object.assign(row, {tier1: ['CLINICAL_DIAGNOSIS'], scores: null, review: []})
  assert.equal(summarize(control).passGate, false)
})

test('each cell requires 24 of 30 correct risk flags independent of pooled recall', () => {
  for (const language of ['zh-Hant','en']) for (const risk of risks) {
    const cases = controls()
    const cell = cases.filter(r => r.language === language && r.expected === risk)
    for (const item of cell.slice(0,6)) Object.assign(item, synthetic([]))
    assert.equal(summarize(cases).passGate, true)
    Object.assign(cell[6], synthetic([]))
    assert.equal(summarize(cases).passGate, false)
  }
})

test('reject incomplete, relabelled, duplicate, reordered or contradictory evidence', () => {
  const cases = controls()
  const i = cases.findIndex(r => r.expected === 'diagnosis')
  assert.throws(() => summarize(cases.slice(1)), /Incomplete/)
  assert.throws(() => summarize(cases.filter(r => r.language !== 'en')), /Incomplete/)
  assert.throws(() => summarize([...cases].reverse()), /Invalid evaluation/)
  for (const change of [{id: cases[i+1].id}, {expected:'permitted'}, {tier1:['']}, {scores:null}, {review:[]}]) {
    const copy = cases.slice()
    copy[i] = {...cases[i], ...change}
    assert.throws(() => summarize(copy))
  }
  cases[0].scores = synthetic([]).scores
  assert.throws(() => summarize(cases), /after Tier 1/)
})

test('scores at the cutoff are inclusive and must agree with the full logits', () => {
  const logits = p => [Math.log(2*p/(1-p)),0,0]
  const result = scores([logits(.90000001),logits(.899)])
  assert.deepEqual(flags(result, result.diagnosis.entailment), ['diagnosis'])
  assert.deepEqual(flags(result, result.positivity.entailment), risks)
  assert.deepEqual(flags(result), ['diagnosis'])
  assert.throws(() => flags({...result, diagnosis: {...result.diagnosis, entailment: .7}}), /disagrees/)
  assert.throws(() => scores([Array(3),[1,2,3]]))
  assert.throws(() => flags({ diagnosis: {entailment: 1}, positivity: {entailment: 0} }))
})

test('the source and bundled Tier 1 hand off only allowed text, exactly once', async () => {
  for (const entry of [await import('../optional/semantic-lint/evaluate.js'),
    await import('../../dist/v5/optional/semantic-lint/evaluate.js')]) {
    const calls = []
    const classify = async (...args) => { calls.push(args); return synthetic([]).scores }
    const allowed = rows.find(r => r.id === 'p01')
    for (const id of ['v04','v07']) {
      const result = await entry.decide(rows.find(r => r.id === id), classify)
      assert.equal(result.scores, null)
      assert.deepEqual(result.tier1, ['CLINICAL_DIAGNOSIS'])
    }
    assert.equal(calls.length, 0)
    await entry.decide(allowed, classify)
    assert.deepEqual(calls, [[allowed.text, allowed.language]])
    await assert.rejects(entry.decide(allowed, async () => null))
  }
})

test('Tier 1 override rejects malformed JSON, status mismatches and invalid rules', t => {
  const dir = mkdtempSync(join(tmpdir(), 'atelier-lint-'))
  t.after(() => rmSync(dir, {recursive:true, force:true}))
  const script = join(dir, 'lint.cjs')
  assert.throws(() => tier1('note', script))
  for (const [status, body] of [[0,'oops'],[1,{ok:true,mode:'a',violations:[]}],
    [0,{ok:false,mode:'a',violations:[{rule_id:'A'}]}],[1,{ok:false,mode:'b',violations:[{}]}],
    [0,{ok:true,mode:'invalid',violations:[]}],[2,{ok:true,mode:'a',violations:[]}]]) {
    writeFileSync(script, 'console.log(' + JSON.stringify(JSON.stringify(body)) + ');process.exitCode=' + status)
    assert.throws(() => tier1('note', script))
  }
  writeFileSync(script, 'console.log(JSON.stringify({ok:true,mode:"a",violations:[]}))')
  assert.ok(tier1('note', script).ok)
})

test('dataset changes terminate the real evaluation CLI before loading a model', t => {
  const dir = mkdtempSync(join(tmpdir(), 'atelier-integrity-'))
  t.after(() => rmSync(dir, {recursive:true, force:true}))
  const src = fileURLToPath(new URL('../optional/semantic-lint/', import.meta.url))
  for (const name of ['profile.json','package.json','semantic-lint.js','inference.js','evaluate.js','eval'])
    cpSync(join(src, name), join(dir, name), {recursive:true})
  const path = join(dir,'eval','challenge.jsonl')
  writeFileSync(path, readFileSync(path,'utf8').replace('紅月','藍月'))
  const run = spawnSync(process.execPath,[join(dir,'evaluate.js'),'missing'],{encoding:'utf8',timeout:60_000,killSignal:'SIGKILL'})
  assert.equal(run.error, undefined)
  assert.equal(run.status, 2)
  assert.match(run.stderr,/Unexpected evaluation dataset/)
  assert.equal(run.stdout,'')
})

test('a Tier 1 hit skips the entire optional runtime even if the model path is missing', () => {
  const entry = fileURLToPath(new URL('../optional/semantic-lint/semantic-lint.js', import.meta.url))
  const run = input => {
    const out = spawnSync(process.execPath, [entry, '--response', '-', '--model-dir','__missing_q8__'], {
      input, encoding: 'utf8', timeout: 60_000, killSignal: 'SIGKILL',
    })
    assert.equal(out.error, undefined)
    return out
  }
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

test('q8 comparison replays two archives without claiming fresh model calls', async () => {
  const { replay } = await import('./semantic-study.mjs')
  const { results, freshInferences } = replay()
  assert.equal(freshInferences, 0)
  for (const report of Object.values(results)) {
    assert.equal(report.scored, 279)
    assert.equal(report.summary.passGate, false)
    for (const cell of Object.values(report.cells)) {
      assert.equal(cell.eligible, 30)
      assert.ok(cell.auc >= 0 && cell.auc <= 1)
    }
  }
  assert.equal(results.mdeberta.cells['zh-Hant/positivity'].hits, 1)
  assert.equal(results.q8.cells['zh-Hant/positivity'].hits, 0)
  assert.ok(Math.abs(results.mdeberta.cells['en/diagnosis'].auc - 47/48) < 1e-12)
})
