// Offline synthetic friction only. Never open a microphone or use a source
// recording. Sample the continuous projected gesture even when video holds.
import foley from './foley.js'
import type { Multiplexer } from './recorder.js'

type Contact = NonNullable<Parameters<typeof foley.contact>[0]>
export type Sound = {seed:number; wetness:number}
const rate = 48_000

export async function audioProfile(M:Multiplexer, format:string) {
  if (!globalThis.AudioEncoder || !globalThis.AudioData) return null
  const codecs = format === 'mp4' ? ['aac', 'opus'] : ['opus']
  for (const codec of codecs) {
    const config = {
      codec: codec === 'opus' ? 'opus' : 'mp4a.40.2', sampleRate:rate,
      numberOfChannels:1, bitrate:64_000,
    }
    try {
      if ((await AudioEncoder.isConfigSupported(config)).supported &&
          await M.canEncodeAudio(codec, {sampleRate:rate, numberOfChannels:1, fullCodecString:config.codec}))
        return {codec, config}
    } catch { /* The next local audio codec may be usable. */ }
  }
  return null
}

export async function frictionTrack(
  M:Multiplexer, format:string, sound:Sound, at:(us:number)=>Contact,
  durationUs:number, signal:AbortSignal|undefined, account:(bytes:number)=>void,
) {
  const selected = await audioProfile(M, format)
  if (!selected) throw Error('Local brush sound encoding unavailable')
  const {codec,config} = selected
  const source = new M.EncodedAudioPacketSource(codec)
  const length = Math.ceil(durationUs * rate / 1e6)
  const block = codec === 'opus' ? 960 : 1024
  const stamp = (i:number) => Math.round(i * 1e6 / rate)
  const fill = foley.friction(rate, sound.seed)
  let cursor = 0, sent = 0, written = 0, pending = 0, writes = Promise.resolve()
  let failure:unknown, wake:(()=>void)|undefined
  const notify = () => { wake?.(); wake = undefined }
  const fail = (error:unknown) => { failure ??= error; notify() }
  const check = () => {
    signal?.throwIfAborted()
    if (failure) throw failure
  }
  const encoder = new AudioEncoder({
    error:fail,
    output(chunk, metadata) {
      if (failure || signal?.aborted) return
      pending++
      writes = writes.then(async () => {
        check()
        account(chunk.byteLength)
        await source.add(M.EncodedPacket.fromEncodedChunk(chunk),metadata)
        written++
      }).catch(fail).finally(() => {pending--; notify()})
    },
  })
  const cancel = () => {
    if (encoder.state !== 'closed') encoder.close()
    notify()
  }
  encoder.addEventListener('dequeue',notify)
  signal?.addEventListener('abort',cancel,{once:true})
  async function close() {
    signal?.removeEventListener('abort',cancel)
    encoder.removeEventListener('dequeue',notify)
    cancel()
    await writes
  }
  try { check(); encoder.configure(config) } catch (error) { await close(); throw error }

  async function until(us:number) {
    check()
    const target = Math.min(length, Math.ceil(us * rate / 1e6))
    // Keep audio interleaved with the video sink. No full-length PCM allocation.
    while (cursor < target) {
      if (sent - written >= 16) {
        await encoder.flush()
        await writes
        check()
        if (sent - written >= 16) throw Error('Audio encoder stalled')
      }
      while (encoder.encodeQueueSize >= 4 || pending >= 4) {
        await new Promise<void>(resolve => {wake = resolve})
        check()
      }
      const samples = new Float32Array(Math.min(block,length-cursor))
      for (let offset=0; offset<samples.length; offset+=128) {
        const view = samples.subarray(offset,offset+128)
        const m = at(stamp(cursor+offset))
        const contact = foley.contact(m,sound.wetness)
        fill(view,contact)
        if (!contact.gain) view.fill(0)
      }
      const data = new AudioData({
        format:'f32', sampleRate:rate, numberOfChannels:1, numberOfFrames:samples.length,
        timestamp:stamp(cursor), data:samples,
      })
      try { encoder.encode(data); sent++ } finally { data.close() }
      cursor += samples.length
    }
  }
  async function finish() {
    await until(durationUs)
    await encoder.flush()
    await writes
    check()
    if (!written || written < sent - 1) throw Error('Missing local audio packet')
  }
  return {source, codec, until, finish, close}
}
