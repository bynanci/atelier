const test = require("node:test");
const assert = require("node:assert/strict");
const { cadence, intensity } = require("../gallery/voice.js");

test("RMS weights ignore sign, stay bounded and leave the noise floor bare", () => {
  assert.equal(intensity([0.001, -0.001]), 0);
  assert.equal(intensity([0.09, -0.09]), intensity([0.09, 0.09]));
  assert.ok(intensity([0.02]) < intensity([0.09]));
  assert.equal(intensity([1]), 8);
});

test("word closures bridge only short internal gaps, preserving 200ms pauses", () => {
  assert.equal(cadence([0, 0, 0]), null);
  assert.equal(cadence([]), null);
  const samples = Object.freeze([0, 2, 0, 0, 0, 4, 0, 0, 0, 0, 8, 0]);
  assert.deepEqual(cadence(samples), [0, 2, 2, 2, 2, 4, 0, 0, 0, 0, 8, 0]);
});
