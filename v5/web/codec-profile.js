// Keep VFR timing independent from the encoder's nominal rate. WebCodecs
// accepts timestamps in microseconds. Mediabunny consumes seconds.
const smallAvc = (id, w, h) => id.startsWith('avc1.') && w * h <= 640 * 288

export function codecCandidates(format, width, height, fps) {
  if (!['mp4', 'webm'].includes(format) ||
      ![width, height, fps].every(n => Number.isSafeInteger(n) && n > 0) ||
      width > 8192 || height > 8192 || fps > 60)
    throw new TypeError('Invalid local video profile')
  const bitrate = Math.round(Math.min(16_000_000, Math.max(600_000, width * height * fps * 0.24)))
  const blocks = Math.ceil(width / 16) * Math.ceil(height / 16)
  const level = [
    [5120, 216000, '20'], [8192, 245760, '29'], [8704, 522240, '2a'],
    [36864, 983040, '33'], [36864, 2073600, '34'],
  ].find(([max, perSecond]) => blocks <= max && blocks * fps <= perSecond)?.[2]
  // VP codec binding: optional colour fields must be supplied as a group.
  // Prefer the valid four-field form over the incomplete ".00" suffix.
  const vp9 = ['vp9', 'vp09.00.10.08']
  const av1 = ['av1', 'av01.0.16M.08']
  const codecs = format === 'mp4'
    ? [av1, ...(level ? [['avc', 'avc1.4200' + level]] : []), vp9]
    : [vp9, av1]
  return codecs.flatMap(([codec, id]) => ['quantizer', 'variable'].map(bitrateMode => ({
    codec,
    config: {
      codec: id, width, height, framerate: fps, latencyMode: 'quality',
      // Chromium's screen-content mode drops faint moving tips even in
      // intra frames. For small variable-rate AVC, keep camera content
      // defaults. A larger file buys a shorter freeze (see h264.csv).
      ...(bitrateMode === 'variable' && smallAvc(id, width, height) ? {} : { contentHint: 'detail' }),
      bitrateMode, ...(bitrateMode === 'variable' ? { bitrate } : {}),
      ...(codec === 'avc' ? { avc: { format: 'avc' } } : {}),
    },
  })))
}

export async function firstSupported(format, width, height, fps, isConfigSupported, probe = async () => true) {
  for (const candidate of codecCandidates(format, width, height, fps)) {
    try {
      const { supported, config } = await isConfigSupported(candidate.config)
      // An older browser can silently discard a dictionary member.
      if (!supported || (candidate.config.bitrateMode === 'quantizer' && config?.bitrateMode !== 'quantizer')) continue
      if (await probe(candidate)) return candidate
    } catch { /* Probe the next local codec and bitrate mode. */ }
  }
  return null
}

export function frameOptions(config, keyFrame, scale = 1) {
  if (![1, 2].includes(scale)) throw RangeError('Unsupported bitrate scale')
  // On small sheets, the H.264 variable-rate fallback can erase moving
  // hairs for many consecutive P-frames. Avoid scaling this cost to large
  // or annotated exports. See the measured codec sweep in docs/quiet-studio.
  if (config.bitrateMode !== 'quantizer')
    return { keyFrame: keyFrame || smallAvc(config.codec, config.width, config.height) }
  const family = config.codec.split('.')[0]
  const name = { avc1: 'avc', vp09: 'vp9', av01: 'av1' }[family]
  if (!name) throw TypeError('Unsupported quantizer')
  // The per-frame ranges differ (AVC 0..51, VP9 and AV1 0..255).
  // Zero is a valid VP9 index. Preserve it when passing the options to
  // WebCodecs. RGB conversion and driver behaviour remain browser-specific.
  const quantizer = { avc: [16, 12], av1: [14, 8], vp9: [0, 0] }[name][scale - 1]
  return { keyFrame, [name]: { quantizer } }
}

