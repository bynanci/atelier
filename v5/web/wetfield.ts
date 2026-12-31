// Transient colour above a simulated study. The v1 log and its final dry
// plate remain intact. Only the first five simulated stages supply pigment.
import B from "./brush.js"
import C, { type Header, type Stroke } from "../core/chronicle.js"
import { canvasField } from "../core/engine.js"

type Action = "blot" | "dry"
type PaperEvent = { kind: Action; at_ms: number }
type Material = {
  drying_rate?: number; seepage_rate?: number; absorbency?: number; impasto_height?: number
}
type Grouped = Stroke & { strands?: number[][][]; travelAt?: (t: number) => number }
type View = { header: Header; strokes: Grouped[] }
type Item = { index: number; stage: number; start: number; wait: number }
type Moment = Item & {
  stroke: Grouped; time: number; elapsed: number; travel?: number; pause: Item | null
}
type Source = ReturnType<typeof source>
interface Field {
  name: string
  step(input: Uint8Array): void
  settle?(): Promise<void>
  reset(): void
  close(): void
  read(): Uint8Array | Promise<Uint8Array>
}

const DT = 64, LIMIT = 128, SCHEMA = "atelier.surface/v1";
const clamp = (v: number, hi = 1) => Math.max(0, Math.min(hi, v));
const steps = (t: number) => Math.max(0, Math.floor(t / DT));
const byte = (n: number) => Math.round(clamp(n, 255));

function validate(events: unknown, duration: number): PaperEvent[] {
  if (!Number.isSafeInteger(duration) || duration < 1 || duration > 60000) throw Error("Invalid study duration");
  if (!Array.isArray(events) || events.length > LIMIT) throw Error("Too many paper events");
  let last = -1;
  for (const e of events) {
    if (!e || Object.keys(e).sort().join() !== "at_ms,kind" || !["blot", "dry"].includes(e.kind)
        || !Number.isSafeInteger(e.at_ms) || e.at_ms <= last || e.at_ms >= duration || e.at_ms % DT)
      throw Error("Invalid paper event");
    last = e.at_ms;
  }
  return events.map(({ kind, at_ms }) => ({ kind, at_ms }));
}
async function serialize(root: string, events: PaperEvent[], duration: number) {
  if (!/^[a-f0-9]{64}$/.test(root) || typeof root !== "string") throw Error("Invalid v1 root");
  const value = { schema: SCHEMA, root, duration_ms: duration, events: validate(events, duration) };
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  const digest = await C.digest256(bytes);
  const sha256 = Array.from(digest, x => x.toString(16).padStart(2, "0")).join("");
  return JSON.stringify({ ...value, sha256 }) + "\n";
}
async function deserialize(text: string, root: string, duration: number): Promise<PaperEvent[]> {
  if (typeof text !== "string" || text.length > 8192) throw Error("Invalid event size");
  const { events } = JSON.parse(text);
  if (await serialize(root, events, duration) !== text) throw Error("Mismatched paper events");
  return events;
}
function edit(events: PaperEvent[], kind: Action | null, time: number, duration: number) {
  const at_ms = steps(time) * DT;
  const next = events.filter(e => e.at_ms !== at_ms);
  if (kind) next.push({ kind, at_ms });
  return validate(next.sort((a, b) => a.at_ms - b.at_ms), duration);
}

// Annotations use the unscaled material clock, even while Ma is stretched.
// A hold remaps the current bristle's travel, never the deposited geometry.
function timeOf(clock: { items: Item[] }, m: Moment) {
  if (!m.stroke.strands && m.stage !== 0 && m.stage !== 3) return null;
  if (m.pause) {
    const next = clock.items[m.pause.index];
    if (!next || m.pause.stage >= 5) return null;
    return next.start - next.wait * (m.pause.start - m.time) / m.pause.wait;
  }
  return clock.items[m.index].start + (m.travel ?? m.elapsed);
}

