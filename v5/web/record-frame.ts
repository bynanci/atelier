// GPU capture is optional. A VideoFrame can be constructed and encoded
// successfully yet decode to black. Check two synthetic, asymmetric swatches
// through the selected encoder before asking the caller to draw anything.
// No JS readback or GPUBuffer mapping ever touches the artwork.
import { swatchLimit } from './device-rules.js'
type Input = HTMLCanvasElement
type Write = (chunk:EncodedVideoChunk,meta?:EncodedVideoChunkMetadata)=>Promise<void>
type Trial = (count:number, render:(index:number)=>Input, write:Write)=>Promise<void>
export const samples = [[242,212,94], [28,103,197]]

export async function calibrationDelta(trial:Trial, render:(i:number)=>Input) {
  if (!globalThis.VideoDecoder) return null
  const pixel = Object.assign(document.createElement('canvas'),{width:1,height:1})
    .getContext('2d',{alpha:false,willReadFrequently:true})!
  const observed:number[][] = []
  let failed = false
  const decoder = new VideoDecoder({
    error:()=>{failed=true},
    output(frame) {
      try {
        pixel.drawImage(frame,frame.displayWidth>>1,frame.displayHeight>>1,1,1,0,0,1,1)
        observed.push(Array.from(pixel.getImageData(0,0,1,1).data))
      } catch { failed=true }
      finally { frame.close() }
    },
  })
  try {
    await trial(samples.length,render,async (chunk,meta)=>{
      if (meta?.decoderConfig) decoder.configure(meta.decoderConfig)
      decoder.decode(chunk)
    })
    await decoder.flush()
    // Allow for the codec, subsampling and RGB conversion. Reject a black,
    // stale, reordered or channel-swapped presentation surface.
    if (failed || observed.length !== samples.length) return null
    return Math.max(...samples.flatMap((rgb,i)=>rgb.map((v,c)=>Math.abs(observed[i][c]-v))))
  } finally {
    if (decoder.state!=='closed') decoder.close()
  }
}

export async function gpuTransfer(width:number,height:number,trial:Trial,direct?:GPUCanvasContext|null) {
  const gpu = globalThis.navigator?.gpu
  if (!gpu) return null
  let device:GPUDevice|undefined, context:GPUCanvasContext|null|undefined, lost = false, failure:unknown
  function close() {
    context?.unconfigure()
    // Only the isolated 2D transfer owns a device. Never destroy or
    // unconfigure a caller's surface, even after a failed calibration.
    if (!direct) device?.destroy()
  }
  try {
    const existing = direct?.getConfiguration?.()
    if (direct && (!existing?.device || !(existing.usage & 0x10))) return null
    device = existing?.device ?? await (await gpu.requestAdapter())?.requestDevice()
    if (!device) return null
    const activeDevice = device
    if (!direct) activeDevice.lost.then(() => { lost = true })
    const canvas = Object.assign(document.createElement('canvas'),{width,height})
    context = canvas.getContext('webgpu')
    if (!context || Math.max(width,height)>activeDevice.limits.maxTextureDimension2D) throw Error('GPU frame unavailable')
    const activeContext = context
    // Avoid holding an error scope open on somebody else's device.
    if (!direct) {
      activeDevice.pushErrorScope('out-of-memory')
      activeDevice.pushErrorScope('validation')
    }
    activeContext.configure(existing ?? {
      device: activeDevice, format:gpu.getPreferredCanvasFormat(), alphaMode:'opaque',
      usage:0x10 | 0x02 | 0x01, // RENDER_ATTACHMENT | COPY_DST | COPY_SRC
    })
    const transfer = (source:Input):Input => {
      if (lost || failure) throw Error('Lost GPU presentation surface')
      if (direct) return source
      activeDevice.queue.copyExternalImageToTexture(
        {source}, {texture:activeContext.getCurrentTexture()}, {width,height},
      )
      return canvas
    }
    // For direct capture use an independent sibling with the caller's
    // configuration. For 2D use the exact presentation texture and copy.
    const test = direct ? null : Object.assign(document.createElement('canvas'),{width,height})
      .getContext('2d',{alpha:false})!
    const delta = await calibrationDelta(trial,i=>{
      const rgb = samples[i]
      if (test) {
        test.fillStyle = `rgb(${rgb.join(',')})`
        test.fillRect(0,0,width,height)
        return transfer(test.canvas)
      }
      const commands = activeDevice.createCommandEncoder()
      const pass = commands.beginRenderPass({colorAttachments:[{
        view:activeContext.getCurrentTexture().createView(),clearValue:[...rgb.map(v=>v/255),1],
        loadOp:'clear',storeOp:'store',
      }]})
      pass.end()
      activeDevice.queue.submit([commands.finish()])
      return canvas
    })
    if (delta === null || delta > swatchLimit) throw Error('GPU capture calibration failed')
    if (direct) {
      activeContext.unconfigure()
      context = null
    } else {
      const invalid = await activeDevice.popErrorScope(), oom = await activeDevice.popErrorScope()
      if (invalid || oom || lost) throw Error('Unsupported WebGPU canvas capture')
      activeDevice.pushErrorScope('out-of-memory')
      activeDevice.pushErrorScope('validation')
    }
    async function finish() {
      await activeDevice.queue.onSubmittedWorkDone()
      if (direct) return
      const validation = await activeDevice.popErrorScope(), memory = await activeDevice.popErrorScope()
      failure = validation || memory
      if (lost || failure) throw Error('GPU frame transfer failed')
    }
    return {transfer, finish, close}
  } catch {
    close()
    return null
  }
}