export function planDurationUs(plan) {
  if (!plan || !Number.isInteger(plan.count) || plan.count < 1 ||
      typeof plan.timestampUs !== 'function' || typeof plan.durationUs !== 'function')
    throw new TypeError('Invalid encoded frame plan')
  const last = plan.count - 1
  return plan.timestampUs(last) + plan.durationUs(last)
}

const stamp = (i, fps) => Math.round(i * 1e6 / fps)
const cap = 18_000

// Mediabunny 1.66.8 uses milliseconds for Matroska blocks and 57,600
// ticks/s for video in MP4 without frameRate. Adjacent poses can round to
// the same tick, particularly at a pause boundary. Reserve space backwards,
// then pick the nearest feasible tick forwards. Only mux times change.
// Never shift by a whole tick or drop a pose to make a clock fit.
export function muxTimeline(plan, format) {
  const rate = format === 'webm' ? 1000 : format === 'mp4' ? 57600 : 0
  const count = plan.count
  if (!rate || !Number.isSafeInteger(count) || count < 1 || count > cap)
    throw RangeError('Invalid movie profile')
  const pts = [0]
  for (let i = 0; i < count; i++) {
    const duration = plan.durationUs(i)
    const end = pts[i] + duration
    if (plan.timestampUs(i) !== pts[i] || !Number.isSafeInteger(duration) ||
        duration < 1 || !Number.isSafeInteger(end * rate)) throw RangeError('Invalid video timebase')
    pts.push(end)
  }
  const exact = pts.map(us => us * rate / 1e6)
  const ticks = []
  for (let i = count; i >= 0; i--)
    ticks[i] = Math.min(Math.ceil(exact[i]), (ticks[i + 1] ?? Infinity) - 1)
  for (let i = 0; i <= count; i++) {
    const min = Math.max(Math.floor(exact[i]), (ticks[i - 1] ?? -1) + 1)
    if (min > ticks[i]) throw Error('Container cannot represent distinct frames')
    ticks[i] = Math.max(min, Math.min(ticks[i], Math.round(exact[i])))
  }
  const packets = new Map()
  for (let i = 0; i < count; i++) packets.set(pts[i], {
    timestamp: ticks[i] / rate,
    duration: (ticks[i + 1] - ticks[i]) / rate,
    endUs: pts[i + 1],
  })
  return { packets, length: pts[count] }
}

// A sampled pose includes the duration of every discarded duplicate, including
// repeated final samples. endUs is exclusive and uses the output timebase.
export function coalesceVfrFrames(frames, fps, speed, endUs) {
  if (!Array.isArray(frames) || !frames.length || !Number.isFinite(fps) || fps < 1 ||
      !Number.isFinite(speed) || speed <= 0) throw new TypeError('Invalid VFR frame plan')
  const items = [], timestamps = []
  let last = -1
  for (const frame of frames) {
    const next = Math.round(frame.time * 1000 / speed)
    if (!Number.isSafeInteger(next) || next < 0 || next < last || (last === -1 && next !== 0))
      throw RangeError('Nonmonotonic VFR frame')
    last = next
    const prior = items.at(-1)?.moment, moment = frame.moment
    if (prior && prior.index === moment.index && prior.stage === moment.stage &&
        prior.elapsed === moment.elapsed && prior.visible === moment.visible) continue
    if (next === timestamps.at(-1)) throw RangeError('Coincident VFR frames')
    timestamps.push(next)
    items.push(frame)
  }
  const stop = endUs ?? last + stamp(1, fps)
  if (!Number.isSafeInteger(stop) || stop <= last) throw RangeError('Invalid VFR end')
  return {
    items,
    timestampUs: i => timestamps[i],
    durationUs: i => (timestamps[i + 1] ?? stop) - timestamps[i],
  }
}

