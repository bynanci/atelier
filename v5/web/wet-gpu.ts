import { host } from './paper.js'
import type F from './wetfield.js'
import { softwareName, type AdapterInfo } from './device-rules.js'

type Settings = Pick<ReturnType<typeof F.source>, 'w' | 'h' | 'rate' | 'seep'>

const fragment = `#version 300 es
precision highp float;
precision highp int;
uniform highp sampler2D prior, incoming;
uniform vec2 material;
out vec4 result;
vec4 at(ivec2 p) {
  return texelFetch(prior,clamp(p,ivec2(0),textureSize(prior,0)-1),0)*255.;
}
void main() {
  ivec2 p=ivec2(gl_FragCoord.xy);
  vec4 a=at(p), supply=texelFetch(incoming,p,0)*255.;
  float rate=material.x, seep=material.y, paper=supply.z/255.;
  float across=.48+paper*.25;
  vec4 avg=.5*mix(at(p+ivec2(0,1))+at(p-ivec2(0,1)),
                   at(p+ivec2(1,0))+at(p-ivec2(1,0)),across);
  float flow=.26+.30*seep;
  float water=mix(a.x,avg.x,flow)+supply.x;
  float uptake=water*(.06+seep*.12+paper*.08);
  float cap=mix(a.y,avg.y,.14)+uptake;
  float ink=max(0.,a.z+(avg.z*avg.x-a.z*a.x)*flow/340.+supply.y);
  float bound=min(ink,1.+ink*(.063+.23*rate+.1*paper));
  vec4 next=vec4(water-uptake-2.-4.*rate,cap-1.-2.*rate,ink-bound,a.w+bound);
  if(supply.w>.5) next=vec4(0.,0.,0.,a.w+ink*(supply.w<1.5?1.:.12));
  result=clamp(floor(next+.5),0.,255.)/255.;
}`;
function glField({ w, h, rate, seep }: Settings) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const context = canvas.getContext("webgl2", { antialias: false, depth: false, stencil: false });
  if (!context) throw Error("No WebGL 2");
  const gl = context;
  const textures: WebGLTexture[] = [], buffers: WebGLFramebuffer[] = [], program = gl.createProgram();
  let current = 0;
  function close() {
    for (const t of textures) gl.deleteTexture(t);
    for (const b of buffers) gl.deleteFramebuffer(b);
    gl.deleteProgram(program);
    gl.getExtension("WEBGL_lose_context")?.loseContext();
  }
  try {
    for (const [type, src] of [
      [gl.VERTEX_SHADER, `#version 300 es
        void main() {
          vec2 p=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2));
          gl_Position=vec4(p*2.-1.,0.,1.);
        }`],
      [gl.FRAGMENT_SHADER, fragment],
    ] as const) {
      const shader = gl.createShader(type);
      if (!shader) throw Error("No field shader");
      gl.shaderSource(shader, src);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error("No field shader");
    gl.useProgram(program);
    gl.disable(gl.DITHER);
    gl.uniform1i(gl.getUniformLocation(program, "prior"), 0);
    gl.uniform1i(gl.getUniformLocation(program, "incoming"), 1);
    gl.uniform2f(gl.getUniformLocation(program, "material"), rate, seep);
    for (let i = 0; i < 3; i++) {
      const t = gl.createTexture();
      textures.push(t);
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h);
      for (const param of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
        gl.texParameteri(gl.TEXTURE_2D, param, gl.NEAREST);
      if (i === 2) break;
      const fb = gl.createFramebuffer();
      buffers.push(fb);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE)
        throw Error("Field framebuffer unavailable");
    }
    function reset() {
      gl.bindFramebuffer(gl.FRAMEBUFFER, buffers[current]);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
    function step(input: Uint8Array) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, textures[current]);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, textures[2]);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, input);
      current = 1 - current;
      gl.bindFramebuffer(gl.FRAMEBUFFER, buffers[current]);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    function read() {
      if (gl.isContextLost()) throw Error("Lost paper context");
      const bytes = new Uint8Array(4 * w * h);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
      if (gl.getError() !== gl.NO_ERROR) throw Error("Paper readback");
      return bytes;
    }
    reset();
    return { name: "webgl2", reset, step, read, close };
  } catch (error) {
    close();
    throw error;
  }
}

