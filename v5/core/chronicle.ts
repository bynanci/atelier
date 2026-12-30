// atelier.chronicle/v1 · portable stroke data shared by the offline Studio,
// replay tools and Node CLI. The persisted records never include user text,
// images, viewport geometry, playback interpolation, or device identifiers.
type Bytes = Uint8Array<ArrayBuffer>
type Grid = { anchor: number; unit: number }
type Pen = { tiltX?: number; tiltY?: number; altitudeAngle?: number; azimuthAngle?: number }
type Pointer = Pen & { timeStamp: number; pressure?: number }
export type Sample = [x: number, y: number, ms: number, pressure: number, tiltX: number, tiltY: number]
type Mark = { samples?: Sample[]; colour?: string; startMs?: number }
type Pigment = { a: string; b: string; ratio: number }
type Texture = { dry: number; smudge: number; rough: number; glaze: number; seed: number }
type Packet = Texture & {
  colors: string[]; radii: number[]; grain: number; wash: number[]; washBox: number[]
  ghost: number[][]; broad: number[][]; fine: number[][]
}
export type Header = {
  schema: typeof SCHEMA; kind: "header"; width: number; height: number; paper: string
} & (
  { track: "studio"; work: null; edition: 0; surface: null } |
  { track: "western" | "east_asian"; work: string; edition: number
    surface: Texture & { grain_milli: number; wash: string; wash_box: number[] } }
)
export interface Stroke {
  kind: "stroke"
  stage: typeof STAGES[number]
  origin: "human_marks" | "simulated_study"
  t_ms: number
  pause_before_ms: number
  pigment: Pigment
  radius_100: number
  samples: Sample[]
}
export interface Log { header: Header; strokes: Stroke[] }
export interface SealedLog extends Log { root: string }
type PlaybackStroke = Pick<Stroke, "stage" | "pause_before_ms" | "samples"> & { travelAt?: (elapsed: number) => number }

const SCHEMA = "atelier.chronicle/v1";
const STAGES = ["ground", "underdrawing", "structure", "wash_glaze", "impasto_accent", "human_marks"] as const;
const MAX_POINTS = 250000,
  MAX_BYTES = 12 * 1024 * 1024,
  MAX_STROKES = 10000,
  MAX_MS = 2147483647;
