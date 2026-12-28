// Two optional local passes over the generated underpainting. Both use a
// horizontal fibre field, anisotropic capillary transport and sparse dry gaps.
// Keep the original 2D canvas pristine until a complete pass is available.
"use strict";
const AtelierPaper = (() => {
  const wgsl = `
    struct Settings { extent: vec2u, seed: u32, paper: u32 }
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
      let fibre = field(p / vec2f(6.0,2.4));
      let wash = field(p / 31.0);
      let tide = field(p / 116.0);
      let at = vec2i(id.xy)+vec2i(round(vec2f(2.2*wash+1.5*fibre,2.1*tide+0.9*grit)));
      let wet = ink(at);
      let dx = vec2i(1,0);
      let dy = vec2i(0,1);
      let seep = (ink(at+dx)+ink(at-dx))*0.37 + (ink(at+dy)+ink(at-dy))*0.13;
      let load = length(wet-paper)*0.58;
      let colour = mix(wet,seep,0.21+0.14*fibre);
      let tooth = (grit*0.062+fibre*0.053+wash*0.020+tide*0.018)*(0.58+load);
      let lift = smoothstep(1.05,1.75,grit+fibre*0.55+wash*0.23);
      let result = mix(colour,paper,lift)+vec3f(tooth);
      outputPixels[id.x+id.y*settings.extent.x] = pack4x8unorm(vec4f(result,1.0));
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
    uniform uint seed;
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
      float fibre = field(p / vec2(6.0,2.4));
      float wash = field(p / 31.0);
      float tide = field(p / 116.0);
      ivec2 at = ivec2(p)+ivec2(round(vec2(2.2*wash+1.5*fibre,2.1*tide+0.9*grit)));
      vec3 wet = ink(at);
      ivec2 dx = ivec2(1,0), dy = ivec2(0,1);
      vec3 seep = (ink(at+dx)+ink(at-dx))*0.37 + (ink(at+dy)+ink(at-dy))*0.13;
      float load = length(wet-paper)*0.58;
      vec3 colour = mix(wet,seep,0.21+0.14*fibre);
      float tooth = (grit*0.062+fibre*0.053+wash*0.020+tide*0.018)*(0.58+load);
      float lift = smoothstep(1.05,1.75,grit+fibre*0.55+wash*0.23);
      result = vec4(mix(colour,paper,lift)+vec3(tooth),1.);
    }`;

  async function webGPU() {
    const adapter = await navigator.gpu?.requestAdapter();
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

    return async ({ width, height, data }, paper, seed) => {
      if (lost || data.byteLength > device.limits.maxStorageBufferBindingSize) return null;
      const buffers = [],
        usage = GPUBufferUsage;
      function buffer(flags, size = data.byteLength) {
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
        const uniforms = buffer(usage.UNIFORM | usage.COPY_DST, 16);
        const staging = buffer(usage.MAP_READ | usage.COPY_DST);
        const colour = paper[0] | (paper[1] << 8) | (paper[2] << 16);
        device.queue.writeBuffer(input, 0, data);
        device.queue.writeBuffer(uniforms, 0, new Uint32Array([width, height, seed, colour]));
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
        await staging.mapAsync(GPUMapMode.READ);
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

  function webGL() {
    const board = document.createElement("canvas");
    const gl = board.getContext("webgl2", { alpha: false, antialias: false, depth: false });
    if (!gl) return null;
    const program = gl.createProgram();
    for (const [type, code] of [
      [gl.VERTEX_SHADER, vertex],
      [gl.FRAGMENT_SHADER, fragment],
    ]) {
      const shader = gl.createShader(type);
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
    return ({ width, height, data }, paper, seed) => {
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
  let gpu, gl;
  function limited(promise, ms) {
    let timer;
    const timeout = new Promise((resolve) => {
      timer = setTimeout(() => resolve(null), ms);
    });
    return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
  }
  async function apply(ctx, paper, edition) {
    const { width, height } = ctx.canvas;
    let frame;
    for (const backend of ["webgpu", "webgl2"]) {
      try {
        const compute = backend === "webgpu" ? await (gpu ??= limited(webGPU(), 1800)) : (gl ??= webGL());
        if (!compute) continue;
        frame ??= ctx.getImageData(0, 0, width, height);
        const output = await limited(compute(frame, paper, (edition + 1) * 13873), 2500);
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
  return { apply };
})();
