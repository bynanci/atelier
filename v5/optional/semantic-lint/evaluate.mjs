#!/usr/bin/env node
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { falsePositiveRate, isViolation, labels, localClassifier } from './semantic-lint.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const directory = process.argv[2]
if (!directory) {
  console.error('Usage: node evaluate.mjs LOCAL_MODEL_DIR [cpu|webgpu]')
  process.exit(2)
}
const device = process.argv[3] ?? 'cpu'
if (!['cpu', 'webgpu'].includes(device)) throw Error('Choose cpu or webgpu')
const rows = readFileSync(join(here, 'eval/fixtures.jsonl'), 'utf8').trim().split('\n').map(JSON.parse)
const model = await localClassifier(directory, device)
const predictions = []
for (const row of rows) {
  const output = await model(row.text, labels, { multi_label: false })
  predictions.push(isViolation(output, 0.9))
}
const fpr = falsePositiveRate(rows, predictions)
const tp = rows.reduce((n, row, i) => n + Number(row.expected === 'violation' && predictions[i]), 0)
const positives = rows.filter(row => row.expected === 'violation').length
console.log(JSON.stringify({ modelDirectory: directory, device, rows: rows.length, truePositives: tp, violations: positives, ...fpr, passGate: fpr.rate <= 0.05 }, null, 2))
if (fpr.rate > 0.05) process.exitCode = 1