const STUDY: [number, number][] = [
  [0, 2],
  ...Array<[number, number]>(3).fill([1, 16]),
  ...Array<[number, number]>(9).fill([2, 72]),
  [3, 2],
  ...Array<[number, number]>(5).fill([4, 32]),
];
const integer = (n: unknown, lo: number, hi: number): n is number => typeof n === "number" && Number.isInteger(n) && n >= lo && n <= hi;
const hex = (s: unknown): s is string => typeof s === "string" && /^#[0-9A-F]{6}$/.test(s);
function check(condition: unknown, name: string): asserts condition {
  if (!condition) throw new Error("Invalid chronicle " + name);
}
// Portable implementation of FIPS 180-4 sections 4–6, for checking local
// archives on origins without SubtleCrypto. A checksum cannot authenticate
// the page that loads it. Only use trusted copies of the offline studio.
const K = Uint32Array.of(
  0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
  0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
  0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
  0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
  0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
  0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
  0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
  0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2,
);
const rotate = (x: number, n: number) => (x >>> n) | (x << (32 - n));
function portableHash(bytes: Bytes): Bytes {
  const padded = new Uint8Array(Math.ceil((bytes.length + 9) / 64) * 64);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const block = new DataView(padded.buffer);
  // The input limit is well below 2^32 bits (including the previous root).
  block.setUint32(padded.length - 4, bytes.length * 8);
  const hash = Uint32Array.of(
    0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19,
  );
  const w = new Uint32Array(64);
  for (let off = 0; off < padded.length; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = block.getUint32(off + 4 * i);
    for (let i = 16; i < 64; i++) {
      const x = w[i - 15], y = w[i - 2];
      w[i] = w[i - 16] + (rotate(x, 7) ^ rotate(x, 18) ^ (x >>> 3))
        + w[i - 7] + (rotate(y, 17) ^ rotate(y, 19) ^ (y >>> 10));
    }
    let [a,b,c,d,e,f,g,h] = hash;
    for (let i = 0; i < 64; i++) {
      const t = h + (rotate(e, 6) ^ rotate(e, 11) ^ rotate(e, 25))
        + ((e & f) ^ (~e & g)) + K[i] + w[i];
      const u = (rotate(a, 2) ^ rotate(a, 13) ^ rotate(a, 22)) + ((a & b) ^ (a & c) ^ (b & c));
      h = g; g = f; f = e; e = (d + t) | 0;
      d = c; c = b; b = a; a = (t + u) | 0;
    }
    const state = [a,b,c,d,e,f,g,h];
    for (let i = 0; i < 8; i++) hash[i] += state[i];
  }
  const result = new DataView(new ArrayBuffer(32));
  hash.forEach((word, i) => result.setUint32(i * 4, word));
  return new Uint8Array(result.buffer);
}
async function digest256(bytes: Bytes): Promise<Bytes> {
  check(bytes instanceof Uint8Array && bytes.length <= MAX_BYTES + 32, "hash input");
  const subtle = globalThis.crypto?.subtle;
  // A failure of an available provider is an error. Never retry unverified.
  if (subtle?.digest) {
    const result = new Uint8Array(await subtle.digest("SHA-256", bytes));
    check(result.byteLength === 32, "digest");
    return result;
  }
  return portableHash(bytes);
}
function keys(obj: unknown, names: string): asserts obj is Record<string, unknown> {
  check(
    obj &&
      Object.getPrototypeOf(obj) === Object.prototype &&
      Object.keys(obj).sort().join(" ") === names.split(" ").sort().join(" ") &&
      names.split(" ").every((k) => Object.hasOwn(obj, k)),
    names,
  );
}
function b64(bytes: Bytes) {
  let str = "";
  for (let i = 0; i < bytes.length; i += 16384) str += String.fromCharCode(...bytes.subarray(i, i + 16384));
  return btoa(str);
}
function binary(text: unknown, limit: number): Bytes {
  check(typeof text === "string" && text.length && text.length <= 4 * Math.ceil(limit / 3), "payload size");
  const data = atob(text);
  check(btoa(data) === text, "base64");
  return Uint8Array.from(data, (c) => c.charCodeAt(0));
}
function point(row: unknown, last: number): asserts row is Sample {
  check(
    Array.isArray(row) &&
      row.length === 6 &&
      Number.isFinite(row[0]) &&
      Number.isFinite(row[1]) &&
      Math.abs(row[0]) <= 32768 &&
      Math.abs(row[1]) <= 32768 &&
      integer(row[2], last, MAX_MS) &&
      integer(row[3], 0, 1024) &&
      integer(row[4], -90, 90) &&
      integer(row[5], -90, 90),
    "sample",
  );
}
// A resized canvas maps regular CSS steps to irregular binary64 values.
// Infer the spacing from the samples alone. No viewport geometry is saved.
// The descriptor occupies a mask impossible in the plain format (a
// simultaneous delta and absolute escape on the same axis).
const ADAPTIVE = 0xc3,
  MAX_INDEX = 1 << 24;
