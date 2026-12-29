"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const media = require("../gallery/media.js");
const canon = require("../skills/atelier/references/canon.json");
const notes = require("../skills/atelier/references/emotions/resonances.json");

function makeGradientRgba(w, h, shiftX = 0) {
  const buf = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const disk = (x - (w * 0.35 + shiftX)) ** 2 + (y - h * 0.32) ** 2 < (w * 0.14) ** 2;
      if (disk) {
        buf[i] = 216;
        buf[i + 1] = 92;
        buf[i + 2] = 56;
      } else if (y < h * 0.48) {
        buf[i] = 230;
        buf[i + 1] = 222;
        buf[i + 2] = 205;
      } else {
        buf[i] = 36;
        buf[i + 1] = 62;
        buf[i + 2] = 96;
      }
      buf[i + 3] = 255;
    }
  }
  return buf;
}

test("styleProfile covers all 48 canon works, 9 presets, and 11 brushwork grammars", () => {
  assert.equal(canon.length, 48);
  const presets = new Set();
  const grammars = new Set();
  const signatures = new Set();
  for (const work of canon) {
    const prof = media.styleProfile(work);
    presets.add(prof.preset);
    grammars.add(prof.grammar);
    signatures.add(prof.id + "|" + prof.grammar + "|" + prof.palette.swatches.join(","));
    assert.ok(prof.palette.swatches.length >= 3, work.id);
  }
  assert.equal(presets.size, 9);
  assert.equal(grammars.size, 11);
  assert.equal(signatures.size, 48);
});

test("analyzeImage detects horizon edges, focal centroid, and rejects invalid buffers", () => {
  const rgba = makeGradientRgba(64, 68, 0);
  const res = media.analyzeImage(rgba, 64, 68);
  assert.equal(res.kind, "image");
  assert.equal(res.cols, 48);
  assert.equal(res.rows, 52);
  assert.ok(res.stats.edgeDensity > 0.03);
  assert.ok(res.focus[0] > 0 && res.focus[0] < 1);
  assert.throws(() => media.analyzeImage(new Uint8ClampedArray(4), 10, 10), RangeError);
  assert.throws(() => media.analyzeImage(rgba, 0, 68), RangeError);
});

test("analyzeVideoFrames extracts motion energy and trails from moving frames", () => {
  const staticFrames = [0, 0, 0].map(() => ({ rgba: makeGradientRgba(48, 52, 0), width: 48, height: 52 }));
  const movingFrames = [0, 8, 16, 24].map((s) => ({ rgba: makeGradientRgba(48, 52, s), width: 48, height: 52 }));
  const still = media.analyzeVideoFrames(staticFrames);
  const moving = media.analyzeVideoFrames(movingFrames);
  assert.equal(still.stats.motionEnergy, 0);
  assert.ok(moving.stats.motionEnergy > 0.05);
  assert.ok(moving.motionTrails.length > 0);
  assert.throws(() => media.analyzeVideoFrames([staticFrames[0]]), RangeError);
});

test("analyzeAudioPCM distinguishes bass, treble, and silent Ma pauses", () => {
  const sr = 8000;
  const bass = new Float32Array(sr);
  const treble = new Float32Array(sr);
  const paused = new Float32Array(sr);
  for (let i = 0; i < sr; i++) {
    const t = i / sr;
    bass[i] = 0.7 * Math.sin(2 * Math.PI * 120 * t);
    treble[i] = 0.7 * Math.sin(2 * Math.PI * 2800 * t);
    paused[i] = t < 0.3 || t > 0.7 ? 0.65 * Math.sin(2 * Math.PI * 620 * t) : 0;
  }
  const bRes = media.analyzeAudioPCM(bass, sr);
  const tRes = media.analyzeAudioPCM(treble, sr);
  const pRes = media.analyzeAudioPCM(paused, sr);
  assert.ok(bRes.centroid < tRes.centroid, `bass ${bRes.centroid} >= treble ${tRes.centroid}`);
  assert.ok(pRes.maRatio >= 0.3, `expected Ma pause >= 0.3, got ${pRes.maRatio}`);
  assert.throws(() => media.analyzeAudioPCM(new Float32Array(8), sr), RangeError);
});

test("matchMaster maps contrasting media stats to valid public-domain works", () => {
  const sr = 8000;
  const paused = new Float32Array(sr);
  for (let i = 0; i < sr; i++) if (i < sr * 0.25) paused[i] = 0.6 * Math.sin((2 * Math.PI * 440 * i) / sr);
  const maMatch = media.matchMaster(media.analyzeAudioPCM(paused, sr), canon, notes);
  assert.equal(maMatch.work.id, "ma-yuan-angler-1195");

  const dark = new Uint8ClampedArray(32 * 32 * 4);
  for (let i = 0; i < dark.length; i += 4) dark[i + 3] = 255;
  const darkMatch = media.matchMaster(media.analyzeImage(dark, 32, 32), canon, notes);
  assert.equal(darkMatch.work.id, "rembrandt-jewish-bride-1667");
});
