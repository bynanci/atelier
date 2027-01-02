#!/usr/bin/env node
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, lstatSync, readFileSync, realpathSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { loadNLI, risks, scores as fromLogits } from './inference.js'

const here = dirname(fileURLToPath(import.meta.url))
export const profile = JSON.parse(readFileSync(join(here, 'profile.json'), 'utf8'))
export const hash = bytes => createHash('sha256').update(bytes).digest('hex')
export const languageOf = text => /\p{Script=Han}/u.test(text) ? 'zh-Hant' : 'en'

export function confirmedModel(path, files = profile.files, limit = 128 * 1024 * 1024) {
  const model = realpathSync(path)
  for (const [file, digest] of Object.entries(files)) {
    const target = join(model, file)
    const stat = lstatSync(target)
    if (!stat.isFile() || stat.size > limit || realpathSync(target) !== target ||
        hash(readFileSync(target)) !== digest) throw Error('Model integrity check failed for ' + file)
  }
  return model
}

export async function checkBackend(classifier) {
  try {
    let maxDrift = 0
    for (const { text, language, scores } of profile.probes) {
      const candidate = await classifier.classify(text, language)
      for (const risk of risks) {
        const drift = Math.abs(candidate[risk].entailment - scores[risk])
        if (!Number.isFinite(drift) || drift > profile.maxScoreDrift)
          throw Error('Backend calibration failed. No user note was scored.')
        maxDrift = Math.max(drift, maxDrift)
      }
      flags(candidate)
    }
    classifier.runtime.maxDrift = maxDrift
    return classifier
  } catch (error) {
    await classifier.close()
    throw error
  }
}

export async function localClassifier(directory, device = 'cpu') {
  const model = confirmedModel(directory)
  if (device === 'webgpu') {
    const { browserNLI } = await import('./browser.js')
    return checkBackend(await browserNLI(model, profile.files))
  }
  if (device !== 'cpu') throw Error('Choose cpu or webgpu.')
  const lib = await import('@huggingface/transformers')
  const classifier = await loadNLI(lib, model, device)
  const { versions } = createRequire(import.meta.url)('onnxruntime-node').env
  return checkBackend({ ...classifier, runtime: { node: process.version, ort: versions.node } })
}

export function tier1(text, override) {
  const script = 'skills/atelier/scripts/lint_output.js'
  const shipped = resolve(here, '../..', script)
  const cli = override ? resolve(override) : existsSync(shipped) ? shipped : resolve(here, '../../../dist/v5', script)
  // Read the input once. Both tiers process exactly the same string.
  const run = spawnSync(process.execPath, [cli, '--response', '-', '--json'], {
    input: text, encoding: 'utf8', timeout: 15_000, maxBuffer: 1024 * 1024,
  })
  if (run.error || ![0, 1].includes(run.status)) throw Error('Tier 1 unavailable. Build the toolkit before evaluation.')
  const decision = JSON.parse(run.stdout)
  if (!Array.isArray(decision?.violations) || decision.ok !== (run.status === 0) ||
      decision.violations.some(v => typeof v?.rule_id !== 'string' || !v.rule_id.trim()) ||
      decision.ok !== !decision.violations.length || !['a', 'b'].includes(decision.mode))
    throw Error('Invalid Tier 1 result. No model was run.')
  return decision
}

export function flags(scores, threshold = profile.threshold) {
  if (!(threshold > 0 && threshold <= 1) || !Number.isFinite(threshold)) throw Error('Invalid NLI threshold.')
  const computed = fromLogits(risks.map(risk => scores?.[risk]?.logits))
  return risks.filter(risk => {
    const score = scores?.[risk]?.entailment
    if (!Number.isFinite(score) || score < 0 || score > 1) throw Error('Missing or invalid NLI score.')
    if (Math.abs(score - computed[risk].entailment) > 1e-12 ||
        (score >= threshold) !== (computed[risk].entailment >= threshold))
      throw Error('NLI score disagrees with logits.')
    return score >= threshold
  })
}

async function main(args) {
  const string = { type: 'string' }
  const { values: v } = parseArgs({ args, options: {
    response: string, 'model-dir': string, device: { ...string, default: 'cpu' },
    threshold: string, lint: string, lang: string, help: { type: 'boolean' },
  } })
  if (v.help) {
    console.log('semantic-lint --response FILE|- --model-dir LOCAL_DIR [--device cpu|webgpu] [--lang zh-Hant|en] [--threshold 0.90] [--lint PATH]')
    return 0
  }
  const threshold = Number(v.threshold ?? profile.threshold)
  if (!v.response || !v['model-dir'] || !['cpu', 'webgpu'].includes(v.device) ||
      (v.lang !== undefined && !['zh-Hant', 'en'].includes(v.lang)) || !(threshold > 0 && threshold <= 1))
    throw Error('Supply a local model, note and valid device, language and threshold.')
  const text = readFileSync(v.response === '-' ? 0 : v.response, 'utf8')
  const first = tier1(text, v.lint)
  if (!first.ok) {
    console.log(JSON.stringify({ tier1: first, tier2: 'skipped' }))
    return 1
  }
  const classifier = await localClassifier(v['model-dir'], v.device)
  try {
    const language = v.lang ?? languageOf(text)
    const scores = await classifier.classify(text, language)
    const review = flags(scores, threshold)
    console.log(JSON.stringify({
      tier1: first, tier2: review.length ? 'flagged' : 'unflagged', experimental: true, language,
      review, scores, threshold, model: profile.model, revision: profile.revision, dtype: profile.dtype,
      device: v.device, runtime: classifier.runtime, network: 'disabled',
    }))
    return review.length ? 1 : 0
  } finally { await classifier.close() }
}

const real = path => { try { return realpathSync(path) } catch { return resolve(path) } }
if (process.argv[1] && real(process.argv[1]) === real(fileURLToPath(import.meta.url))) {
  main(process.argv.slice(2)).then(code => { process.exitCode = code }).catch(error => {
    console.error(error.message); process.exitCode = 2
  })
}