// The optional 1:1 field advects water on a D2Q9 lattice. Keep nine
// populations per cell through the BGK collision, even between visible
// frames. Direction-major planes let adjacent shader lanes read a row.
// Pigment follows the fraction of surface water that came from each site.
// Both variants use the same transport equation. Only resource access and
// storage quantisation differ. Never round simulation feedback in the float path.
function kernel(use16: boolean) {
  const storage = use16 ? `
    @group(0) @binding(0) var previous: texture_2d<f32>;
    @group(0) @binding(2) var outputField: texture_storage_2d<rgba16float,write>;
    fn position(i:u32) -> vec2i {return vec2i(i32(i%width),i32(i/width));}
    fn loadField(i:u32) -> vec4f {return textureLoad(previous,position(i),0);}
    fn canFlow(i:u32) -> bool {return any(loadField(i).xyz > vec3f(0.));}
    fn storeField(i:u32, v:vec4f) {textureStore(outputField,position(i),v);}
    fn boundField(v:vec4f) -> vec4f {return clamp(v,vec4f(0.),vec4f(255.));}` : `
    @group(0) @binding(0) var<storage,read> previous: array<u32>;
    @group(0) @binding(2) var<storage,read_write> outputField: array<u32>;
    fn loadField(i:u32) -> vec4f {return unpack4x8unorm(previous[i]);}
    fn canFlow(i:u32) -> bool {return (previous[i]&0xffffffu)!=0u;}
    fn storeField(i:u32, v:vec4f) {outputField[i]=pack4x8unorm(v);}
    fn boundField(v:vec4f) -> vec4f {return clamp(floor(v+.5),vec4f(0.),vec4f(255.));}`
  return `
    override width: u32;
    override height: u32;
    override rate: f32;
    override seep: f32;
    @group(0) @binding(1) var<storage,read> incoming: array<u32>;
    ${storage}
    @group(0) @binding(3) var<storage,read> before: array<f32>;
    @group(0) @binding(4) var<storage,read_write> after: array<f32>;
    const axis = array<vec2i,9>(vec2i(0),vec2i(1,0),vec2i(-1,0),vec2i(0,1),vec2i(0,-1),
        vec2i(1,1),vec2i(-1,-1),vec2i(-1,1),vec2i(1,-1));
    const opposite = array<u32,9>(0,2,1,4,3,6,5,8,7);
    const weight = array<f32,9>(4./9.,1./9.,1./9.,1./9.,1./9.,1./36.,1./36.,1./36.,1./36.);
    @compute @workgroup_size(8,8)
    fn main(@builtin(global_invocation_id) id: vec3u) {
      if (id.x >= width || id.y >= height) {return;}
      let i=id.y * width + id.x;
      let n=width*height;
      // Most of a sheet is bare. A 3 × 3 dry neighbourhood, with no
      // source here, cannot receive any packet or capillary water this tick.
      let x0=max(id.x,1u)-1u;
      let x1=min(id.x+1u,width-1u);
      let r0=(max(id.y,1u)-1u)*width;
      let r1=id.y*width;
      let r2=min(id.y+1u,height-1u)*width;
      let near=canFlow(r0+x0)||canFlow(r0+id.x)||canFlow(r0+x1)||
               canFlow(r1+x0)||canFlow(i)||canFlow(r1+x1)||
               canFlow(r2+x0)||canFlow(r2+id.x)||canFlow(r2+x1);
      if (!near && (incoming[i] & 0xffffu)==0u) {
        storeField(i,loadField(i));
        return;
      }
      let a=loadField(i)*255.;
      let supply=unpack4x8unorm(incoming[i])*255.;
      let paper=supply.z/255.;
      let flow=(.26+.3*seep)/255.;
      var f: array<f32,9>;
      var water=0.;
      var momentum=vec2f(0.);
      var carried=0.;
      var capillary=0.;
      for (var k=0u; k<9u; k++) {
        // Pull incoming packets, reflecting a missing source back into
        // the same cell. New water enters at rest with zero net impulse.
        let q=vec2i(id.xy)-axis[k];
        let edge=any(q<vec2i(0)) || any(q>=vec2i(i32(width),i32(height)));
        let j=select(u32(q.y)*width+u32(q.x),i,edge);
        let local=loadField(j)*255.;
        // The surface byte is also the validity bit for the lazy dry path.
        // A reused plane can never reintroduce a packet from a past tick.
        let arriving=select(0.,before[select(k,opposite[k],edge)*n+j],local.x>0.);
        f[k]=arriving+weight[k]*supply.x;
        water+=f[k];
        momentum+=arriving*vec2f(axis[k]);
        carried+=local.z*arriving*flow;
        if (k>0u && k<5u) { capillary+=local.y*.25; }
      }
      let uptake=water*(.06+seep*.12+paper*.08);
      let cap=mix(a.y,capillary,.14)+uptake;
      let ink=max(0.,a.z*(1.-flow*a.x)+carried+supply.y);
      let bound=min(ink,1.+ink*(.063+.23*rate+.1*paper));
      var next=vec4f(water-uptake-2.-4.*rate,cap-1.-2.*rate,ink-bound,a.w+bound);
      if (supply.w>.5) { next=vec4f(0.,0.,0.,a.w+ink*select(.12,1.,supply.w<1.5)); }
      next=boundField(next);
      storeField(i,next/255.);

      // Fibre drag, bounded speed and under-relaxation keep every
      // population nonnegative. Renormalize after uptake and evaporation.
      let inv=1./max(water,.00001);
      let drift=momentum*inv;
      let v=drift*min(.14+.34*seep*(1.-.45*paper),.18/max(length(drift),.00001));
      let v2=dot(v,v);
      let omega=.78+.16*rate;
      for (var k=0u; k<9u; k++) {
        let u=dot(v,vec2f(axis[k]));
        let equilibrium=weight[k]*(1.+3.*u+4.5*u*u-1.5*v2);
        // A dry or blot event also empties all nine populations.
        after[k*n+i]=next.x*mix(f[k]*inv,equilibrium,omega);
      }
    }`;
}