export function schedule(clock, { every = 0, fps = every ? 12 : 30, speed = 1, dense = false } = {}) {
  if (!Number.isInteger(fps) || fps < 1 || fps > 60 ||
      !Number.isInteger(every) || every < 0 || every > 10000 ||
      !Number.isFinite(speed) || speed < 0.25 || speed > 8 || !clock?.items?.length ||
      !Number.isFinite(clock.duration) || clock.duration < 0) throw Error('Invalid timing')
  let previousEnd = 0
  for (const [i, item] of clock.items.entries()) {
    if (item.index !== i || !Number.isSafeInteger(item.wait) || item.wait < 0 ||
        item.start !== previousEnd + item.wait || !Number.isFinite(item.end) || item.end < item.start)
      throw Error('Invalid clock')
    previousEnd = item.end
  }
  if (clock.duration !== previousEnd) throw Error('Invalid clock duration')
  const frames = []
  const us = ms => Math.round(ms * 1000 / speed)
  function add(pts, ms, index) {
    if (frames.length >= cap || pts >= stamp(cap, fps)) throw RangeError('Frame budget')
    frames.push({ time: pts / 1000, moment: clock.at(ms, index) })
  }
  let endUs
  if (every) {
    // Step duration is N records per tick, independent of their original lengths.
    // Initial and interior waits hold the blank sheet or the PREVIOUS endpoint.
    let waits = 0, steps = 0
    const elapsed = () => stamp(steps, fps) + us(waits)
    for (const [i, item] of clock.items.entries()) {
      if (item.wait > 0) {
        const before = clock.items[i - 1]
        add(elapsed(), before?.end ?? 0, before?.index ?? 0)
        waits += item.wait
      }
      if ((i + 1) % every === 0 || i === clock.items.length - 1) {
        add(elapsed(), item.end, item.index)
        steps++
      }
    }
    endUs = elapsed()
  } else {
    const stop = us(clock.duration)
    if (stop > stamp(cap - 1, fps)) throw RangeError('Frame budget')
    // Replace ticks INSIDE a wait with its exact two boundaries. Computing the
    // boundaries from source time avoids rounding a pen landing to the next tick.
    let tick = 0
    const movingUntil = limit => {
      while (stamp(tick, fps) < limit) {
        add(stamp(tick, fps), tick * 1000 * speed / fps)
        tick++
      }
    }
    for (const [i, item] of clock.items.entries()) {
      if (!item.wait) continue
      const before = clock.items[i - 1]
      const begin = us(before?.end ?? 0), start = us(item.start)
      movingUntil(begin)
      if (Math.round(frames.at(-1)?.time * 1000) !== begin) add(begin, before?.end ?? 0, before?.index ?? 0)
      while (stamp(tick, fps) <= start) tick++
      if (start < stop) add(start, item.start)
    }
    movingUntil(stop)
    add(stop, clock.duration)
    endUs = stop + stamp(1, fps)
  }
  if (endUs > stamp(cap, fps) + 1) throw RangeError('Frame budget')
  const vfr = coalesceVfrFrames(frames, fps, 1, endUs)
  const atAudio = every ? undefined : timeUs => clock.at(timeUs * speed / 1000)
  if (!dense) return {
    fps, atAudio, count: vfr.items.length, at: i => vfr.items[i].moment,
    timestampUs: vfr.timestampUs, durationUs: vfr.durationUs,
  }
  // ZIP has no PTS table. Expand to a regular grid and always include the
  // exact final pose. Never carry a partially rendered movie into the ZIP.
  const count = Math.max(1, Math.round(endUs * fps / 1e6))
  if (count > cap) throw RangeError('Frame budget')
  const moments = []
  for (let i = 0, cursor = 0; i < count; i++) {
    while (cursor + 1 < vfr.items.length && vfr.timestampUs(cursor + 1) <= stamp(i, fps)) cursor++
    moments.push(vfr.items[cursor].moment)
  }
  moments[count - 1] = vfr.items.at(-1).moment
  return { fps, count, at: i => moments[i], timestampUs: i => stamp(i, fps),
    durationUs: i => stamp(i + 1, fps) - stamp(i, fps) }
}
