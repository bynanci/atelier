// An orthographic x, y, time view of the same stroke log. All simplification
// and projection happens on a display copy. The pen and its clock stay intact.
import type { Log, Stroke } from "../core/chronicle.js";

export interface DisplayLog {
  header: Log["header"];
  strokes: (Stroke & { strands?: number[][][] })[];
  source?: Log;
}
interface Instant {
  time: number;
  elapsed: number;
  index: number;
  pause?: { wait: number; start: number; index: number } | null;
}
export type Geometry = NonNullable<ReturnType<typeof mesh>>;
export type Camera = ReturnType<typeof camera>;

const COLORS = ["#ebc48b", "#88d8c9", "#81c7ea", "#b2a7fb", "#f4a073", "#ff8790"];
const STAGES = ["ground", "underdrawing", "structure", "wash_glaze", "impasto_accent", "human_marks"];
const LIMITS = { desktop: 120000, mobile: 24000 };
const STRIDE = 16;
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(n, hi));
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

// Store motion and wait separately. Moving the Ma slider only changes a
// shader uniform, never the packet, elapsed clock or exported timestamps.
function axis(log: DisplayLog) {
  let move = 0,
    wait = 0;
  const starts = log.strokes.map((s) => {
    wait += s.pause_before_ms;
    const start = { move, wait };
    move += s.samples.at(-1)![2];
    return start;
  });
  function length(scale: number) {
    return move + wait * scale || 1;
  }
  function time(moment: Instant, scale: number) {
    const entry = starts[moment.index];
    let value = entry.move + moment.elapsed + entry.wait * scale;
    if (moment.pause?.wait) {
      const next = starts[moment.pause.index];
      const part = (moment.pause.start - moment.time) / moment.pause.wait;
      value = next.move + (next.wait - log.strokes[moment.pause.index].pause_before_ms * part) * scale;
    }
    return clamp(value / length(scale), 0, 1);
  }
  return { starts, length, time };
}

// Split on lifting bristles. A pen pressure of zero can be a genuine first
// or last point, so only synthetic contact coverage may break a strand.
function mesh(log: DisplayLog, limit = LIMITS.desktop, palette = (s: Stroke) => s.pigment.a) {
  const cap = Math.floor(limit / 4),
    { width, height } = log.header,
    layers = axis(log);
  const runs: [index: number, start: number, end: number, rows: number[][]][] = [];
  let full = 0;
  for (const [i, s] of log.strokes.entries()) {
    const hand = s.origin === "human_marks";
    for (const rows of s.strands || [s.samples]) {
      let start = -1;
      for (let j = 0; j <= rows.length; j++) {
        if (j < rows.length && (hand || rows[j][3])) {
          if (start < 0) start = j;
        } else if (start >= 0) {
          if (hand || j - start > 1) {
            runs.push([i, start, j - 1, rows]);
            full += Math.max(1, j - start - 1);
            if (runs.length > cap) return null;
          }
          start = -1;
        }
      }
    }
  }
  if (!full) return null;
  // Reserve corners, local pressure peaks and real dwells before thinning
  // nearly collinear sections. Never bridge a discontinuity to hit a budget.
  const critical = new Map<number[][], Uint8Array>();
  let mandatory = runs.length;
  if (full > cap) {
    for (const [, start, end, rows] of runs) {
      if (!critical.has(rows)) critical.set(rows, new Uint8Array(rows.length));
      const selected = critical.get(rows)!;
      for (let j = start + 1; j < end; j++) {
        const a = rows[j - 1],
          b = rows[j],
          c = rows[j + 1];
        const dx = b[0] - a[0],
          dy = b[1] - a[1],
          ex = c[0] - b[0],
          ey = c[1] - b[1];
        const turn = dx * ex + dy * ey < 0.93 * Math.hypot(dx, dy) * Math.hypot(ex, ey);
        if (turn || Math.abs(2 * b[3] - a[3] - c[3]) > 100 || b[2] - a[2] > 80 || c[2] - b[2] > 80) {
          selected[j] = 1;
          if (++mandatory > cap) return null;
        }
      }
    }
  }
  const optional = full - mandatory;
  const take = Math.min(optional, cap - mandatory);
  const data = new Float32Array(Math.min(full, cap) * STRIDE);
  let count = 0,
    credit = 0;
  for (const [i, start, end, rows] of runs) {
    const s = log.strokes[i],
      { move, wait } = layers.starts[i],
      stage = STAGES.indexOf(s.stage);
    const color = rgb(palette(s)),
      tint = rgb(COLORS[stage]);
    const weight = (p: number) =>
      stage === 0
        ? 0.85
        : stage === 3
          ? 1.6
          : 0.75 + Math.min(5.2, s.radius_100 / 90) * (0.24 + (0.76 * p) / (stage === 5 ? 1024 : 255));
    let previous = start;
    for (let j = start === end ? start : start + 1; j <= end; j++) {
      if (full > cap && j < end && !critical.get(rows)![j]) {
        credit += take;
        if (credit < optional) continue;
        credit -= optional;
      }
      const a = rows[previous],
        b = rows[j];
      data.set(
        [
          a[0] / width,
          a[1] / height,
          move + a[2],
          weight(a[3]),
          b[0] / width,
          b[1] / height,
          move + b[2],
          weight(b[3]),
          ...tint,
          wait,
          ...color,
          i,
        ],
        count * STRIDE,
      );
      previous = j;
      count++;
    }
  }
  return {
    data: data.subarray(0, count * STRIDE),
    count,
    full,
    axis: layers,
    vertices: count * 4,
    firstHand: log.header.track === "studio" ? 0 : log.source ? 5 : 19,
  };
}

