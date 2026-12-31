// The encoder owns each VideoFrame until its submission returns. With WebGPU
// the browser decides whether a physical copy is needed. There is no JS pixel
// readback, GPUBuffer mapping, or mutation of the original replay surface.
type Input = HTMLCanvasElement
export async function gpuTransfer(width:number,height:number) {
  const gpu = (globalThis.navigator as Navigator & {gpu?:any})?.gpu
  const adapter = await gpu?.requestAdapter().catch(() => null)
  if (!adapter) return null
  let device:any, context:any, lost = false, failure:unknown
  function close() {
    context?.unconfigure()
    device?.destroy()
  }
  try {
    device = await adapter.requestDevice()
    device.lost.then(() => { lost = true })
    const canvas = Object.assign(document.createElement('canvas'),{width,height})
    context = canvas.getContext('webgpu')
    if (!context || Math.max(width,height)>device.limits.maxTextureDimension2D) throw Error('GPU frame unavailable')
    device.pushErrorScope('out-of-memory')
    device.pushErrorScope('validation')
    context.configure({
      device, format:gpu.getPreferredCanvasFormat(), alphaMode:'opaque',
      usage:0x10 | 0x02 | 0x01, // RENDER_ATTACHMENT | COPY_DST | COPY_SRC
    })
    // The existing 2D compositor owns the replay and annotation pixels. A
    // GPU-rendered input may also be supplied directly to encodeFrames.
    const transfer = (source:Input):Input => {
      if (lost || failure) throw Error('Lost GPU presentation surface')
      device.queue.copyExternalImageToTexture(
        {source}, {texture:context.getCurrentTexture()}, {width,height},
      )
      return canvas
    }
    const test = Object.assign(document.createElement('canvas'),{width,height})
    test.getContext('2d',{alpha:false})!.fillRect(0,0,width,height)
    const frame = new VideoFrame(transfer(test), {timestamp:0, duration:1})
    frame.close()
    const invalid = await device.popErrorScope(), oom = await device.popErrorScope()
    if (invalid || oom || lost) throw Error('Unsupported WebGPU canvas capture')
    device.pushErrorScope('out-of-memory')
    device.pushErrorScope('validation')
    async function finish() {
      await device.queue.onSubmittedWorkDone()
      const validation = await device.popErrorScope(), memory = await device.popErrorScope()
      failure = validation || memory
      if (lost || failure) throw Error('GPU frame transfer failed')
    }
    return {transfer, finish, close}
  } catch {
    close()
    return null
  }
}
