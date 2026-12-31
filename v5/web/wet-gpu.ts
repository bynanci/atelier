// Optional backends for wetfield.js. Fixed RGBA8 steps prevent feedback
// precision from depending on the number of frames the display happened to show.
import { host } from './paper.js'
import type F from './wetfield.js'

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
const wgsl = `
    override width: u32;
    override height: u32;
    override rate: f32;
    override seep: f32;
    @group(0) @binding(0) var<storage,read> previous: array<u32>;
    @group(0) @binding(1) var<storage,read> incoming: array<u32>;
    @group(0) @binding(2) var<storage,read_write> outputField: array<u32>;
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
      let near=(previous[r0+x0]|previous[r0+id.x]|previous[r0+x1]|
                previous[r1+x0]|previous[i]|previous[r1+x1]|
                previous[r2+x0]|previous[r2+id.x]|previous[r2+x1]);
      if (((near & 0xffffffu) | (incoming[i] & 0xffffu))==0u) {
        outputField[i]=previous[i];
        return;
      }
      let a=unpack4x8unorm(previous[i])*255.;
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
        let local=unpack4x8unorm(previous[j])*255.;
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
      next=clamp(floor(next+.5),vec4f(0.),vec4f(255.));
      outputField[i]=pack4x8unorm(next/255.);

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
const wgsl16 = wgsl
  .replace("var<storage,read> previous: array<u32>;", "var previous: texture_2d<f32>;")
  .replace("var<storage,read_write> outputField: array<u32>;", "var outputField: texture_storage_2d<rgba16float,write>;")
  .replace("const axis =", `fn packed(i:u32)->u32 {
      let p=vec2i(i32(i%width),i32(i/width));
      let value=textureLoad(previous,p,0);
      let quantized=pack4x8unorm(value);
      // Keep the sparse-field activity test true for sub-byte float state.
      return quantized | select(0u,0x00010101u,any(value>vec4f(0.0)));
    }
    const axis =`)
  .replace("outputField[i]=previous[i];", "textureStore(outputField,vec2i(id.xy),textureLoad(previous,vec2i(id.xy),0));")
  .replaceAll(/previous\[([^\]]+)\]/g, "packed($1)")
  // Unlike the RGBA8 path, all simulation arithmetic must read the half-float
  // texture directly. Packing remains only in the sparse-neighbour bit test.
  .replace("let a=unpack4x8unorm(packed(i))*255.;", "let a=textureLoad(previous,vec2i(id.xy),0)*255.;")
  .replace("let local=unpack4x8unorm(packed(j))*255.;", "let local=textureLoad(previous,vec2i(i32(j%width),i32(j/width)),0)*255.;")
  .replace("next=clamp(floor(next+.5),0.,255.);", "next=clamp(next,vec4f(0.),vec4f(255.));")
  .replace("outputField[i]=pack4x8unorm(next/255.);", "textureStore(outputField,vec2i(id.xy),next/255.);");

async function gpuField({ w, h, rate, seep }: Settings) {
  const adapter: any = await host.navigator.gpu?.requestAdapter();
  if (!adapter) throw Error("No compute adapter");
  const use16 = adapter.features?.has?.("float32-filterable") === true;
  const device: any = await adapter.requestDevice({
    requiredFeatures: use16 ? ["float32-filterable"] : [],
  });
  const cells = w * h;
  const bytes = cells * 4;
  const stateBudget = use16 ? cells * 104 : bytes * 23;
  if (w > 1920 || h > 1080 || cells > 2_073_600 || stateBudget > 192 * 1024 * 1024 ||
      (!use16 && bytes * 9 > device.limits.maxStorageBufferBindingSize) ||
      (use16 && cells * 36 > device.limits.maxStorageBufferBindingSize)) {
    device.destroy();
    throw Error("Wet field exceeds the local GPU memory budget");
  }
  let lost = false;
  device.lost.then(() => { lost = true; });
  const close = () => device.destroy();
  device.pushErrorScope("validation");
  try {
    const code = use16 ? wgsl16 : wgsl;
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
    const rowBytes = Math.ceil(w * 8 / 256) * 256;
    const staging = device.createBuffer({
      size: use16 ? rowBytes * h : size,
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
    if (await device.popErrorScope()) throw Error("Compute storage");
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
      if (lost) throw Error("Lost device");
      device.queue.writeBuffer(input, 0, bytes);
      const encoder = device.createCommandEncoder(), pass = encoder.beginComputePass();
      pass.setPipeline(compute);
      pass.setBindGroup(0, links[current]);
      pass.dispatchWorkgroups(Math.ceil(w/8), Math.ceil(h/8));
      pass.end();
      device.queue.submit([encoder.finish()]);
      current = 1-current;
    }
    async function read() {
      const encoder = device.createCommandEncoder();
      if (use16) {
        encoder.copyTextureToBuffer(
          { texture: state[current] },
          { buffer: staging, bytesPerRow: rowBytes, rowsPerImage: h },
          { width: w, height: h },
        );
      } else encoder.copyBufferToBuffer(state[current], 0, staging, 0, size);
      device.queue.submit([encoder.finish()]);
      await staging.mapAsync(host.GPUMapMode.READ);
      try {
        const mapped = new Uint8Array(staging.getMappedRange());
        if (!use16) return mapped.slice();
        const out = new Uint8Array(size), view = new DataView(mapped.buffer, mapped.byteOffset, mapped.byteLength);
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 4; c++) {
          const half = view.getUint16(y * rowBytes + (x * 4 + c) * 2, true);
          const sign = half & 0x8000 ? -1 : 1, exponent = (half >>> 10) & 31, fraction = half & 1023;
          const value = exponent === 0 ? sign * 2 ** -14 * fraction / 1024
            : exponent === 31 ? 0 : sign * 2 ** (exponent - 15) * (1 + fraction / 1024);
          out[(y * w + x) * 4 + c] = Math.round(Math.max(0, Math.min(255, value * 255)));
        }
        return out;
      }
      finally { staging.unmap(); }
    }
    return { name: use16 ? "webgpu · rgba16float" : "webgpu · rgba8unorm", reset, step, read, close };
  } catch (e) {
    close();
    throw e;
  }
}
export default { glField, gpuField };