// Column-major transform shared by the GPU and screen-space picking.
function camera(w: number, h: number, aspect: number, azimuth: number, elevation: number, zoom = 1) {
  const c = Math.cos(azimuth),
    s = Math.sin(azimuth),
    u = Math.sin(elevation),
    v = Math.cos(elevation);
  const x = Math.min(aspect, 1) * 2,
    y = Math.min(1 / aspect, 1) * 2,
    z = 1.34;
  const span = Math.hypot(x, y);
  const fit = zoom * Math.min((0.86 * w) / span, (0.83 * h) / (span * u + z * v));
  const right = (fit * 2) / w,
    up = (fit * 2) / h;
  const a = [x * c * right, x * s * u * up, (x * s * v) / 3, 0];
  const b = [y * s * right, -y * c * u * up, (-y * c * v) / 3, 0];
  const t = [0, z * v * up, (-z * u) / 3, 0];
  const m = new Float32Array([...a, ...b, ...t, 0, 0, 0, 1]);
  for (let k = 0; k < 3; k++) m[12 + k] = -(m[k] + m[k + 4] + m[k + 8]) * 0.5;
  function project(x: number, y: number, z: number) {
    return [
      ((m[0] * x + m[4] * y + m[8] * z + m[12] + 1) * w) / 2,
      ((1 - m[1] * x - m[5] * y - m[9] * z - m[13]) * h) / 2,
      m[2] * x + m[6] * y + m[10] * z + m[14],
    ];
  }
  return { matrix: m, project };
}

