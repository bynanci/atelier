/** Minimal ambient WebGPU DOM typings for offline browser builds without @webgpu/types. */

interface GPUError {
  readonly message: string
}

interface GPUAdapterInfo {
  readonly vendor?: string
  readonly architecture?: string
  readonly device?: string
  readonly description?: string
  readonly isFallbackAdapter?: boolean
}

interface GPUBuffer {
  mapAsync(mode: number, offset?: number, size?: number): Promise<void>
  getMappedRange(offset?: number, size?: number): ArrayBuffer
  unmap(): void
  destroy(): void
}

interface GPUTextureView {}

interface GPUTexture {
  createView(): GPUTextureView
  destroy(): void
}

interface GPUShaderModule {}

interface GPUBindGroupLayout {}

interface GPUBindGroup {}

interface GPUComputePipeline {
  getBindGroupLayout(index: number): GPUBindGroupLayout
}

interface GPUComputePassEncoder {
  setPipeline(pipeline: GPUComputePipeline): void
  setBindGroup(index: number, bindGroup: GPUBindGroup): void
  dispatchWorkgroups(x: number, y?: number, z?: number): void
  end(): void
}

interface GPURenderPassEncoder {
  end(): void
}

interface GPUCommandBuffer {}

interface GPUCommandEncoder {
  beginComputePass(): GPUComputePassEncoder
  beginRenderPass(descriptor: {
    colorAttachments: {
      view: GPUTextureView
      clearValue?: number[] | { r: number; g: number; b: number; a: number }
      loadOp: 'load' | 'clear'
      storeOp: 'store' | 'discard'
    }[]
  }): GPURenderPassEncoder
  clearBuffer(buffer: GPUBuffer, offset?: number, size?: number): void
  copyBufferToBuffer(
    source: GPUBuffer,
    sourceOffset: number,
    destination: GPUBuffer,
    destinationOffset: number,
    size: number,
  ): void
  copyTextureToBuffer(
    source: { texture: GPUTexture; origin?: [number, number, number] },
    destination: { buffer: GPUBuffer; bytesPerRow?: number; rowsPerImage?: number },
    copySize: { width: number; height: number; depthOrArrayLayers?: number },
  ): void
  finish(): GPUCommandBuffer
}

interface GPUQueue {
  submit(commandBuffers: GPUCommandBuffer[]): void
  writeBuffer(buffer: GPUBuffer, bufferOffset: number, data: ArrayBufferView): void
  writeTexture(
    destination: { texture: GPUTexture },
    data: ArrayBufferView,
    dataLayout: { bytesPerRow: number; rowsPerImage?: number },
    size: { width: number; height: number },
  ): void
  copyExternalImageToTexture(
    source: { source: HTMLCanvasElement | OffscreenCanvas | ImageBitmap },
    destination: { texture: GPUTexture },
    copySize: { width: number; height: number },
  ): void
  onSubmittedWorkDone(): Promise<void>
}

interface GPUSupportedLimits {
  readonly maxStorageBufferBindingSize: number
  readonly maxBufferSize: number
  readonly maxTextureDimension2D: number
}

interface GPUDevice {
  readonly lost: Promise<{ reason?: string; message?: string }>
  readonly limits: GPUSupportedLimits
  readonly queue: GPUQueue
  pushErrorScope(filter: 'validation' | 'out-of-memory' | 'internal'): void
  popErrorScope(): Promise<GPUError | null>
  createShaderModule(descriptor: { code: string }): GPUShaderModule
  createComputePipelineAsync(descriptor: {
    layout: 'auto'
    compute: { module: GPUShaderModule; entryPoint: string; constants?: Record<string, number> }
  }): Promise<GPUComputePipeline>
  createBindGroup(descriptor: {
    layout: GPUBindGroupLayout
    entries: { binding: number; resource: { buffer: GPUBuffer } | GPUTextureView }[]
  }): GPUBindGroup
  createCommandEncoder(): GPUCommandEncoder
  createBuffer(descriptor: { size: number; usage: number }): GPUBuffer
  createTexture(descriptor: {
    size: [number, number] | { width: number; height: number }
    format: string
    usage: number
  }): GPUTexture
  destroy(): void
}

interface GPUAdapter {
  readonly info?: GPUAdapterInfo
  readonly isFallbackAdapter?: boolean
  readonly features?: { has(feature: string): boolean }
  requestAdapterInfo?(): Promise<GPUAdapterInfo>
  requestDevice(): Promise<GPUDevice>
}

interface GPU {
  requestAdapter(options?: { powerPreference?: string; forceFallbackAdapter?: boolean }): Promise<GPUAdapter | null>
  getPreferredCanvasFormat(): string
}

interface GPUCanvasConfiguration {
  device: GPUDevice
  format: string
  usage?: number
  alphaMode?: 'opaque' | 'premultiplied'
}

interface GPUCanvasContext {
  configure(configuration: GPUCanvasConfiguration): void
  unconfigure(): void
  getConfiguration?(): (GPUCanvasConfiguration & { usage: number }) | null
  getCurrentTexture(): GPUTexture
}

declare const GPUBufferUsage: {
  readonly MAP_READ: number
  readonly MAP_WRITE: number
  readonly COPY_SRC: number
  readonly COPY_DST: number
  readonly INDEX: number
  readonly VERTEX: number
  readonly UNIFORM: number
  readonly STORAGE: number
  readonly INDIRECT: number
  readonly QUERY_RESOLVE: number
}

declare const GPUTextureUsage: {
  readonly COPY_SRC: number
  readonly COPY_DST: number
  readonly TEXTURE_BINDING: number
  readonly STORAGE_BINDING: number
  readonly RENDER_ATTACHMENT: number
}

declare const GPUMapMode: {
  readonly READ: number
  readonly WRITE: number
}

interface Navigator {
  readonly gpu?: GPU
}

interface HTMLCanvasElement {
  getContext(contextId: 'webgpu'): GPUCanvasContext | null
}
