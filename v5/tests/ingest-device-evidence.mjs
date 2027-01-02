#!/usr/bin/env node
// No npm install is needed to check an evidence file in a source checkout.
import { readFileSync, writeFileSync, renameSync, unlinkSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { aacProfiles, playbackStages, wetShaderProfiles, adapterName, softwareName, schema, version, swatchLimit, seekLimitMs } from '../web/device-rules.js'
import { wetVerdict } from '../web/device-verdict.js'

const matrixSchema = 'atelier.hardware-matrix.v1'
function requireValue(ok, field) {
  if (!ok) throw Error('Invalid or missing ' + field)
}

// Reconstruct from named fields at every level. Never echo an unknown key,
// driver string or source path into the public report or a CI error.
function fields(value, names, optional = []) {
  requireValue(value && typeof value === 'object' && !Array.isArray(value), 'object')
  const out = {}
  for (const key of [...names, ...optional]) {
    if (Object.hasOwn(value, key)) out[key] = value[key]
    else requireValue(optional.includes(key), key)
  }
  requireValue(Object.keys(out).length === Object.keys(value).length, 'unrecognised field')
  return out
}

function platform(raw) {
  const p = fields(raw, ['os', 'browser', 'adapter', 'isSoftwareAdapter'])
  requireValue(typeof p.os === 'string' && /^(?:macOS|Windows|Linux|Android|iOS|iPadOS)$/.test(p.os), 'platform.os')
  requireValue(typeof p.browser === 'string' && /^(?:Safari|Chrome|Chromium|Firefox|Edge) \d{1,3}(?:\.(?:\d{1,3}|x)){0,2}$/.test(p.browser), 'platform.browser')
  requireValue(typeof p.adapter === 'string' && p.adapter.length > 0 && p.adapter.length <= 64, 'platform.adapter')
  const info = {description:p.adapter}
  requireValue(p.isSoftwareAdapter === false && !softwareName(info), 'physical GPU (software adapter)')
  requireValue(adapterName(info) === p.adapter, 'platform.adapter model')
  return p
}

const ms = n => Number.isFinite(n) && n >= 0
function wetfield(raw, format) {
  const w = fields(raw, ['format','width','height','warmupSteps','measuredSteps',
    'p50Ms','p95Ms','readbackMs','bufferBytesEstimate','deviceLost'], ['shaderProfile'])
  requireValue(w.format === format && w.width === 1920 && w.height === 1080, '1080p ' + format)
  // Older v1 reports did not record the shader profile. Never infer one for
  // them. New reports use a closed vocabulary so A/B retests stay comparable.
  if ('shaderProfile' in w) requireValue(wetShaderProfiles.includes(w.shaderProfile), 'shaderProfile')
  requireValue(Number.isSafeInteger(w.warmupSteps) && w.warmupSteps >= 30, 'warmupSteps')
  requireValue(Number.isSafeInteger(w.measuredSteps) && w.measuredSteps >= 120, 'measuredSteps')
  requireValue(typeof w.deviceLost === 'boolean', 'deviceLost')
  requireValue(ms(w.p50Ms) && w.p50Ms > 0 && ms(w.p95Ms) && w.p95Ms >= w.p50Ms, 'latency percentiles')
  requireValue(ms(w.readbackMs) || (w.deviceLost && w.readbackMs === null), 'readbackMs')
  requireValue(Number.isSafeInteger(w.bufferBytesEstimate) && w.bufferBytesEstimate > 0, 'bufferBytesEstimate')
  return w
}

function playback(raw) {
  const p = fields(raw, ['mp4AacPlayable','webmOpusPlayable','longHoldSeekDriftMs','maxRgbChannelDelta'],
    ['mp4Seeks','webmSeeks','mp4Stage','webmStage','mp4AacProfile'])
  // Older v1 reports did not record the failure stage. Never infer a stage
  // for them. New reports have a closed vocabulary, no driver errors or text.
  if (['mp4Stage','webmStage','mp4AacProfile'].some(key=>key in p)) {
    for (const [stage,key,count] of [['mp4Stage','mp4AacPlayable','mp4Seeks'],['webmStage','webmOpusPlayable','webmSeeks']]) {
      requireValue(playbackStages.includes(p[stage]) && (p[stage]==='passed')===p[key],stage)
      requireValue(['seek','passed'].includes(p[stage]) ? count in p : p[count]===0,count)
    }
    const configured = playbackStages.indexOf(p.mp4Stage)>=playbackStages.indexOf('audio')
    requireValue(configured ? aacProfiles.some(profile=>p.mp4AacProfile===profile.join('/')) :
      p.mp4AacProfile===null,'mp4AacProfile')
  }
  for (const [key, count] of [['mp4AacPlayable','mp4Seeks'],['webmOpusPlayable','webmSeeks']]) {
    requireValue(typeof p[key] === 'boolean', key)
    if (count in p) requireValue(Number.isInteger(p[count]) && p[count] >= 0 && p[count] <= 6 &&
      (!p[key] || p[count] === 6), count)
  }
  const none = !p.mp4AacPlayable && !p.webmOpusPlayable
  requireValue(ms(p.longHoldSeekDriftMs) || (none && p.longHoldSeekDriftMs === null), 'longHoldSeekDriftMs')
  requireValue((Number.isInteger(p.maxRgbChannelDelta) && p.maxRgbChannelDelta >= 0 && p.maxRgbChannelDelta <= 255) ||
    (none && p.maxRgbChannelDelta === null), 'maxRgbChannelDelta')
  return p
}

export function evidence(raw) {
  const d = fields(raw, ['schema','version','platform','wetfield1080p','wetfield8bit','playback'])
  requireValue(d.schema === schema && d.version === version, 'benchmark schema or version')
  d.platform = platform(d.platform)
  d.wetfield1080p = wetfield(d.wetfield1080p, 'rgba16float')
  d.wetfield8bit = wetfield(d.wetfield8bit, 'rgba8unorm')
  requireValue(d.wetfield1080p.shaderProfile === d.wetfield8bit.shaderProfile, 'shaderProfile mismatch')
  d.playback = playback(d.playback)
  return d
}

export function status(d) {
  const {deviceLost, p50Ms} = d.wetfield1080p
  return wetVerdict(p50Ms, deviceLost || d.wetfield8bit.deviceLost)
}

function matrix(raw) {
  const m = fields(raw, ['schema','version','devices'])
  requireValue(m.schema === matrixSchema && m.version === version && Array.isArray(m.devices), 'matrix schema or version')
  const unique = new Map()
  for (const row of m.devices) {
    const d = evidence(row)
    unique.set(JSON.stringify(d), d)
  }
  // Canonical property order, ordinal comparison and no upload time. One
  // changed measurement is a new observation, never a silent replacement.
  m.devices = [...unique.keys()].sort().map(k => unique.get(k))
  return m
}

function viableObservation(d) {
  const v = d.playback
  return ['PASS_1080P','RECOMMEND_720P_CAP'].includes(status(d)) &&
    ms(v.longHoldSeekDriftMs) && v.longHoldSeekDriftMs <= seekLimitMs &&
    ms(v.maxRgbChannelDelta) && v.maxRgbChannelDelta <= swatchLimit &&
    ((v.webmOpusPlayable && v.webmSeeks === 6) || (v.mp4AacPlayable && v.mp4Seeks === 6))
}

export function ready(devices) {
  // Without identifiers, two browsers or retests on the same GPU model
  // must never stand in for two machines. Operators confirm distinct hosts.
  const model = d => d.platform.adapter.toLowerCase().replace(/^(nvidia |amd |arm |qualcomm )?(geforce )?/, '')
  const viable = devices.filter(viableObservation)
  return viable.some(d => {
    const {platform:p,playback:v} = d
    return /^macOS\b/.test(p.os) && /^Safari /.test(p.browser) && parseInt(p.browser.slice(7),10) >= 26 &&
      v.mp4AacPlayable && v.mp4Seeks === 6 && viable.some(other =>
        /^(?:Windows|Linux)\b/.test(other.platform.os) && model(other) !== model(d))
  })
}

export function releaseStatus(devices, note) {
  if (!ready(devices)) return {ready:false, label:'PENDING'}
  if (!devices.some(d => status(d) === 'RECOMMEND_720P_CAP')) return {ready:true, label:'READY'}
  return /1280\s*(?:×|x)\s*720/.test(note)
    ? {ready:true, label:'READY · RECOMMEND_720P_CAP'} : {ready:false, label:'PENDING · document 1280 × 720 cap'}
}

function markdown(devices, gate) {
  // Keep the full precision in JSON and in the decision. Don't round a
  // measurement down across either visible threshold in the printed table.
  const display = n => {
    const rounded = Number(n.toFixed(3))
    return wetVerdict(n,false) === wetVerdict(rounded,false) ? rounded : n
  }
  const rows = [
    '| OS | Browser | GPU | Shader | p50 / p95 ms | 8-bit p50 ms | MP4 AAC | WebM Opus | 1080p |',
    '|---|---|---|---|---:|---:|---|---|---|',
  ]
  for (const d of devices) {
    const {platform:p, wetfield1080p:w, playback:v} = d
    rows.push('| ' + [p.os,p.browser,p.adapter,w.shaderProfile ?? '—',display(w.p50Ms)+' / '+display(w.p95Ms),display(d.wetfield8bit.p50Ms),
      v.mp4AacPlayable ? 'yes' : 'no',v.webmOpusPlayable ? 'yes' : 'no',status(d)].join(' | ') + ' |')
  }
  return rows.join('\n') + '\n\nv' + version + ' — ' + gate +
    ' (' + devices.length + ' observations, ' + devices.filter(viableObservation).length +
    ' meet latency and playback limits). Requires separate macOS Safari 26+ (MP4/AAC) and Windows or Linux machines.'
}

function releaseNote() {
  try {
    return readFileSync(new URL('../../docs/releases/v' + version + '.md',import.meta.url),'utf8')
  } catch { return '' }
}

function load(path) {
  requireValue(statSync(path).size <= 4 * 1024 * 1024, 'report size')
  return JSON.parse(readFileSync(path, 'utf8'))
}
function write(path, data) {
  const temporary = path + '.' + process.pid + '.tmp'
  writeFileSync(temporary, JSON.stringify(data, null, 2) + '\n', {flag:'wx',mode:0o600})
  try { renameSync(temporary,path) } catch (error) { unlinkSync(temporary); throw error }
}
function main(args) {
  const [cmd,input,flag,out] = args
  let records
  if (cmd === '--ingest' && args.length === 4 && flag === '--out' && out && input && resolve(input) !== resolve(out)) {
    // Validate the whole submission before reading or updating the destination.
    // A bad row in a submitted matrix must never result in a partial import.
    const report = load(input)
    const incoming = report?.schema === matrixSchema ? matrix(report).devices : [evidence(report)]
    requireValue(incoming.length > 0, 'empty submission')
    let old
    try { old = load(out) }
    catch (error) {
      if (error.code !== 'ENOENT') throw error
      old = {schema:matrixSchema,version,devices:[]}
    }
    const m = matrix(old)
    m.devices.push(...incoming)
    records = matrix(m)
    write(out,records)
  } else if (cmd === '--check' && input && (args.length === 2 || (args.length === 3 && flag === '--require-ready'))) {
    records = matrix(load(input))
  } else {
    throw Error('Usage: --ingest BENCH-OR-MATRIX.json --out MATRIX.json | --check MATRIX.json [--require-ready]')
  }
  const gate = releaseStatus(records.devices, releaseNote())
  console.log(markdown(records.devices, gate.label))
  return flag === '--require-ready' && !gate.ready ? 1 : 0
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { process.exitCode = main(process.argv.slice(2)) }
  catch (error) {
    console.error(error instanceof SyntaxError || error.code ? 'Cannot read or write device evidence' : error.message)
    process.exitCode = 2
  }
}
