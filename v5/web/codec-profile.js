// Pure capability ordering, shared by the browser recorder and its Node tests.
// A quantizer request is tried first. Older encoders fall back to variable
// bitrate for the same codec before the next codec is probed.
export function codecCandidates(format, width, height, fps) {
  if (!['mp4', 'webm'].includes(format) || ![width, height, fps].every(Number.isFinite))
    throw new TypeError('Invalid local video profile')
  const pixels = width * height
  const bitrate = Math.round(Math.min(16_000_000, Math.max(600_000, pixels * fps * 0.24)))
  const blocks = Math.ceil(width / 16) * Math.ceil(height / 16)
  const level = [
    [3600, 108000, '1f'], [5120, 216000, '20'], [8192, 245760, '29'],
    [8704, 522240, '2a'], [36864, 983040, '33'], [36864, 2073600, '34'],
  ].find(([max, perSecond]) => blocks <= max && blocks * fps <= perSecond)?.[2] ?? '34'
  const codecs = format === 'mp4'
    ? [['av1', 'av01.0.16M.08'], ['avc', 'avc1.4200' + level], ['vp9', 'vp09.00.10.08']]
    : [['vp9', 'vp09.00.10.08'], ['av1', 'av01.0.16M.08']]
  return codecs.flatMap(([codec, id]) => ['quantizer', 'variable'].map(bitrateMode => ({
    codec,
    config: {
      codec: id, width, height, framerate: fps, latencyMode: 'quality',
      bitrate, bitrateMode,
      ...(codec === 'avc' ? { avc: { format: 'avc' } } : {}),
    },
  })))
}

export async function firstSupported(format, width, height, fps, isConfigSupported) {
  for (const candidate of codecCandidates(format, width, height, fps)) {
    try {
      if ((await isConfigSupported(candidate.config)).supported) return candidate
    } catch { /* Probe the next local codec and bitrate mode. */ }
  }
  return null
}

export function planDurationUs(plan) {
  if (!plan || !Number.isInteger(plan.count) || plan.count < 1 ||
      typeof plan.timestampUs !== 'function' || typeof plan.durationUs !== 'function')
    throw new TypeError('Invalid encoded frame plan')
  const last = plan.count - 1
  return plan.timestampUs(last) + plan.durationUs(last)
}

export function coalesceVfrFrames(frames, fps, speed) {
  if (!Array.isArray(frames) || !Number.isFinite(fps) || fps < 1 || !Number.isFinite(speed) || speed <= 0)
    throw new TypeError('Invalid VFR frame plan')
  const items = []
  for (const frame of frames) {
    const prior = items.at(-1)?.moment, moment = frame.moment
    if (prior && prior.index === moment.index && prior.stage === moment.stage &&
        prior.elapsed === moment.elapsed && prior.visible === moment.visible) continue
    items.push(frame)
  }
  const timestamps = []
  for (const frame of items) {
    const next = Math.round(frame.time * 1000 / speed)
    timestamps.push(Math.max(next, (timestamps.at(-1) ?? -1) + 1))
  }
  return {
    items,
    timestampUs: i => timestamps[i],
    durationUs: i => Math.max(1, (timestamps[i + 1] ?? timestamps[i] + Math.round(1_000_000 / fps)) - timestamps[i]),
  }
}