function source(view: View, material?: Material | null, resolution: boolean | 1 | 2 | 3 = false) {
  const { header, strokes } = view;
  if (header.track === "studio" || header.width !== 640 || header.height !== 288 ||
      ![1, 2, 4].every(i => strokes[i]?.strands && strokes[i].origin === "simulated_study"))
    throw Error("Only a grouped material study has a wet field");
  const clock = C.timeline(view), duration = clock.items[4].end;
  if (duration > 60000) throw Error("Study clock exceeds field budget");
  // WebGPU can opt into a 3× field (1920 × 864). The byte-oriented fallback
  // keeps its established half-resolution 320 × 144 workload.
  if (![false,true,1,2,3].includes(resolution)) throw Error("Invalid field scale");
  const full = resolution !== false;
  const scale = typeof resolution === 'number' ? resolution : full ? 3 : 1, stride = full ? 1 : 2;
  const w = full ? 640 * scale : 640 / stride, h = full ? 288 * scale : 288 / stride;
  const n = w * h, { seed, dry, wash_box: box, wash } = header.surface;
  const loads: number[][] = Array.from({ length: steps(duration) + 2 }, () => []);
  const heightLoads: number[][] = Array.from({ length: steps(duration) + 2 }, () => []);
  const rate = clamp(material?.drying_rate ?? dry / 255);
  const seep = clamp(material?.seepage_rate ?? material?.absorbency ?? 0.5);
  // Thin ink, watercolour and woodblock washes keep paper tooth visible but
  // do not acquire a fictitious raised oil-paint surface.
  const requestedRelief = clamp(material?.impasto_height ?? 0);
  const relief = requestedRelief > 0.1 ? requestedRelief : 0;
  const height = new Uint8Array(n);
  const fiber = new Uint8Array(n);
  for (let k = 0; k < n; k++) {
    // Deflect capillary motion with a stationary, seeded paper grain.
    const hash = Math.imul((k ^ seed) + 19, 0x45d9f3b);
    fiber[k] = (hash ^ (hash >>> 13)) & 255;
  }
  for (const stage of [1, 2, 4]) {
    const { start, stroke: s } = clock.items[stage];
    // maxInkMask visits hair by hair. Sort the contacts by material tick
    // before taking a running maximum, so a later heavy return cannot
    // move the first water past a blot or dry checkpoint.
    const mask = new Uint8Array(n);
    // Pack max coverage and derived height into one small integer. The
    // high-resolution path visits millions of hair contacts; allocating a
    // temporary object per visit noticeably raises browser GC pressure.
    const contacts = new Map<number, Map<number, number>>();
    const hairSplit = 0.5 + 0.5 / Math.sqrt(Math.max(1, s.strands!.length));
    const lines = s.strands!.map(line => line.flatMap(([x, y, , a]) =>
      full ? [x * scale, y * scale, a] : [x, y, a]));
    B.maxInkMask(lines, full ? w : 640, full ? h : 288,
      (s.radius_100 / 100) * (full ? scale : 1), (k, coverage, i, u) => {
      const x = k % (full ? w : 640), y = Math.floor(k / (full ? w : 640));
      const j = full ? k : Math.floor(x / stride) + w * Math.floor(y / stride);
      const tick = Math.ceil((start + (1 - u) * s.samples[i - 1][2] + u * s.samples[i][2]) / DT);
      const pressure = (s.samples[i - 1][3] * (1 - u) + s.samples[i][3] * u) / 255;
      const raised = byte(coverage * clamp(pressure) * relief * hairSplit);
      if (!contacts.has(tick)) contacts.set(tick, new Map());
      const row = contacts.get(tick)!;
      const prior = row.get(j) ?? 0;
      const bestCoverage = Math.max(coverage, prior & 255);
      const bestHeight = Math.max(raised, prior >>> 8);
      row.set(j, bestCoverage | (bestHeight << 8));
    });
    const ink = stage === 1 ? 0.56 : 1, water = ink * (1.4 - rate * 0.72);
    for (const tick of [...contacts.keys()].sort((a, b) => a - b)) {
      for (const [k, contact] of contacts.get(tick)!) {
        const peak = contact & 255, raised = contact >>> 8;
        const prev = mask[k];
        // A heavier return may deposit oil without widening the wet footprint.
        if (raised) heightLoads[tick].push(k, raised);
        if (peak <= prev) continue;
        // Difference after rounding keeps the total equal to the dry
        // footprint even if the hairs cross the same cell many times.
        loads[tick].push(k, byte(peak * water) - byte(prev * water), byte(peak * ink) - byte(prev * ink));
        mask[k] = peak;
      }
    }
  }
  // The 32² wash is carried in v1. Keep the liquid local to that wash.
  const shade = atob(wash), sweep = clock.items[3], [x0, y0, rx, ry] = box;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const sourceScale = full ? 1 / scale : stride;
    const u = (x * sourceScale - x0) / rx, v = (y * sourceScale - y0) / ry;
    const d = Math.hypot(u, v);
    if (!(d < 1)) continue;
    const a = shade.charCodeAt(Math.floor((v + 1) * 16) * 32 + Math.floor((u + 1) * 16));
    const amount = byte(a * (1 - d) * 0.48);
    if (amount) loads[Math.ceil((sweep.start + d * (sweep.end - sweep.start)) / DT)]
      .push(x + y * w, amount, byte(amount / 6));
  }
  const input = new Uint8Array(4 * n);
  function deposit(tick: number, command?: Action) {
    const action = command === "dry" ? 1 : command === "blot" ? 2 : 0;
    for (let k = 0; k < n; k++) {
      input[4 * k] = input[4 * k + 1] = 0;
      input[4 * k + 2] = fiber[k];
      input[4 * k + 3] = action;
    }
    const row = loads[tick];
    for (let i = 0; i < row.length; i += 3) {
      const j = row[i] * 4;
      input[j] = Math.max(input[j], row[i + 1]);
      input[j + 1] = Math.max(input[j + 1], row[i + 2]);
    }
    return input;
  }
  return { clock, duration, seed, w, h, rate, seep, relief, height, heightLoads, deposit };
}