const bits = new DataView(new ArrayBuffer(8));
function ordinal(value: number) {
  bits.setFloat64(0, value, true);
  return bits.getBigUint64(0, true);
}
function coordinateGrid(rows: Sample[], i: number): Grid | null {
  let lo = Infinity,
    hi = -Infinity,
    anchor = Infinity,
    wide = 0;
  for (const row of rows) {
    const v = row[i];
    if (!Number.isInteger(v * 256)) wide++;
    lo = Math.min(lo, v);
    hi = Math.max(hi, v);
    if (Math.abs(v) < Math.abs(anchor)) anchor = v;
  }
  if (wide < 8 || wide * 2 < rows.length) return null;
  const span = hi - lo;
  if (!span) return { anchor, unit: 0 };
  // Approximate GCD. Reject dense or irregular data early. This estimate
  // affects space only. A non-exact prediction always keeps its residual.
  let divisor = span;
  const epsilon = Math.max(1e-12, span * 1e-10);
  for (const row of rows) {
    let gap = row[i] - lo;
    if (Math.abs(gap - Math.floor(gap / divisor + 0.5) * divisor) <= epsilon) continue;
    while (gap > epsilon) {
      if (gap < span / MAX_INDEX - epsilon) return null;
      const r = Math.abs(divisor - Math.floor(divisor / gap + 0.5) * gap);
      divisor = gap;
      gap = r;
    }
    // Refine the estimate over the whole span after each change.
    divisor = span / Math.floor(span / divisor + 0.5);
  }
  const count = Math.floor(span / divisor + 0.5);
  return integer(count, 1, MAX_INDEX) ? { anchor, unit: span / count } : null;
}
function predict(grid: Grid, v: number) {
  const q = grid.unit ? Math.floor((v - grid.anchor) / grid.unit + 0.5) : 0;
  const predicted = grid.anchor + q * grid.unit;
  const residual = Number(ordinal(v) - ordinal(predicted));
  // Pack a small signed ULP correction into each lattice index. Larger
  // errors take the same exact literal escape as unstructured pen input.
  if (Math.abs(q) > MAX_INDEX || residual < -4 || residual > 3) return NaN;
  return 8 * q + residual;
}
function restore(grid: Grid, v: number) {
  const q = Math.floor((v + 4) / 8);
  check(Math.abs(q) <= MAX_INDEX, "coordinate index");
  const value = ordinal(grid.anchor + q * grid.unit) + BigInt(v - 8 * q);
  check(value >= 0n && value < 1n << 64n, "coordinate residual");
  bits.setBigUint64(0, value, true);
  return bits.getFloat64(0, true);
}
function encodePoints(samples: Sample[]) {
  check(integer(samples.length, 1, MAX_POINTS), "sample count");
  const plain = pack(samples, [null, null]);
  if (samples.length < 8) return b64(plain);
  const grids = [0, 1].map((i) => coordinateGrid(samples, i));
  if (!grids.some(Boolean)) return b64(plain);
  const compact = pack(samples, grids);
  return b64(compact.length < plain.length ? compact : plain);
}
function pack(samples: Sample[], grids: (Grid | null)[]) {
  const pos = Array<number>(6).fill(0),
    step = pos.slice(),
    bytes = new Uint8Array(samples.length * 37 + 34);
  const view = new DataView(bytes.buffer);
  let j = 0;
  if (grids.some(Boolean)) {
    bytes[j++] = ADAPTIVE;
    bytes[j++] = (grids[0] ? 1 : 0) | (grids[1] ? 2 : 0);
    for (const grid of grids)
      if (grid) {
        view.setFloat64(j, grid.anchor, true);
        view.setFloat64(j + 8, grid.unit, true);
        j += 16;
      }
  }
  for (const row of samples) {
    point(row, pos[2]);
    const mask = j++;
    for (let i = 0; i < 6; i++) {
      const grid = grids[i];
      const value = grid ? predict(grid, row[i]) : row[i] * (i < 2 ? 256 : 1);
      if (!Number.isInteger(value)) {
        bytes[mask] |= 64 << i;
        view.setFloat64(j, row[i], true);
        j += 8;
        pos[i] = step[i] = 0;
        continue;
      }
      const diff = value - pos[i],
        error = diff - step[i];
      pos[i] = value;
      step[i] = diff;
      if (error) {
        bytes[mask] |= 1 << i;
        let n = error > 0 ? 2 * error : -2 * error - 1;
        while (n >= 128) {
          bytes[j++] = (n & 127) | 128;
          n = Math.floor(n / 128);
        }
        bytes[j++] = n;
      }
    }
  }
  return bytes.subarray(0, j);
}
function decodePoints(points: string, n: number): Sample[] {
  check(integer(n, 1, MAX_POINTS), "sample count");
  const bytes = binary(points, n * 37),
    view = new DataView(bytes.buffer);
  const pos = Array<number>(6).fill(0),
    step = pos.slice(),
    rows: Sample[] = [];
  let j = 0;
  const grids: (Grid | null)[] = [null, null];
  if (bytes[0] === ADAPTIVE) {
    const axes = bytes[1];
    j = 2;
    check(n >= 8 && integer(axes, 1, 3), "coordinate grid");
    for (let i = 0; i < 2; i++) {
      if (!(axes & (1 << i))) continue;
      check(j + 16 <= bytes.length, "truncated grid");
      const anchor = view.getFloat64(j, true),
        unit = view.getFloat64(j + 8, true);
      check(Math.abs(anchor) <= 32768 && unit >= 0 && unit <= 65536, "coordinate grid");
      grids[i] = { anchor, unit };
      j += 16;
    }
  }
  for (let k = 0; k < n; k++) {
    check(j < bytes.length, "truncated sample");
    const row: number[] = [],
      mask = bytes[j++];
    for (let i = 0; i < 6; i++) {
      if (mask & (64 << i)) {
        row.push(view.getFloat64(j, true));
        j += 8;
        pos[i] = step[i] = 0;
        continue;
      }
      if (mask & (1 << i)) {
        let v = 0,
          shift = 0,
          byte;
        do {
          check(j < bytes.length && shift <= 28, "delta");
          byte = bytes[j++];
          v += (byte & 127) * 2 ** shift;
          shift += 7;
        } while (byte & 128);
        step[i] += v % 2 ? -(v + 1) / 2 : v / 2;
      }
      pos[i] += step[i];
      const grid = grids[i];
      row.push(grid ? restore(grid, pos[i]) : pos[i] / (i < 2 ? 256 : 1));
    }
    point(row, rows.at(-1)?.[2] ?? 0);
    rows.push(row);
  }
  check(j === bytes.length && encodePoints(rows) === points, "non-canonical samples");
  return rows;
}
function validateHeader(h: unknown): asserts h is Header {
  keys(h, "schema kind track work edition width height paper surface");
  check(
    h.kind === "header" &&
      h.schema === SCHEMA &&
      hex(h.paper) &&
      integer(h.width, 1, 4096) &&
      integer(h.height, 1, 4096) &&
      integer(h.edition, 0, 9999),
    "header",
  );
  const s = h.surface;
  if (h.track === "studio") {
    check(s === null && h.work === null && h.edition === 0, "studio");
    return;
  }
  check(
    (h.track === "western" || h.track === "east_asian") &&
      typeof h.work === "string" &&
      /^[a-z0-9-]{1,96}$/.test(h.work) &&
      h.width === 640 &&
      h.height === 288,
    "study",
  );
  keys(s, "grain_milli dry smudge rough glaze seed wash wash_box");
  check(
    ["dry", "smudge", "rough", "glaze"].every((k) => integer(s[k], 0, 255)) &&
      integer(s.grain_milli, 0, 1000) &&
      integer(s.seed, 0, 10999999) &&
      Array.isArray(s.wash_box) &&
      s.wash_box.length === 4 &&
      s.wash_box.every((v) => integer(v, 1, 768)) &&
      binary(s.wash, 1024).length === 1024,
    "surface",
  );
}
function validateStroke(s: Stroke, i: number, end: number, study: boolean): number {
  keys(s, "kind stage origin t_ms pause_before_ms pigment radius_100 samples");
  check(
    s.kind === "stroke" &&
      integer(s.t_ms, end, MAX_MS) &&
      integer(s.pause_before_ms, 0, MAX_MS) &&
      s.pause_before_ms === s.t_ms - end,
    "time",
  );
  const pg = s.pigment,
    rows = s.samples;
  keys(pg, "a b ratio");
  check(
    hex(pg.a) &&
      hex(pg.b) &&
      integer(pg.ratio, 0, 1000) &&
      integer(s.radius_100, 1, 600) &&
      rows.length &&
      rows[0][2] === 0,
    "recipe",
  );
  if (study && i < STUDY.length) {
    const [stage, n] = STUDY[i];
    check(
      s.origin === "simulated_study" &&
        s.stage === STAGES[stage] &&
        rows.length === n &&
        rows.every(
          ([x, y, , p], j) =>
            integer(x, -768, 768) &&
            integer(y, -768, 768) &&
            p <= 255 &&
            (!j ||
              stage === 0 ||
              stage === 3 ||
              (Math.abs(x - rows[j - 1][0]) <= 96 && Math.abs(y - rows[j - 1][1]) <= 96)),
        ),
      "simulated study",
    );
  } else {
    check(
      s.origin === "human_marks" &&
        s.stage === "human_marks" &&
        pg.a === pg.b &&
        pg.ratio === 0 &&
        s.radius_100 === (study ? 150 : 300),
      "human marks",
    );
  }
  const next = s.t_ms + rows.at(-1)![2];
  check(next <= MAX_MS, "duration");
  return next;
}
const line = (obj: object) =>
  JSON.stringify(obj, (_k, v) =>
    v && Object.getPrototypeOf(v) === Object.prototype
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((k) => [k, v[k]]),
        )
      : v,
  ) + "\n";
