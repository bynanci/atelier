/** Full-coverage, local PCM analysis. The 32 columns are summaries, not
 * analysis windows. Only the current FFT and previous spectrum are retained. */
export const AUDIO_WINDOWS = 32

function fftPlan(size: number) {
  const real = new Float64Array(size), imag = new Float64Array(size)
  const window = Float64Array.from(real, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * (i + 0.5) / size))
  const wr = Float64Array.from(real, (_, i) => Math.cos(-2 * Math.PI * i / size))
  const wi = Float64Array.from(real, (_, i) => Math.sin(-2 * Math.PI * i / size))
  const reverse = new Uint16Array(size)
  for (let i = 1; i < size; i++)
    reverse[i] = (reverse[i >> 1] >> 1) | ((i & 1) * (size >> 1))
  return (pcm: ArrayLike<number>, start: number) => {
    imag.fill(0)
    for (let i = 0; i < size; i++) {
      const index = start + i
      real[reverse[i]] = index < 0 || index >= pcm.length ? 0 : pcm[index] * window[i]
    }
    for (let span = 2; span <= size; span <<= 1) {
      const half = span >> 1, stride = size / span
      for (let base = 0; base < size; base += span) {
        for (let j = 0; j < half; j++) {
          const even = base + j, odd = even + half, w = stride * j
          const tr = wr[w] * real[odd] - wi[w] * imag[odd]
          const ti = wr[w] * imag[odd] + wi[w] * real[odd]
          real[odd] = real[even] - tr
          imag[odd] = imag[even] - ti
          real[even] += tr
          imag[even] += ti
        }
      }
    }
    for (let k = 1; k <= size / 2; k++)
      real[k] = Math.sqrt(real[k] * real[k] + imag[k] * imag[k])
    return real
  }
}

export function analyzePCM(pcm: ArrayLike<number>, rate: number) {
  if (!pcm || !Number.isSafeInteger(pcm.length) || pcm.length < AUDIO_WINDOWS ||
      !Number.isFinite(rate) || rate < 1 || rate > 768000) throw RangeError('Invalid PCM audio samples or rate')
  const n = pcm.length, count = AUDIO_WINDOWS
  const grid = () => new Float64Array(count)
  const low = grid(), mid = grid(), high = grid(), rms = grid(), onset = grid(), zcr = grid(), weights = grid()
  const column = (sample: number) => Math.min(count - 1, Math.floor(sample * count / n))
  // Silence uses disjoint 10 ms RMS intervals. Zero padding and the final
  // partial interval must not increase the measured duration of a pause.
  const block = Math.max(1, Math.round(rate / 100))
  let silent = 0
  for (let a = 0; a < n; a += block) {
    const b = Math.min(n, a + block)
    let squares = 0
    for (let i = a; i < b; i++) {
      const x = pcm[i], j = column(i)
      if (!Number.isFinite(x) || Math.abs(x) > 1e6) throw RangeError('Non-finite or out-of-range audio sample')
      rms[j] += x * x
      weights[j]++
      if (i > 0 && (x >= 0) !== (pcm[i-1] >= 0)) zcr[j]++
      squares += x * x
    }
    if (squares < 0.015 ** 2 * (b - a)) silent += b - a
  }
  for (let i = 0; i < count; i++) {
    rms[i] = Math.sqrt(rms[i] / weights[i])
    zcr[i] /= weights[i]
  }
  weights.fill(0)
  const size = rate >= 12000 ? 512 : 256, hop = size / 2
  const transform = fftPlan(size), prev = new Float64Array(hop+1)
  let numerator = 0, total = 0, flatSum = 0, activeWeight = 0
  let previousPower = 0, left = 0, peak = 0, last = -Infinity, hits = 0
  function pick(flux: number, sample: number) {
    if (peak > left && peak >= flux && peak > 0.38 && sample - last >= rate * 0.055) {
      hits++
      last = sample
      const at = column(sample)
      onset[at] = Math.max(onset[at], peak)
    }
    left = peak
    peak = flux
  }
  // Half-overlap Hann windows. The first and last are zero-padded so a
  // transient at either endpoint is analysed, including very short clips.
  for (let center = 0; center < n + hop / 2; center += hop) {
    const spectrum = transform(pcm, center - hop)
    let lo = 0, mi = 0, hi = 0, weighted = 0, magnitude = 0, logSum = 0, flux = 0, power = 0
    for (let k = 1; k <= hop; k++) {
      const hz = k * rate / size, v = spectrum[k]
      if (hz < 250) lo += v
      else if (hz < 2000) mi += v
      else hi += v
      magnitude += v
      weighted += v * hz
      power += v * v
      logSum += Math.log(Math.max(v, 1e-12))
      flux += Math.max(0, v - prev[k])
      prev[k] = v
    }
    const start = Math.max(0, center - hop / 2), end = Math.min(n, center + hop / 2)
    const coverage = end - start
    total += coverage * magnitude
    numerator += coverage * weighted
    if (magnitude > 1e-9) {
      // Weight by frame energy so edge padding and near-silent frames
      // cannot dominate the flatness of a sustained tone.
      flatSum += power * coverage * Math.min(1, Math.exp(logSum / hop) * hop / magnitude)
      activeWeight += power * coverage
    }
    // Positive spectral flux, local maxima and a 55 ms refractory interval.
    // Do not infer an onset from audio that was already playing at sample 0.
    const peakRatio = magnitude > 0 ? flux / magnitude : 0
    const attack = (center > hop || (center === hop && previousPower < 1e-10)) &&
      center < n && power > (size * 0.003) ** 2 &&
      (power > previousPower * 1.15 || (peakRatio > 0.72 && power > previousPower * 0.8))
    pick(attack ? peakRatio : 0, center - hop)
    previousPower = power
    for (let j = column(start); j < count && j * n / count < end; j++) {
      const w = Math.min(end, (j+1)*n/count) - Math.max(start, j*n/count)
      low[j] += lo*w
      mid[j] += mi*w
      high[j] += hi*w
      weights[j] += w
    }
  }
  pick(0, Math.min(n-1, Math.floor((n-1) / hop) * hop))
  let maxBand = 1e-9
  for (let i = 0; i < count; i++) {
    for (const band of [low, mid, high]) {
      band[i] /= weights[i]
      maxBand = Math.max(maxBand, band[i])
    }
  }
  const maxRms = Math.max(1e-9, ...rms), maxOnset = Math.max(1e-9, ...onset)
  for (let i = 0; i < count; i++) {
    for (const band of [low, mid, high]) band[i] /= maxBand
    rms[i] /= maxRms
    onset[i] /= maxOnset
  }
  const spectral_centroid = total ? numerator / total : 0
  return {
    bands: { low, mid, high, rms, onset, zcr }, ma_ratio: silent / n,
    spectral_centroid, centroid: Math.min(1, Math.max(0, (spectral_centroid - 140) / 2860)),
    spectral_flatness: activeWeight ? flatSum / activeWeight : 0,
    onset_rate: hits * rate / n, onsets: hits, fft_size: size, hop,
  }
}
