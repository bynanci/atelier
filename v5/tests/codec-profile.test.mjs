import { test } from 'node:test'
import assert from 'node:assert/strict'
import { codecCandidates, firstSupported, coalesceVfrFrames, planDurationUs } from '../web/codec-profile.js'

test('video probes MP4 AV1→H.264→VP9 and WebM VP9→AV1 with quantizer first', async () => {
  const mp4 = codecCandidates('mp4', 640, 288, 30)
  assert.deepEqual([...new Set(mp4.map(x => x.codec))], ['av1', 'avc', 'vp9'])
  assert.deepEqual(mp4.slice(0, 2).map(x => x.config.bitrateMode), ['quantizer', 'variable'])
  assert.equal(mp4[0].config.latencyMode, 'quality')
  assert.deepEqual([...new Set(codecCandidates('webm', 640, 288, 30).map(x => x.codec))], ['vp9', 'av1'])
  const attempts = []
  const chosen = await firstSupported('mp4', 640, 288, 30, async config => {
    attempts.push(config.codec + ':' + config.bitrateMode)
    return { supported: config.codec.startsWith('avc1') && config.bitrateMode === 'variable' }
  })
  assert.equal(chosen.codec, 'avc')
  assert.equal(chosen.config.bitrateMode, 'variable')
  assert.deepEqual(attempts.slice(0, 4), [
    'av01.0.16M.08:quantizer', 'av01.0.16M.08:variable',
    'avc1.42001f:quantizer', 'avc1.42001f:variable',
  ])
})

test('no local WebCodecs profile leaves the recorder free to choose PNG ZIP', async () => {
  assert.equal(await firstSupported('webm', 640, 288, 30, async () => ({ supported: false })), null)
})

test('unchanged pause poses collapse into one VFR frame duration', () => {
  const pose = (index, elapsed, visible) => ({ index, stage: 2, elapsed, visible })
  const plan = coalesceVfrFrames([
    { time: 0, moment: pose(0, 0, 1) },
    { time: 1000 / 30, moment: pose(0, 0, 1) },
    { time: 5000 / 30, moment: pose(0, 0, 1) },
    { time: 2000, moment: pose(1, 0, 2) },
  ], 30, 1)
  assert.equal(plan.items.length, 2)
  assert.equal(plan.timestampUs(1), 2_000_000)
  assert.equal(plan.durationUs(0), 2_000_000)
  assert.equal(plan.durationUs(1), 33_333)
  assert.equal(planDurationUs({ ...plan, count: plan.items.length }), 2_033_333)
  const moving = coalesceVfrFrames([
    { time: 0, moment: pose(0, 0, 1) },
    { time: 10, moment: pose(0, 10, 1) },
    { time: 20, moment: pose(0, 20, 2) },
  ], 30, 1)
  assert.equal(moving.items.length, 3)
})