async function serialize({ header, strokes }: Log) {
  validateHeader(header);
  const study = header.track !== "studio";
  check(integer(strokes.length, study ? STUDY.length : 1, MAX_STROKES), "stroke count");
  let end = 0,
    count = 0;
  const lines = [line(header)];
  for (const [i, s] of strokes.entries()) {
    const { samples, ...record } = s;
    count += samples.length;
    check(count <= MAX_POINTS, "point budget");
    const points = encodePoints(samples);
    end = validateStroke(s, i, end, study);
    lines.push(line({ ...record, n: samples.length, points }));
  }
  if (study) {
    const body = strokes[4].radius_100,
      tip = strokes[14].radius_100;
    const paper = header.paper,
      ink = strokes[1].pigment.a,
      accent = strokes[14].pigment.a;
    const colors = [
      pigment(paper),
      pigment(ink),
      pigment(ink),
      pigment(paper, accent, 720),
      pigment(accent),
    ];
    const radii = [100, Math.max(85, Math.round(body / 2)), body, 600, tip];
    STUDY.forEach(([stage], i) =>
      check(
        line(strokes[i].pigment) === line(colors[stage]) && strokes[i].radius_100 === radii[stage],
        "study plane",
      ),
    );
  }
  const encoder = new TextEncoder();
  let digest = new Uint8Array(32);
  for (const text of lines) {
    const data = new Uint8Array(32 + text.length);
    data.set(digest);
    encoder.encodeInto(text, data.subarray(32));
    digest = await digest256(data);
  }
  const sha256 = Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("");
  lines.push(line({ kind: "seal", count: strokes.length, sha256 }));
  const data = lines.join("");
  check(data.length <= MAX_BYTES, "byte budget");
  return data;
}
async function deserialize(data: string, expectedRoot: string | null = null): Promise<SealedLog> {
  check(typeof data === "string" && data.length <= MAX_BYTES && data.endsWith("\n"), "size");
  for (let i = -1, n = 0; (i = data.indexOf("\n", i + 1)) !== -1;)
    check(++n <= MAX_STROKES + 2, "line count");
  const lines = data.slice(0, -1).split("\n");
  check(lines.length >= 3, "line count");
  const header: unknown = JSON.parse(lines.shift()!);
  const strokes: Stroke[] = [];
  validateHeader(header);
  const seal = lines.pop()!;
  let count = 0;
  for (const str of lines) {
    const row: unknown = JSON.parse(str);
    keys(row, "kind stage origin t_ms pause_before_ms pigment radius_100 points n");
    const { points, n, ...stroke } = row;
    check(integer(n, 1, MAX_POINTS - count), "point budget");
    count += n;
    check(typeof points === "string", "payload size");
    // serialize() below validates every decoded field, the exact JSONL and the seal.
    strokes.push({ ...stroke, samples: decodePoints(points, n) } as Stroke);
  }
  check((await serialize({ header, strokes })) === data, "chain or non-canonical JSONL");
  const root: string = JSON.parse(seal).sha256;
  check(expectedRoot === null || expectedRoot === root, "external root");
  return { header, strokes, root };
}

