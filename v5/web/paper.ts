// Two optional local passes over the generated underpainting. Both use a
// horizontal fibre field, anisotropic capillary transport and sparse dry gaps.
// Keep the original 2D canvas pristine until a complete pass is available.
// Minimal optional WebGPU interfaces for DOM builds which lack GPU typings.
// Resolve navigator and the mode constants lazily so CPU-only hosts stay usable.
interface BufferResource {
  mapAsync(mode: number): Promise<void>
  getMappedRange(): ArrayBuffer
  unmap(): void
  destroy(): void
}
interface Pipeline {
  getBindGroupLayout(index: number): object
}
interface Encoder {
  beginComputePass(): {
    setPipeline(pipeline: Pipeline): void
    setBindGroup(index: number, group: object): void
    dispatchWorkgroups(x: number, y: number): void
    end(): void
  }
  clearBuffer(buffer: BufferResource): void
  copyBufferToBuffer(from: BufferResource, start: number, to: BufferResource, offset: number, length: number): void
  finish(): object
}
interface Device {
  lost: Promise<unknown>
  limits: { maxStorageBufferBindingSize: number }
  queue: {
    submit(commands: object[]): void
    writeBuffer(buffer: BufferResource, offset: number, data: ArrayBufferView): void
  }
  pushErrorScope(filter: 'validation' | 'out-of-memory'): void
  popErrorScope(): Promise<object | null>
  createShaderModule(descriptor: {code: string}): object
  createComputePipelineAsync(descriptor: {
    layout: 'auto'
    compute: {module: object; entryPoint: string; constants?: Record<string, number>}
  }): Promise<Pipeline>
  createBindGroup(descriptor: {
    layout: object
    entries: {binding: number; resource: {buffer: BufferResource}}[]
  }): object
  createCommandEncoder(): Encoder
  createBuffer(descriptor: {size: number; usage: number}): BufferResource
  destroy(): void
}
export const host = globalThis as typeof globalThis & {
  navigator: {gpu?: {requestAdapter(): Promise<{requestDevice(): Promise<Device>} | null>}}
  GPUBufferUsage: Record<'STORAGE' | 'UNIFORM' | 'COPY_DST' | 'COPY_SRC' | 'MAP_READ', number>
  GPUMapMode: {READ: number}
}
type Pass<T> = (frame: ImageData, paper: number[], seed: number, flow: number[], support: number[]) => T
type Surface = {flow?: number[]; support?: number[]}
type Pixels = Uint8ClampedArray<ArrayBuffer> | null

const wgsl = `
    struct Settings { extent: vec2u, seed: u32, paper: u32, flow: vec4f, support: vec4f }
    @group(0) @binding(0) var<storage,read> pixels: array<u32>;
    @group(0) @binding(1) var<storage,read_write> outputPixels: array<u32>;
    @group(0) @binding(2) var<uniform> settings: Settings;

    fn ink(p: vec2i) -> vec3f {
      let q = vec2u(clamp(p, vec2i(0), vec2i(settings.extent)-vec2i(1)));
      return unpack4x8unorm(pixels[q.x+q.y*settings.extent.x]).rgb;
    }
    fn grain(p: vec2u) -> f32 {
      var v = (p.x*1597334677u) ^ (p.y*3812015801u) ^ settings.seed;
      v = (v ^ (v >> 16u)) * 2246822519u;
      return f32(v ^ (v >> 13u)) / 2147483648.0 - 1.0;
    }
    fn field(p: vec2f) -> f32 {
      let i = vec2u(floor(p));
      let f = smoothstep(vec2f(0),vec2f(1),fract(p));
      return mix(mix(grain(i), grain(i+vec2u(1,0)), f.x),
                 mix(grain(i+vec2u(0,1)), grain(i+vec2u(1)), f.x), f.y);
    }
    @compute @workgroup_size(8,8)
    fn main(@builtin(global_invocation_id) id: vec3u) {
      if (any(id.xy >= settings.extent)) { return; }
      let p = vec2f(id.xy);
      let paper = unpack4x8unorm(settings.paper).rgb;
      let grit = grain(id.xy);
      let flow = settings.flow;
      let support = settings.support;
      let kind = i32(support.w);
      let fibre = field(p / (vec2f(1.0+support.y*2.5,1.0)*support.x));
      let wash = field(p / 31.0);
      let tide = field(p / 116.0);
      let drift = 0.24 + flow.x * 1.22;
      let at = vec2i(id.xy)+vec2i(round(vec2f(2.2*wash+1.5*fibre,2.1*tide+0.9*grit)*drift));
      let wet = ink(at);
      let dx = vec2i(1,0);
      let dy = vec2i(0,1);
      let east = ink(at+dx);
      let west = ink(at-dx);
      let north = ink(at-dy);
      let south = ink(at+dy);
      let lateral = 0.25 + 0.14*support.y;
      let seep = (east+west)*lateral + (north+south)*(0.5-lateral);
      let load = length(wet-paper)*0.58;
      let margin = length(p/vec2f(settings.extent)-vec2f(0.5));
      let diffuse = flow.x*(0.20+0.12*fibre)+flow.w*margin*0.36;
      let colour = mix(wet,seep,diffuse);
      var tooth = grit*0.062+fibre*0.053+wash*0.020+tide*0.018;
      if (kind == 2 || kind == 6 || kind == 7) {
        tooth += 0.014*sin(p.x*2.4)*sin(p.y*2.4);
      } else if (kind == 3) {
        tooth = tooth*0.32 + 0.027*step(0.992,max(fract(p.x/136.0),fract(p.y/136.0)));
      } else if (kind == 4 || kind == 8) {
        tooth += 0.022*sin(p.y*0.89 + wash*1.1);
      } else if (kind == 5 || kind == 9) {
        tooth = tooth*0.64 + 0.018*wash;
      }
      let relief = dot(west+north-east-south,vec3f(0.12))*support.z;
      let shade = tooth*(0.46+load)*flow.y + relief;
      let lift = smoothstep(1.6-flow.z,2.15-flow.z,grit+fibre*0.55+wash*0.23);
      let pigment = mix(colour,paper,lift)+vec3f(shade);
      outputPixels[id.x+id.y*settings.extent.x] = pack4x8unorm(vec4f(pigment,1.0));
    }`;

