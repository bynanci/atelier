// Optional Node / Wasm microbenchmark. No WebAssembly in the shipped gallery.
"use strict";
const { readFileSync } = require("node:fs");
const { createHash } = require("node:crypto");
const { performance } = require("node:perf_hooks");
const { maxInkMask, texture } = require("../../gallery/brush.js");
const data = require("../../gallery/study-data.js");

const bytes = readFileSync(process.argv[2]), count = Number(process.argv[3]);
const start = performance.now();
const { buffer, render, memory } = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports;
const n = 640 * 288, offset = buffer();
const header = new DataView(memory.buffer, offset, 7);
const src = new Uint8Array(memory.buffer, offset + 7, n);
const dst = new Uint8Array(memory.buffer, offset + 7 + n, n);
const load = performance.now() - start;

function wasm(p, plane) {
  header.setUint32(0, p.seed, true);
  header.setUint8(4, p.dry);
  header.setUint8(5, p.smudge);
  header.setUint8(6, p.rough);
  src.set(plane);
  render();
  return dst.slice();
}

const inputs = [];
for (const p of Object.values(data)) {
  const a = maxInkMask(p.broad, 640, 288, p.radii[0]);
  const b = maxInkMask(p.ghost, 640, 288, Math.max(0.85, p.radii[0] * 0.5));
  for (let i = 0; i < n; i++) a[i] = Math.max(a[i], b[i]);
  inputs.push([p, a], [p, maxInkMask(p.fine, 640, 288, p.radii[1])]);
}
const samples = { js: [], wasm: [] };
let sha256;
for (let r = 0; r <= count; r++) {
  const variants = Object.entries({ js: texture, wasm });
  if (r % 2) variants.reverse();
  for (const [name, fn] of variants) {
    const t = performance.now();
    const planes = inputs.map(([p, plane]) => fn(p, plane));
    const elapsed = performance.now() - t;
    if (r) samples[name].push(elapsed);
    const hash = createHash("sha256");
    for (const plane of planes) hash.update(plane);
    const digest = hash.digest("hex");
    if (sha256 && digest !== sha256) throw new Error("Different pixels");
    sha256 = digest;
  }
}
console.log(JSON.stringify({ node: process.version, sha256, instantiate_ms: load, samples_ms: samples }));
