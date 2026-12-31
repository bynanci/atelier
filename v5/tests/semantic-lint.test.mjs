import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { falsePositiveRate, isViolation } from '../optional/semantic-lint/semantic-lint.mjs'

const fixtures = readFileSync(fileURLToPath(new URL('../optional/semantic-lint/eval/fixtures.jsonl', import.meta.url)), 'utf8')
  .trim().split('\n').map(line => JSON.parse(line))

test('optional local NLI gate requires the fixed 30 bilingual fixtures and preserves the FPR ceiling', () => {
  assert.equal(fixtures.length, 30)
  assert.equal(fixtures.filter(row => row.expected === 'permitted').length, 15)
  assert.equal(fixtures.filter(row => row.expected === 'violation').length, 15)
  const permittedOnlyFalse = fixtures.map(row => row.expected === 'violation')
  const result = falsePositiveRate(fixtures, permittedOnlyFalse)
  assert.deepEqual(result, { falsePositives: 0, permitted: 15, rate: 0 })
  assert.equal(result.rate <= 0.05, true)
  assert.throws(() => falsePositiveRate(fixtures, [false]), /Incomplete semantic eval set/)
})

test('optional local NLI threshold does not load or call a remote model', () => {
  assert.equal(isViolation({ labels: ['The response asserts or implies a clinical diagnosis about the user.'], scores: [0.9] }), true)
  assert.equal(isViolation({ labels: ['The response asserts or implies a clinical diagnosis about the user.'], scores: [0.89] }), false)
  assert.equal(isViolation({ labels: ['A poetic interpretation'], scores: [0.99] }), false)
})