const vertex = `#version 300 es
    void main() {
      vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
      gl_Position = vec4(p*2.-1.,0.,1.);
    }`;
const fragment = `#version 300 es
    precision highp float;
    precision highp int;
    uniform sampler2D pixels;
    uniform vec3 paper;
    uniform uint seed;\n    uniform vec4 flow, support;
    out vec4 result;

    vec3 ink(ivec2 at) {
      return texelFetch(pixels,clamp(at,ivec2(0),textureSize(pixels,0)-1),0).rgb;
    }
    float grain(uvec2 p) {
      uint v = (p.x*1597334677u) ^ (p.y*3812015801u) ^ seed;
      v = (v ^ (v >> 16u)) * 2246822519u;
      return float(v ^ (v >> 13u)) / 2147483648.0 - 1.0;
    }
    float field(vec2 p) {
      uvec2 i = uvec2(floor(p));
      vec2 f = smoothstep(0.,1.,fract(p));
      return mix(mix(grain(i), grain(i+uvec2(1,0)), f.x),
                 mix(grain(i+uvec2(0,1)), grain(i+uvec2(1)), f.x), f.y);
    }
    void main() {
      vec2 p = floor(gl_FragCoord.xy);
      float grit = grain(uvec2(p));
      int kind = int(support.w);
      float fibre = field(p / (vec2(1.0+support.y*2.5,1.0)*support.x));
      float wash = field(p / 31.0);
      float tide = field(p / 116.0);
      float drift = 0.24 + flow.x * 1.22;
      ivec2 at = ivec2(p)+ivec2(round(vec2(2.2*wash+1.5*fibre,2.1*tide+0.9*grit)*drift));
      vec3 wet = ink(at);
      ivec2 dx = ivec2(1,0);
      ivec2 dy = ivec2(0,1);
      vec3 east = ink(at+dx);
      vec3 west = ink(at-dx);
      vec3 north = ink(at-dy);
      vec3 south = ink(at+dy);
      float lateral = 0.25 + 0.14*support.y;
      vec3 seep = (east+west)*lateral + (north+south)*(0.5-lateral);
      float load = length(wet-paper)*0.58;
      float margin = length(p/vec2(textureSize(pixels,0))-vec2(0.5));
      float diffuse = flow.x*(0.20+0.12*fibre)+flow.w*margin*0.36;
      vec3 colour = mix(wet,seep,diffuse);
      float tooth = grit*0.062+fibre*0.053+wash*0.020+tide*0.018;
      if (kind == 2 || kind == 6 || kind == 7) {
        tooth += 0.014*sin(p.x*2.4)*sin(p.y*2.4);
      } else if (kind == 3) {
        tooth = tooth*0.32 + 0.027*step(0.992,max(fract(p.x/136.0),fract(p.y/136.0)));
      } else if (kind == 4 || kind == 8) {
        tooth += 0.022*sin(p.y*0.89 + wash*1.1);
      } else if (kind == 5 || kind == 9) {
        tooth = tooth*0.64 + 0.018*wash;
      }
      float relief = dot(west+north-east-south,vec3(0.12))*support.z;
      float shade = tooth*(0.46+load)*flow.y + relief;
      float lift = smoothstep(1.6-flow.z,2.15-flow.z,grit+fibre*0.55+wash*0.23);
      vec3 pigment = mix(colour,paper,lift)+vec3(shade);
      result = vec4(pigment,1.);\n    }`;

