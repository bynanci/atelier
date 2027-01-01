#!/usr/bin/env node
// No npm install is needed to check an evidence file in a source checkout.
import { readFileSync, writeFileSync, renameSync, unlinkSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { adapterName, softwareName, schema, version, swatchLimit, seekLimitMs } from '../web/device-rules.js'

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
    'p50Ms','p95Ms','readbackMs','bufferBytesEstimate','deviceLost'])
  requireValue(w.format === format && w.width === 1920 && w.height === 1080, '1080p ' + format)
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
    ['mp4Seeks','webmSeeks'])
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
  d.playback = playback(d.playback)
  return d
}

export function status(d) {
  const {deviceLost, p50Ms} = d.wetfield1080p
  if (deviceLost || d.wetfield8bit.deviceLost || p50Ms > 16) return 'FAIL'
  return p50Ms <= 8 ? 'PASS_1080P' : 'RECOMMEND_720P_CAP'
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

export function ready(devices) {
  // Without identifiers, two browsers or retests on the same GPU model
  // must never stand in for two machines. Operators confirm distinct hosts.
  const model = d => d.platform.adapter.toLowerCase().replace(/^(nvidia |amd |arm |qualcomm )?(geforce )?/, '')
  const viable = devices.filter(d => status(d) !== 'FAIL')
  return viable.some(d => {
    const {platform:p,playback:v} = d
    return /^macOS\b/.test(p.os) && /^Safari /.test(p.browser) && parseInt(p.browser.slice(7),10) >= 26 &&
      v.mp4AacPlayable && v.mp4Seeks === 6 && v.longHoldSeekDriftMs <= seekLimitMs &&
      v.maxRgbChannelDelta <= swatchLimit && viable.some(other =>
        /^(?:Windows|Linux)\b/.test(other.platform.os) && model(other) !== model(d) &&
        (other.playback.webmOpusPlayable && other.playback.webmSeeks === 6 ||
         other.playback.mp4AacPlayable && other.playback.mp4Seeks === 6))
  })
}

function markdown(devices) {
  const rows = [
    '| OS | Browser | GPU | p50 / p95 ms | 8-bit p50 ms | MP4 AAC | WebM Opus | 1080p |',
    '|---|---|---|---:|---:|---|---|---|',
  ]
  for (const d of devices) {
    const {platform:p, wetfield1080p:w, playback:v} = d
    rows.push('| ' + [p.os,p.browser,p.adapter,w.p50Ms+' / '+w.p95Ms,d.wetfield8bit?.p50Ms ?? '—',
      v.mp4AacPlayable ? 'yes' : 'no',v.webmOpusPlayable ? 'yes' : 'no',status(d)].join(' | ') + ' |')
  }
  const cap=devices.some(d=>status(d)==='RECOMMEND_720P_CAP')
  const releaseReady=ready(devices) && (!cap || releaseNoteHas720pCap())
  return rows.join('\n') + '\n\nv' + version + ' — ' +
    (releaseReady ? cap ? 'READY · RECOMMEND_720P_CAP' : 'READY' :
      ready(devices) && cap ? 'PENDING · document 1280 × 720 cap' : 'PENDING') +
    ' (' + devices.length + ' observations). Requires distinct 1080p hardware including macOS Safari 26+ with MP4/AAC.'
}

function releaseNoteHas720pCap() {
  try {
    const note = readFileSync(new URL('../../docs/releases/v6.0.0.md',import.meta.url),'utf8')
    return /1280\s*(?:×|x)\s*720/.test(note)
  } catch { return false }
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
    const d = evidence(load(input))
    let old
    try { old = load(out) }
    catch (error) {
      if (error.code !== 'ENOENT') throw error
      old = {schema:matrixSchema,version,devices:[]}
    }
    const m = matrix(old)
    m.devices.push(d)
    records = matrix(m)
    write(out,records)
  } else if (cmd === '--check' && input && (args.length === 2 || (args.length === 3 && flag === '--require-ready'))) {
    records = matrix(load(input))
  } else {
    throw Error('Usage: --ingest BENCH.json --out MATRIX.json | --check MATRIX.json [--require-ready]')
  }
  console.log(markdown(records.devices))
  if (cmd === '--check' && flag === '--require-ready' && !ready(records.devices)) return 1
  if (cmd === '--check' && flag === '--require-ready' &&
      records.devices.some(d=>status(d)==='RECOMMEND_720P_CAP') && !releaseNoteHas720pCap()) return 1
  return 0
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { process.exitCode = main(process.argv.slice(2)) }
  catch (error) {
    console.error(error instanceof SyntaxError || error.code ? 'Cannot read or write device evidence' : error.message)
    process.exitCode = 2
  }
}