// One consumer at a time. Rewind or change an earlier event to reset both
// GPU and scalar state. A paused view never schedules its own animation.
function solver(src: Source, engine: Field) {
  let tick = -1, prior = "", pixels: Uint8Array;
  async function read(ms: number, events: PaperEvent[] = []) {
    if (!Number.isFinite(ms)) throw Error("Invalid material time");
    const list = validate(events, src.duration);
    const key = JSON.stringify(list);
    const end = steps(clamp(ms, src.duration));
    if (key !== prior || end < tick) {
      tick = -1;
      engine.reset();
      src.height.fill(0);
      prior = key;
    }
    if (tick !== end) {
      const actions = new Map(list.map(e => [steps(e.at_ms), e.kind]));
      let pending = 0;
      while (tick < end) {
        tick++;
        engine.step(src.deposit(tick, actions.get(tick)));
        // Bound pending GPU uploads when a seek crosses many 64 ms steps.
        // The final read already waits for the last submissions.
        if (engine.settle && ++pending === 4 && tick < end) {
          await engine.settle();
          pending = 0;
        }
        const raised = src.heightLoads[tick];
        for (let i = 0; i < raised.length; i += 2) {
          const pixel = raised[i];
          src.height[pixel] = Math.min(255, src.height[pixel] + raised[i + 1]);
        }
      }
      pixels = await engine.read();
    }
    return pixels;
  }
  return { read, name: engine.name, close: () => engine.close() };
}

// Raking light from the upper left. Height comes only from deposited
// pigment. Watercolour receives a thin dark film and capillary halo.
function shade(src: Source, state: Uint8Array, data: Uint8ClampedArray, time: number) {
  const { w, h, relief, duration } = src;
  const lift = clamp((duration-time) / 210);
  for (let k = 0; k < state.length; k += 4) {
    const wet = (state[k] + 0.56 * state[k+1]) / 255;
    const pixel = k / 4, x = pixel % w, y = Math.floor(pixel / w);
    const here = src.height[pixel];
    const dx = src.height[y*w + (x ? x-1 : x)] - src.height[y*w + (x+1 < w ? x+1 : x)];
    const dy = src.height[(y ? y-1 : y)*w + x] - src.height[(y+1 < h ? y+1 : y)*w + x];
    // Central-difference normal; directional diffuse plus a restrained oil
    // highlight. Flat paper never enters the specular calculation.
    const nz = 82 * 640 / w;
    const length = Math.hypot(nz,dx,dy);
    const slope = (0.76 * dx + 0.64 * dy) / length;
    const gloss = Math.max(0, (0.38*dx + 0.32*dy + 0.866*nz) / length) ** 22;
    const light = slope + (here && slope > 0 ? 0.24 * gloss * (1-src.rate) : 0);
    const highlight = relief > 0 && here > 0 && light > 0;
    data[k] = highlight ? 255 : 22;
    data[k+1] = highlight ? 243 : 45;
    data[k+2] = highlight ? 206 : 52;
    // A little bound colour remains after a dry action. A blot removes
    // most suspended pigment before it can leave this stain.
    data[k+3] = byte(lift * (wet * 69 + state[k+2] * 0.2 + state[k+3] * 0.075
      + Math.abs(light) * relief * 165));
  }
}
export default { source, solver, shade, canvasField, validate, edit, serialize, deserialize, timeOf, steps, DT, SCHEMA, LIMIT };