async function webGPU(): Promise<Pass<Promise<Pixels>> | null> {
  const adapter = await host.navigator.gpu?.requestAdapter();
  if (!adapter) return null;
  const device = await adapter.requestDevice();
  let lost = false;
  device.lost.then(() => {
    lost = true;
  });
  device.pushErrorScope("validation");
  let pipeline;
  try {
    const module = device.createShaderModule({ code: wgsl });
    pipeline = await device.createComputePipelineAsync({
      layout: "auto",
      compute: { module, entryPoint: "main" },
    });
  } finally {
    if ((await device.popErrorScope()) || !pipeline) device.destroy();
  }

  return async ({ width, height, data }, paper, seed, flow, support) => {
    if (lost || data.byteLength > device.limits.maxStorageBufferBindingSize) return null;
    const buffers: BufferResource[] = [],
      usage = host.GPUBufferUsage;
    function buffer(flags: number, size = data.byteLength) {
      const b = device.createBuffer({ size, usage: flags });
      buffers.push(b);
      return b;
    }
    device.pushErrorScope("validation");
    device.pushErrorScope("out-of-memory");
    let result, allocationError, invalid;
    try {
      const input = buffer(usage.STORAGE | usage.COPY_DST);
      const output = buffer(usage.STORAGE | usage.COPY_SRC);
      const uniforms = buffer(usage.UNIFORM | usage.COPY_DST, 48);
      const staging = buffer(usage.MAP_READ | usage.COPY_DST);
      const colour = paper[0] | (paper[1] << 8) | (paper[2] << 16);
      device.queue.writeBuffer(input, 0, data);
      device.queue.writeBuffer(uniforms, 0, new Uint32Array([width, height, seed, colour]));
      device.queue.writeBuffer(uniforms, 16, new Float32Array([...flow, ...support]));
      const bind = device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: [input, output, uniforms].map((buffer, binding) => ({ binding, resource: { buffer } })),
      });
      const encoder = device.createCommandEncoder();
      const pass = encoder.beginComputePass();
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, bind);
      pass.dispatchWorkgroups(Math.ceil(width / 8), Math.ceil(height / 8));
      pass.end();
      encoder.copyBufferToBuffer(output, 0, staging, 0, data.byteLength);
      device.queue.submit([encoder.finish()]);
      await staging.mapAsync(host.GPUMapMode.READ);
      result = new Uint8ClampedArray(staging.getMappedRange().slice(0));
      staging.unmap();
    } finally {
      buffers.forEach((b) => b.destroy());
      allocationError = await device.popErrorScope();
      invalid = await device.popErrorScope();
    }
    return lost || allocationError || invalid ? null : result;
  };
}

function webGL(): Pass<Pixels> | null {
  const board = document.createElement("canvas");
  const gl = board.getContext("webgl2", { alpha: false, antialias: false, depth: false });
  if (!gl) return null;
  const program = gl.createProgram();
  for (const [type, code] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(type);
    if (!shader) { gl.deleteProgram(program); return null; }
    gl.shaderSource(shader, code);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }
  const capacity = gl.getParameter(gl.MAX_TEXTURE_SIZE);
  return ({ width, height, data }, paper, seed, flow, support) => {
    if (gl.isContextLost() || Math.max(width, height) > capacity) return null;
    board.width = width;
    board.height = height;
    if (gl.drawingBufferWidth !== width || gl.drawingBufferHeight !== height) return null;
    gl.viewport(0, 0, width, height);
    gl.useProgram(program);
    gl.uniform3fv(
      gl.getUniformLocation(program, "paper"),
      paper.map((v) => v / 255),
    );
    gl.uniform1ui(gl.getUniformLocation(program, "seed"), seed);
    gl.uniform4fv(gl.getUniformLocation(program, "flow"), flow);
    gl.uniform4fv(gl.getUniformLocation(program, "support"), support);
    const texture = gl.createTexture();
    try {
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA8,
        width,
        height,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
      );
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      const result = new Uint8Array(data.byteLength);
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, result);
      return gl.isContextLost() || gl.getError() !== gl.NO_ERROR
        ? null
        : new Uint8ClampedArray(result.buffer);
    } finally {
      gl.deleteTexture(texture);
    }
  };
}

// Initialise on a request to paint. A lost context, denied adapter or stalled
// driver can only affect this scratch pass. No late result writes to the page.
let gpu: ReturnType<typeof webGPU> | false | undefined
let gl: ReturnType<typeof webGL> | false | undefined
function limited<T>(promise: T | Promise<T>, ms: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}
async function apply(ctx: CanvasRenderingContext2D, paper: number[], edition: number, material?: Surface | null) {
  const flow = material?.flow ?? [0.62, 1, 0.5, 0.54];
  const support = material?.support ?? [2.4, 0.6, 0, 0];
  const { width, height } = ctx.canvas;
  let frame;
  for (const backend of ["webgpu", "webgl2"] as const) {
    try {
      const compute = backend === "webgpu" ? await (gpu ??= limited(webGPU(), 1800)) : (gl ??= webGL());
      if (!compute) continue;
      frame ??= ctx.getImageData(0, 0, width, height);
      const output = await limited(compute(frame, paper, (edition + 1) * 13873, flow, support), 2500);
      if (output) {
        ctx.putImageData(new ImageData(output, width, height), 0, 0);
        return backend;
      }
    } catch {
      // A denied GPU request should be indistinguishable from no adapter.
    }
    if (backend === "webgpu") gpu = false;
    else gl = false;
  }
  return null;
}
export default { apply };
