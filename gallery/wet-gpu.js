// Optional backends for wetfield.js. Fixed RGBA8 steps prevent feedback
// precision from depending on the number of frames the display happened to show.
"use strict";
const AtelierWetGPU = (() => {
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
  function glField({ w, h, rate, seep }) {
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const gl = canvas.getContext("webgl2", { antialias: false, depth: false, stencil: false });
    if (!gl) throw Error("No WebGL 2");
    const textures = [], buffers = [], program = gl.createProgram();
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
      ]) {
        const shader = gl.createShader(type);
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
      function step(input) {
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

  // Full-resolution compute includes diagonal neighbours. Four axial samples
  // per diagonal sample give a nine-site stencil with less grid bias. This
  // is a surface diffusion approximation, not a full fluid solver.
  const wgsl = `
    override width: u32;
    override height: u32;
    override rate: f32;
    override seep: f32;
    @group(0) @binding(0) var<storage,read> previous: array<u32>;
    @group(0) @binding(1) var<storage,read> incoming: array<u32>;
    @group(0) @binding(2) var<storage,read_write> outputField: array<u32>;
    fn at(p: vec2i) -> vec4f {
      let q=vec2u(clamp(p,vec2i(0),vec2i(i32(width)-1,i32(height)-1)));
      return unpack4x8unorm(previous[q.y * width + q.x])*255.;
    }
    @compute @workgroup_size(8,8)
    fn main(@builtin(global_invocation_id) id: vec3u) {
      if (id.x >= width || id.y >= height) {return;}
      let i=id.y * width + id.x;
      let p=vec2i(id.xy);
      let a=at(p);
      let supply=unpack4x8unorm(incoming[i])*255.;
      let paper=supply.z/255.;
      let x=vec2i(1,0);
      let y=vec2i(0,1);
      let axial=.5*mix(at(p+y)+at(p-y),at(p+x)+at(p-x),.48+paper*.25);
      let diag=(at(p+x+y)+at(p-x+y)+at(p+x-y)+at(p-x-y))*.25;
      let avg=mix(axial,diag,.2);
      let flow=.26+.3*seep;
      let water=mix(a.x,avg.x,flow)+supply.x;
      let uptake=water*(.06+seep*.12+paper*.08);
      let cap=mix(a.y,avg.y,.14)+uptake;
      let ink=max(0.,a.z+(avg.z*avg.x-a.z*a.x)*flow/340.+supply.y);
      let bound=min(ink,1.+ink*(.063+.23*rate+.1*paper));
      var next=vec4f(water-uptake-2.-4.*rate,cap-1.-2.*rate,ink-bound,a.w+bound);
      if (supply.w>.5) { next=vec4f(0.,0.,0.,a.w+ink*select(.12,1.,supply.w<1.5)); }
      outputField[i]=pack4x8unorm(clamp(floor(next+.5),vec4f(0.),vec4f(255.))/255.);
    }`;
  async function gpuField({ w, h, rate, seep }) {
    const adapter = await navigator.gpu?.requestAdapter();
    if (!adapter) throw Error("No compute adapter");
    const device = await adapter.requestDevice();
    let lost = false;
    device.lost.then(() => { lost = true; });
    const close = () => device.destroy();
    device.pushErrorScope("validation");
    try {
      const module = device.createShaderModule({ code: wgsl });
      const compute = await device.createComputePipelineAsync({
        layout: "auto", compute: { module, entryPoint: "main", constants: { width: w, height: h, rate, seep } },
      });
      const size = w*h*4, U = GPUBufferUsage;
      const buffer = usage => device.createBuffer({ size, usage });
      const state = [0, 1].map(() => buffer(U.STORAGE | U.COPY_SRC | U.COPY_DST));
      const input = buffer(U.STORAGE | U.COPY_DST), staging = buffer(U.MAP_READ | U.COPY_DST);
      const links = state.map((s, i) => device.createBindGroup({
        layout: compute.getBindGroupLayout(0),
        entries: [s, input, state[1-i]].map((buf, binding) => ({ binding, resource: { buffer: buf } })),
      }));
      if (await device.popErrorScope()) throw Error("Compute storage");
      let current = 0;
      function reset() {
        const encoder = device.createCommandEncoder();
        encoder.clearBuffer(state[current]);
        device.queue.submit([encoder.finish()]);
      }
      function step(bytes) {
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
        encoder.copyBufferToBuffer(state[current], 0, staging, 0, size);
        device.queue.submit([encoder.finish()]);
        await staging.mapAsync(GPUMapMode.READ);
        try { return new Uint8Array(staging.getMappedRange()).slice(); }
        finally { staging.unmap(); }
      }
      return { name: "webgpu", reset, step, read, close };
    } catch (e) {
      close();
      throw e;
    }
  }
  return { glField, gpuField };
})();