const pigment = (a: string, b = a, ratio = 0): Pigment => ({ a: a.toUpperCase(), b: b.toUpperCase(), ratio });
function study(item: { id: string; region: string }, p: Packet, edition = 0): Log {
  check(item.region === "western" || item.region === "east_asian", "study");
  const [paper, , ink, accent] = p.colors;
  const { dry, smudge, rough, glaze, seed } = p;
  const header: Header = {
    schema: SCHEMA,
    kind: "header",
    track: item.region,
    work: item.id,
    edition,
    width: 640,
    height: 288,
    paper: paper.toUpperCase(),
    surface: {
      dry,
      smudge,
      rough,
      glaze,
      seed,
      grain_milli: Math.round(p.grain * 1000),
      wash: b64(Uint8Array.from(p.wash)),
      wash_box: p.washBox,
    },
  };
  let end = 0;
  const strokes: Stroke[] = [];
  function add(stage: number, line: number[], radius: number, recipe: Pigment, pause: number) {
    const samples: Sample[] = [];
    let elapsed = 0;
    for (let i = 0; i < line.length; i += 3) {
      const [x, y, alpha] = line.slice(i, i + 3);
      if (i) {
        const turn =
          i >= 6 &&
          (x - line[i - 3]) * (line[i - 3] - line[i - 6]) +
            (y - line[i - 2]) * (line[i - 2] - line[i - 5]) <=
            0;
        elapsed += [0, 3].includes(stage)
          ? 540
          : 8 + Math.floor(Math.abs(alpha - line[i - 1]) / 8) + (turn ? 32 : 0);
      }
      samples.push([x, y, elapsed, alpha, 0, 0]);
    }
    end += pause;
    strokes.push({
      kind: "stroke",
      stage: STAGES[stage],
      origin: "simulated_study",
      t_ms: end,
      pause_before_ms: pause,
      radius_100: radius,
      pigment: recipe,
      samples,
    });
    end += elapsed;
  }
  add(0, [0, 144, 255, 576, 144, 255], 100, pigment(paper), 0);
  const [r, tip] = p.radii.map((v) => Math.round(v * 100));
  p.ghost.forEach((v, i) => add(1, v, Math.max(85, Math.round(r / 2)), pigment(ink), i ? 120 : 680));
  p.broad.forEach((v, i) => add(2, v, r, pigment(ink), i ? 160 : 920));
  const [x, y, rx] = p.washBox;
  add(3, [x - rx, y, 190, x + rx, y, 190], 600, pigment(paper, accent, 720), 1200);
  p.fine.forEach((v, i) => add(4, v, tip, pigment(accent), i ? 230 : 1150));
  return { header, strokes };
}
function studio(width: number, height: number, paper = "#FBF7EC"): Log {
  return {
    header: {
      schema: SCHEMA,
      kind: "header",
      track: "studio",
      work: null,
      edition: 0,
      width,
      height,
      paper: paper.toUpperCase(),
      surface: null,
    },
    strokes: [],
  };
}