function hitTest(geometry: Geometry, view: Camera, scale: number, x: number, y: number, tolerance = 8) {
  const { data, axis } = geometry,
    total = axis.length(scale);
  let best = null,
    bestD = tolerance * tolerance;
  for (let k = 0; k < data.length; k += STRIDE) {
    const t0 = (data[k + 2] + data[k + 11] * scale) / total,
      t1 = (data[k + 6] + data[k + 11] * scale) / total;
    const a = view.project(data[k], data[k + 1], t0),
      b = view.project(data[k + 4], data[k + 5], t1);
    const dx = b[0] - a[0],
      dy = b[1] - a[1];
    const f = clamp(((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1), 0, 1);
    const distance = (x - a[0] - f * dx) ** 2 + (y - a[1] - f * dy) ** 2;
    if (distance > bestD) continue;
    const px = data[k] + (data[k + 4] - data[k]) * f,
      py = data[k + 1] + (data[k + 5] - data[k + 1]) * f;
    if (px < 0 || px > (data[k + 15] >= geometry.firstHand ? 1 : 0.9) || py < 0 || py > 1) continue;
    const depth = a[2] + (b[2] - a[2]) * f;
    if (best && distance === bestD && depth > best.depth) continue;
    best = { index: data[k + 15], x: px, y: py, z: t0 + (t1 - t0) * f, depth };
    bestD = distance;
  }
  return best;
}

const RIBBON = `#version 300 es
    uniform highp sampler2D segments;
    uniform highp vec2 windowT;
    uniform bool contextPass;
    uniform int segmentCount;
    uniform mat4 view;
    uniform vec2 viewport;
    uniform vec2 clock;
    uniform float resolution;
    uniform bool pigments;
    uniform float firstHand;
    out vec2 uv;
    flat out float edgeX;
    out vec3 colour;
    out float time;
    out vec2 cap;
    void main() {
      int segment=gl_VertexID/4;
      int offset=segment*4;
      if(gl_InstanceID*textureSize(segments,0).x/4+segment>=segmentCount) {
        gl_Position=vec4(2.0,2.0,2.0,1.0);
        return;
      }
      vec4 a=texelFetch(segments,ivec2(offset,gl_InstanceID),0);
      vec4 b=texelFetch(segments,ivec2(offset+1,gl_InstanceID),0);
      vec4 stageWait=texelFetch(segments,ivec2(offset+2,gl_InstanceID),0);
      vec4 inkIndex=texelFetch(segments,ivec2(offset+3,gl_InstanceID),0);
      bool tip=gl_VertexID%4>=2;
      float side=(gl_VertexID%2==0)?-1.0:1.0;
      vec2 times=(vec2(a.z,b.z)+stageWait.w*clock.x)/clock.y;
      // Cull whole segments in the opposite pass. A crossing still needs
      // fragment-level clipping where it intersects the edge of the window.
      if(contextPass ? (times.x>=windowT.x && times.y<=windowT.y)
                     : (times.y<windowT.x || times.x>windowT.y)) {
        gl_Position=vec4(2.0,2.0,2.0,1.0);
        return;
      }
      vec4 p=view*vec4(a.xy,times.x,1.0),q=view*vec4(b.xy,times.y,1.0);
      vec2 dir=(q.xy-p.xy)*viewport;
      float len=length(dir);
      vec2 tangent=len>0.0001?dir/len:vec2(1.0,0.0);
      float width=(tip?b.w:a.w)*resolution;
      float extension=(tip?1.0:-1.0)*min(width,0.8*resolution);
      if(len<0.1)extension=(tip?1.0:-1.0)*width;
      gl_Position=tip?q:p;
      gl_Position.xy+=2.0*(side*width*vec2(-tangent.y,tangent.x)+extension*tangent)/viewport;
      time=tip?times.y:times.x;
      uv=tip?b.xy:a.xy;
      cap=vec2(side,len<0.1?(tip?1.0:-1.0):0.0);
      edgeX=inkIndex.w>=firstHand?1.0:0.9;
      colour=pigments?inkIndex.rgb:stageWait.rgb;
    }`;
const INK = `#version 300 es
    precision highp float;
    in vec2 uv;
    flat in float edgeX;
    in vec3 colour;
    in float time;
    in vec2 cap;
    uniform vec2 windowT;
    uniform bool contextPass;
    out vec4 fragment;
    void main() {
      if(min(uv.x,uv.y)<0.0||uv.x>edgeX||uv.y>1.0||length(cap)>1.0)discard;
      bool outside=time<windowT.x||time>windowT.y;
      if(contextPass!=outside)discard;
      float edge=1.0-smoothstep(0.72,1.0,length(cap));
      fragment=outside?vec4(vec3(0.73),0.16*edge):vec4(colour*(0.92+0.08*edge),0.94*edge);
    }`;
const PLANE = `#version 300 es
    uniform mat4 view;
    uniform float level;
    out vec2 uv;
    void main(){
      uv=vec2(float(gl_VertexID%2),float(gl_VertexID/2));
      gl_Position=view*vec4(uv,level,1.0);
    }`;
const PAPER = `#version 300 es
    precision highp float;
    in vec2 uv;
    uniform sampler2D page;
    uniform float level;
    out vec4 fragment;
    void main(){
      if(level<0.0)fragment=vec4(texture(page,uv).rgb,0.92);
      else{
        vec2 cell=abs(fract(uv*vec2(10.0,5.0)-0.5)-0.5)/max(fwidth(uv*vec2(10.0,5.0)),vec2(0.0001));
        float grid=1.0-min(1.0,min(cell.x,cell.y));
        fragment=vec4(0.64,0.88,0.84,0.075+0.14*grid);
      }
    }`;

function graphics(canvas: HTMLCanvasElement, geometry: Geometry, floor: HTMLCanvasElement) {
  // The fragment shader already softens ribbon edges. Reserve multisampling
  // for sparse studies so dense pen logs do not need a second large buffer.
  const context = canvas.getContext("webgl2", {
    alpha: false,
    antialias: geometry.vertices <= 4096,
    depth: true,
  });
  if (!context || context.isContextLost()) return null;
  const gl = context;
  // Some mobile adapters cannot upload the maximum 4096px log. Keep
  // the original full-resolution drawing available in the other views.
  if (Math.max(floor.width, floor.height) > gl.getParameter(gl.MAX_TEXTURE_SIZE)) return null;
  const dispose: (() => void)[] = [];
  function own<T>(obj: T | null, remove: (object: T | null) => void): T {
    if (!obj) throw Error("Unable to allocate time view");
    dispose.push(() => remove.call(gl, obj));
    return obj;
  }
  function destroy(release = false) {
    if (!gl.isContextLost()) for (const fn of dispose.reverse()) fn();
    dispose.length = 0;
    if (release && !gl.isContextLost()) gl.getExtension("WEBGL_lose_context")?.loseContext();
  }
  function shader(kind: number, src: string) {
    const sh = own(gl.createShader(kind), gl.deleteShader);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(sh) ?? "Shader failed to compile");
    return sh;
  }
  function program(vs: string, fs: string, names: string) {
    const p = own(gl.createProgram(), gl.deleteProgram);
    gl.attachShader(p, shader(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, shader(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p) ?? "Shader failed to link");
    return { p, uniforms: Object.fromEntries(names.split(" ").map((n) => [n, gl.getUniformLocation(p, n)])) };
  }
  try {
    const ribbon = program(
      RIBBON,
      INK,
      "view viewport clock resolution windowT pigments firstHand contextPass segments segmentCount",
    );
    const plane = program(PLANE, PAPER, "view level");
    const vao = own(gl.createVertexArray(), gl.deleteVertexArray);
    gl.bindVertexArray(vao);
    // Each instance draws a block of quads. A row of RGBA32F texels holds
    // the unmodified endpoints for that block, uploaded once per log.
    const batch = Math.min(250, geometry.count),
      instances = Math.ceil(geometry.count / batch);
    const data = new Float32Array(instances * batch * STRIDE);
    data.set(geometry.data);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, own(gl.createTexture(), gl.deleteTexture));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, batch * 4, instances, 0, gl.RGBA, gl.FLOAT, data);
    gl.activeTexture(gl.TEXTURE0);
    const indices = new Uint16Array(batch * 6);
    for (let i = 0; i < batch; i++) {
      const j = i * 4;
      indices.set([j, j + 1, j + 2, j + 2, j + 1, j + 3], i * 6);
    }
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, own(gl.createBuffer(), gl.deleteBuffer));
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    gl.bindTexture(gl.TEXTURE_2D, own(gl.createTexture(), gl.deleteTexture));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, floor);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    if (gl.getError() !== gl.NO_ERROR) throw Error("Unable to allocate time view");
    gl.clearColor(0.075, 0.157, 0.176, 1);
    function draw(view: Camera, { scale = 1, slice = 1, window = 1, pigments = false, dpr = 1 } = {}) {
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.useProgram(plane.p);
      gl.uniformMatrix4fv(plane.uniforms.view, false, view.matrix);
      gl.uniform1f(plane.uniforms.level, -0.008);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.depthMask(false);
      gl.uniform1f(plane.uniforms.level, slice);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.useProgram(ribbon.p);
      gl.bindVertexArray(vao);
      gl.uniformMatrix4fv(ribbon.uniforms.view, false, view.matrix);
      gl.uniform2f(ribbon.uniforms.viewport, canvas.width, canvas.height);
      gl.uniform2f(ribbon.uniforms.clock, scale, geometry.axis.length(scale));
      gl.uniform1f(ribbon.uniforms.resolution, dpr);
      gl.uniform1i(ribbon.uniforms.pigments, Number(pigments));
      gl.uniform1f(ribbon.uniforms.firstHand, geometry.firstHand);
      gl.uniform1i(ribbon.uniforms.segments, 1);
      gl.uniform1i(ribbon.uniforms.segmentCount, geometry.count);
      const start = clamp(slice - window / 2, 0, 1 - window);
      gl.uniform2f(ribbon.uniforms.windowT, start, start + window);
      if (window < 1) {
        gl.uniform1i(ribbon.uniforms.contextPass, 1);
        gl.drawElementsInstanced(gl.TRIANGLES, indices.length, gl.UNSIGNED_SHORT, 0, instances);
      }
      gl.depthMask(true);
      gl.uniform1i(ribbon.uniforms.contextPass, 0);
      gl.drawElementsInstanced(gl.TRIANGLES, indices.length, gl.UNSIGNED_SHORT, 0, instances);
      gl.bindVertexArray(null);
    }
    return { draw, destroy, instances };
  } catch (e) {
    destroy();
    throw e;
  }
}
export default { axis, mesh, camera, hitTest, graphics, LIMITS, COLORS };