type Format = 'auto' | 'rgba16float' | 'rgba8unorm'
const BUDGET = 192 * 1024 * 1024
function layout(w:number, h:number, use16:boolean) {
  if (![w,h].every(Number.isSafeInteger) || w < 1 || h < 1 || w > 1920 || h > 1080)
    throw RangeError('Wet field dimensions')
  const cells = w*h
  const rowBytes = use16 ? Math.ceil(w * 8 / 256) * 256 : w * 4
  const rows = use16 ? Math.min(h,128) : h
  // Two D2Q9 planes, two field planes, incoming RGBA8, one padded readback.
  const bytes = cells * (72 + (use16 ? 16 : 8) + 4) + rowBytes * rows
  if (bytes > BUDGET) throw RangeError('Wet field exceeds local GPU budget')
  return { rowBytes, rows, bytes }
}
// Map non-negative, finite binary16 values to the 0..255 scale once.
// The small host-side table avoids millions of per-frame powers in readback.
let halfScale: Float32Array | undefined
function halfValues() {
  if (!halfScale) halfScale = Float32Array.from({ length: 0x7c00 }, (_, half) => {
    const exp = half >>> 10, frac = half & 1023
    return 255 * (exp === 0 ? frac / 16777216 : 2 ** (exp-15) * (1+frac/1024))
  })
  return halfScale
}