// Normalize Pointer Events L3 altitude / azimuth to signed degrees from vertical.
// Use the hardware's tilt pair when supplied. Keep pressure-only and stationary samples.
function tilt(e: Pen): [number, number] {
  const limit = (v: number) => Math.max(-90, Math.min(90, Math.round(v)));
  if ((e.tiltX || e.tiltY) && e.tiltX !== undefined && e.tiltY !== undefined && [e.tiltX, e.tiltY].every(Number.isFinite))
    return [limit(e.tiltX), limit(e.tiltY)];
  if (e.altitudeAngle === undefined || e.azimuthAngle === undefined || ![e.altitudeAngle, e.azimuthAngle].every(Number.isFinite)) return [0, 0];
  const z = Math.tan(Math.max(0, Math.min(Math.PI / 2, e.altitudeAngle)));
  const angle = (v: number) => Math.abs(v) < 1e-10 ? 0 : limit((Math.atan2(v, z) * 180) / Math.PI);
  return [angle(Math.cos(e.azimuthAngle)), angle(Math.sin(e.azimuthAngle))];
}
function capture(mark: Mark, e: Pointer, [x, y]: [number, number]) {
  const clock = Math.max(0, Math.round(e.timeStamp));
  mark.startMs ??= clock;
  const rows = (mark.samples ??= []);
  rows.push([
    x,
    y,
    Math.max(rows.at(-1)?.[2] ?? 0, clock - mark.startMs),
    Math.round(1024 * Math.min(1, Math.max(0, e.pressure ?? 0.5))),
    ...tilt(e),
  ]);
}
function appendMarks(log: Log, marks: { samples?: number[][]; colour?: string; startMs?: number }[], ink?: string): Log {
  let last: number | null = null;
  for (const mark of marks) {
    if (!mark.samples?.length) continue;
    const colour = mark.colour || ink;
    check(typeof colour === "string", "human marks");
    const prev = log.strokes.at(-1);
    const end = prev ? prev.t_ms + prev.samples.at(-1)![2] : 0;
    const gap = last === null ? 0 : Math.max(0, mark.startMs! - last);
    log.strokes.push({
      kind: "stroke",
      stage: "human_marks",
      origin: "human_marks",
      t_ms: end + gap,
      pause_before_ms: gap,
      radius_100: log.header.track === "studio" ? 300 : 150,
      pigment: pigment(colour),
      samples: mark.samples as Sample[],
    });
    last = mark.startMs! + mark.samples.at(-1)![2];
  }
  return log;
}
// One clock for interactive replay, frame stepping and the time axis. A
// pause belongs to the next stroke. Changing Ma never edits recorded times.
function timeline<T extends PlaybackStroke>(log: { strokes: T[] }, ma = 1) {
  check(Number.isFinite(ma) && ma >= 0 && ma <= 8, "pause scale");
  let end = 0;
  const items = log.strokes.map((stroke, index) => {
    const wait = Math.round(stroke.pause_before_ms * ma);
    const start = end + wait;
    end = start + stroke.samples.at(-1)![2];
    return { stroke, index, stage: STAGES.indexOf(stroke.stage), wait, start, end };
  });
  function at(ms: number, through = items.length - 1) {
    const time = Math.max(0, Math.min(end, ms));
    let l = 0,
      r = through;
    while (l < r) {
      const mid = (l + r + 1) >> 1;
      if (items[mid].start <= time) l = mid;
      else r = mid - 1;
    }
    const item = items[l];
    const elapsed = Math.max(0, Math.min(time, item.end) - item.start);
    const travel = item.stroke.travelAt?.(elapsed) ?? elapsed;
    const pause = time < item.start ? item : time > item.end ? items[l + 1] : null;
    let low = 0,
      high = item.stroke.samples.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (item.stroke.samples[mid][2] <= travel) low = mid + 1;
      else high = mid;
    }
    // Upper bound places coincident samples on the same instant. If there
    // is a following point its time is strictly greater than elapsed.
    const rows = item.stroke.samples;
    const blend = low > 0 && low < rows.length && !pause
      ? (travel - rows[low - 1][2]) / (rows[low][2] - rows[low - 1][2])
      : 0;
    return {
      ...item,
      time,
      pause,
      elapsed,
      travel,
      visible: time < item.start ? 0 : low,
      blend,
      fraction: item.end > item.start ? elapsed / (item.end - item.start) : 1,
    };
  }
  return { items, duration: end, at };
}
export default {
  timeline,
  SCHEMA,
  STAGES,
  MAX_BYTES,
  MAX_POINTS,
  MAX_STROKES,
  encodePoints,
  decodePoints,
  serialize,
  deserialize,
  digest256,
  pigment,
  study,
  studio,
  tilt,
  capture,
  appendMarks,
};
