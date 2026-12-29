// Transient colour above a simulated study. No hand, canvas readback, upload
// or wall clock is an input. The v1 log and its final dry plate stay intact.
"use strict";
const AtelierWetfield = (() => {
  const node = typeof module !== "undefined" && module.exports;
  const B = node ? require("./brush.js") : AtelierBrush;
  const C = node ? require("./chronicle.js") : AtelierChronicle;
  const DT = 64, LIMIT = 128, SCHEMA = "atelier.surface/v1";
  const clamp = (v, hi = 1) => Math.max(0, Math.min(hi, v));
  const steps = t => Math.max(0, Math.floor(t / DT));
  const byte = n => Math.round(clamp(n, 255));

  function validate(events, duration) {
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
  async function serialize(root, events, duration) {
    if (!/^[a-f0-9]{64}$/.test(root) || typeof root !== "string") throw Error("Invalid v1 root");
    const value = { schema: SCHEMA, root, duration_ms: duration, events: validate(events, duration) };
    const bytes = new TextEncoder().encode(JSON.stringify(value));
    const digest = await C.digest256(bytes);
    const sha256 = Array.from(digest, x => x.toString(16).padStart(2, "0")).join("");
    return JSON.stringify({ ...value, sha256 }) + "\n";
  }
  async function deserialize(text, root, duration) {
    if (typeof text !== "string" || text.length > 8192) throw Error("Invalid event size");
    const { events } = JSON.parse(text);
    if (await serialize(root, events, duration) !== text) throw Error("Mismatched paper events");
    return events;
  }
  function edit(events, kind, time, duration) {
    const at_ms = steps(time) * DT;
    const next = events.filter(e => e.at_ms !== at_ms);
    if (kind) next.push({ kind, at_ms });
    return validate(next.sort((a, b) => a.at_ms - b.at_ms), duration);
  }

  // Annotations use the unscaled material clock, even while Ma is stretched.
  // A hold remaps the current bristle's travel, never the deposited geometry.
  function timeOf(clock, m) {
    if (!m.stroke.strands && m.stage !== 0 && m.stage !== 3) return null;
    if (m.pause) {
      const next = clock.items[m.pause.index];
      if (!next || m.pause.stage >= 5) return null;
      return next.start - next.wait * (m.pause.start - m.time) / m.pause.wait;
    }
    return clock.items[m.index].start + (m.travel ?? m.elapsed);
  }

  function source(view, material, full = false) {
    const { header, strokes } = view;
    if (header.track === "studio" || header.width !== 640 || header.height !== 288 ||
        ![1, 2, 4].every(i => strokes[i]?.strands && strokes[i].origin === "simulated_study"))
      throw Error("Only a grouped material study has a wet field");
    const clock = C.timeline(view), duration = clock.items[4].end;
    if (duration > 60000) throw Error("Study clock exceeds field budget");
    const stride = full ? 1 : 2, w = 640 / stride, h = 288 / stride;
    const n = w * h, { seed, dry, wash_box: box, wash } = header.surface;
    const loads = Array.from({ length: steps(duration) + 2 }, () => []);
    const rate = clamp(material?.drying_rate ?? dry / 255);
    const seep = clamp(material?.seepage_rate ?? material?.absorbency ?? 0.5);
    const relief = clamp(material?.impasto_height ?? 0);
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
      const contacts = new Map();
      const lines = s.strands.map(line => line.flatMap(([x, y, , a]) => [x, y, a]));
      B.maxInkMask(lines, 640, 288, s.radius_100 / 100, (k, coverage, i, u) => {
        const x = k % 640, y = Math.floor(k / 640);
        const j = Math.floor(x / stride) + w * Math.floor(y / stride);
        const tick = Math.ceil((start + (1 - u) * s.samples[i - 1][2] + u * s.samples[i][2]) / DT);
        if (!contacts.has(tick)) contacts.set(tick, new Map());
        const row = contacts.get(tick);
        row.set(j, Math.max(coverage, row.get(j) || 0));
      });
      const ink = stage === 1 ? 0.56 : 1, water = ink * (1.4 - rate * 0.72);
      for (const tick of [...contacts.keys()].sort((a, b) => a - b)) {
        for (const [k, peak] of contacts.get(tick)) {
          const prev = mask[k];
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
      const u = (x * stride - x0) / rx, v = (y * stride - y0) / ry;
      const d = Math.hypot(u, v);
      if (!(d < 1)) continue;
      const a = shade.charCodeAt(Math.floor((v + 1) * 16) * 32 + Math.floor((u + 1) * 16));
      const amount = byte(a * (1 - d) * 0.48);
      if (amount) loads[Math.ceil((sweep.start + d * (sweep.end - sweep.start)) / DT)]
        .push(x + y * w, amount, byte(amount / 6));
    }
    const input = new Uint8Array(4 * n);
    function deposit(tick, command) {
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
    return { clock, duration, seed, w, h, rate, seep, relief, deposit };
  }

  // Four channels in byte units. Surface film flows along height differences.
  // Fibres take up water and diffuse it more slowly. Suspended colour travels
  // with the film, then binds to the sheet. Fixed step with reflecting edges.
  function canvasField({ w, h, rate, seep }) {
    let a = new Uint8Array(w * h * 4), b = new Uint8Array(a.length);
    function step(input) {
      for (let k = 0; k < a.length; k += 4) {
        const west = k % (4 * w) ? k - 4 : k, east = (k + 4) % (4 * w) ? k + 4 : k;
        const north = k >= w * 4 ? k - 4 * w : k, south = k + 4 * w < a.length ? k + 4 * w : k;
        const film = a[k], cap = a[k+1], mobile = a[k+2], fixed = a[k+3];
        if (!(film || cap || mobile || input[k] || input[k+1] ||
            a[west] || a[east] || a[north] || a[south] ||
            a[west+1] || a[east+1] || a[north+1] || a[south+1])) {
          b[k] = b[k+1] = b[k+2] = 0;
          b[k+3] = fixed;
          continue;
        }
        const paper = input[k+2] / 255, across = 0.48 + paper * 0.25;
        const mean = i => ((a[west+i] + a[east+i]) * across + (a[north+i] + a[south+i]) * (1-across)) * 0.5;
        const level = mean(0), flow = 0.26 + 0.3 * seep;
        let water = film + flow * (level-film) + input[k];
        const uptake = water * (0.06 + seep * 0.12 + paper * 0.08);
        const damp = cap + (mean(1) - cap) * 0.14 + uptake;
        const carry = (mean(2) * level - mobile * film) * flow / 340;
        const ink = Math.max(0, mobile + carry + input[k+1]);
        const bind = Math.min(ink, 1 + ink * (0.063 + 0.23 * rate + 0.1 * paper));
        water = Math.max(0, water - uptake - 2 - 4 * rate);
        const action = input[k+3];
        b[k] = action ? 0 : byte(water);
        b[k+1] = action ? 0 : byte(damp - 1 - 2 * rate);
        b[k+2] = action ? 0 : byte(ink - bind);
        b[k+3] = byte(fixed + (action === 1 ? ink : action === 2 ? ink * 0.12 : bind));
      }
      [a, b] = [b, a];
    }
    return { name: "canvas2d", step, read: () => a.slice(), reset: () => a.fill(0), close() {} };
  }

  // One consumer at a time. Rewind or change an earlier event to reset both
  // GPU and scalar state. A paused view never schedules its own animation.
  function solver(src, engine) {
    let tick = -1, prior = "", pixels;
    async function read(ms, events = []) {
      if (!Number.isFinite(ms)) throw Error("Invalid material time");
      const list = validate(events, src.duration);
      const key = JSON.stringify(list);
      const end = steps(clamp(ms, src.duration));
      if (key !== prior || end < tick) {
        tick = -1;
        engine.reset();
        prior = key;
      }
      if (tick !== end) {
        const actions = new Map(list.map(e => [steps(e.at_ms), e.kind]));
        while (tick < end) {
          tick++;
          engine.step(src.deposit(tick, actions.get(tick)));
        }
        pixels = await engine.read();
      }
      return pixels;
    }
    return { read, name: engine.name, close: () => engine.close() };
  }

  // Raking light from the upper left. Height comes only from deposited
  // pigment. Watercolour receives a thin dark film and capillary halo.
  function shade(src, state, data, time) {
    const { w, h, relief, duration } = src;
    const lift = clamp((duration-time) / 210);
    const height = k => state[k+3] + 0.5 * state[k+2];
    for (let k = 0; k < state.length; k += 4) {
      const wet = (state[k] + 0.56 * state[k+1]) / 255;
      const dx = height(k % (4*w) ? k-4 : k) - height((k+4) % (4*w) ? k+4 : k);
      const dy = height(k >= w*4 ? k-w*4 : k) - height(k+w*4 < state.length ? k+w*4 : k);
      const light = (0.76 * dx + 0.64 * dy) / Math.hypot(82, dx, dy);
      const highlight = relief > 0.07 && light > 0;
      data[k] = highlight ? 255 : 22;
      data[k+1] = highlight ? 243 : 45;
      data[k+2] = highlight ? 206 : 52;
      // A little bound colour remains after a dry action. A blot removes
      // most suspended pigment before it can leave this stain.
      data[k+3] = byte(lift * (wet * 69 + state[k+2] * 0.2 + state[k+3] * 0.075
        + Math.abs(light) * relief * 165));
    }
  }
  return { source, solver, shade, canvasField, validate, edit, serialize, deserialize, timeOf, steps, DT, SCHEMA, LIMIT };
})();
if (typeof module !== "undefined" && module.exports) module.exports = AtelierWetfield;