type Adapter = {info?:AdapterInfo; isFallbackAdapter?:boolean; requestAdapterInfo?():Promise<AdapterInfo>}
type Inspect = (adapter:Adapter) => Promise<void>
async function gpuField(settings:Settings, format:Format='auto', interactive=false, inspect?:Inspect) {
  const {w,h,rate,seep} = settings
  layout(w,h,false)
  if (![rate,seep].every(n=>Number.isFinite(n)&&n>=0&&n<=1) ||
      !['auto','rgba16float','rgba8unorm'].includes(format)) throw RangeError('Invalid field settings')
  // rgba16float textureLoad/storage needs no float32-filterable feature.
  // Validate actual device allocation and pipeline creation before accepting it.
  if (format !== 'rgba8unorm') {
    try { return await createField(settings,true,interactive,inspect) }
    catch (err) { if (format !== 'auto') throw err }
  }
  return createField(settings,false,interactive,inspect)
}
async function createField({w,h,rate,seep}:Settings, use16:boolean, interactive:boolean, inspect?:Inspect) {
  const {rowBytes,rows,bytes:allocation} = layout(w,h,use16)
  const adapter: any = await host.navigator.gpu?.requestAdapter()
  if (!adapter) throw Error('No compute adapter')
  // Inspect the actual adapter before allocation, not a second request
  // which may resolve to a different device on a dual-GPU laptop.
  if (inspect) await inspect(adapter)
  // An adapter may be a CPU implementation. Keep the precision experiment
  // runnable on it, but do not enqueue a large interactive D2Q9 replay there.
  if (interactive && softwareName(adapter.info,adapter.isFallbackAdapter)) throw Error('Software compute adapter')
  const float32Filterable = !!adapter.features?.has('float32-filterable')
  const device: any = await adapter.requestDevice()
  const cells = w*h, bytes = cells*4
  if (cells*36 > Math.min(device.limits.maxStorageBufferBindingSize, device.limits.maxBufferSize) ||
      (use16 && Math.max(w,h) > device.limits.maxTextureDimension2D)) {
    device.destroy()
    throw Error('Insufficient wet field storage')
  }
  let lost = false;
  device.lost.then(() => { lost = true; });
  const close = () => device.destroy();
  device.pushErrorScope("out-of-memory");
  device.pushErrorScope("validation");
  try {
    const code = kernel(use16);
    const module = device.createShaderModule({ code });
    const compute = await device.createComputePipelineAsync({
      layout: "auto", compute: { module, entryPoint: "main", constants: { width: w, height: h, rate, seep } },
    });
    const size = bytes, U = host.GPUBufferUsage;
    const buffer = (usage: number, planes = 1) => device.createBuffer({ size: planes * size, usage });
    const T = (globalThis as any).GPUTextureUsage;
    const state: any[] = use16
      ? [0, 1].map(() => device.createTexture({
          size: [w, h], format: "rgba16float",
          usage: T.STORAGE_BINDING | T.TEXTURE_BINDING | T.COPY_SRC | T.COPY_DST,
        }))
      : [0, 1].map(() => buffer(U.STORAGE | U.COPY_SRC | U.COPY_DST));
    const water = [0, 1].map(() => buffer(U.STORAGE | U.COPY_DST, 9));
    const input = buffer(U.STORAGE | U.COPY_DST);
    const staging = device.createBuffer({
      size: rowBytes * rows,
      usage: U.MAP_READ | U.COPY_DST,
    });
    const stateResource = (i: number) => use16
      ? state[i].createView()
      : { buffer: state[i] };
    const links = state.map((_: any, i: number) => device.createBindGroup({
      layout: compute.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: stateResource(i) },
        { binding: 1, resource: { buffer: input } },
        { binding: 2, resource: stateResource(1 - i) },
        { binding: 3, resource: { buffer: water[i] } },
        { binding: 4, resource: { buffer: water[1 - i] } },
      ],
    }));
    const validation = await device.popErrorScope(), oom = await device.popErrorScope();
    if (validation || oom) throw Error("Compute storage: " + (validation || oom).message);
    let current = 0;
    function reset() {
      const encoder = device.createCommandEncoder();
      if (use16) {
        device.queue.writeTexture(
          { texture: state[current] }, new Uint16Array(cells * 4),
          { bytesPerRow: w * 8, rowsPerImage: h }, { width: w, height: h },
        );
      } else encoder.clearBuffer(state[current]);
      encoder.clearBuffer(water[current]);
      device.queue.submit([encoder.finish()]);
    }
    function step(bytes: Uint8Array) {
      if (lost || bytes.byteLength !== size) throw Error("Invalid wet field input or lost device");
      device.queue.writeBuffer(input, 0, bytes);
      const encoder = device.createCommandEncoder(), pass = encoder.beginComputePass();
      pass.setPipeline(compute);
      pass.setBindGroup(0, links[current]);
      pass.dispatchWorkgroups(Math.ceil(w/8), Math.ceil(h/8));
      pass.end();
      device.queue.submit([encoder.finish()]);
      current = 1-current;
    }
    async function download(raw: boolean) {
      if (lost) throw Error('Lost device')
      const display = new Uint8Array(raw ? 0 : size)
      const exact = raw ? new Float32Array(size) : null
      const page = current
      for (let y=0; y<h; y+=rows) {
        const height = Math.min(rows,h-y)
        const encoder = device.createCommandEncoder()
        if (use16) encoder.copyTextureToBuffer(
          {texture:state[page],origin:[0,y,0]}, {buffer:staging,bytesPerRow:rowBytes},
          {width:w,height})
        else encoder.copyBufferToBuffer(state[page],0,staging,0,size)
        device.queue.submit([encoder.finish()])
        await staging.mapAsync(host.GPUMapMode.READ)
        try {
          const bytes = staging.getMappedRange()
          if (!use16) (exact ?? display).set(new Uint8Array(bytes))
          else {
            const halves = new Uint16Array(bytes), values = halfValues()
            for(let row=0; row<height; row++) for(let j=0; j<w*4; j++) {
              const half = halves[row*rowBytes/2 + j]
              if (half >= values.length) throw Error('Non-finite or negative wet state')
              const value = values[half]
              const index = (y+row)*w*4 + j
              if (exact) exact[index] = value
              else display[index] = Math.round(Math.min(255,value))
            }
          }
        } finally { staging.unmap() }
      }
      return exact ?? display
    }
    return {name: use16 ? 'webgpu · rgba16float' : 'webgpu · rgba8unorm',
      allocation, float32Filterable, reset, step, get deviceLost() { return lost },
      read: () => download(false) as Promise<Uint8Array>,
      readState: () => download(true) as Promise<Float32Array>,
      settle: () => device.queue.onSubmittedWorkDone() as Promise<void>, close}
  } catch (e) {
    close()
    throw e
  }
}
export default {glField,gpuField,layout}
