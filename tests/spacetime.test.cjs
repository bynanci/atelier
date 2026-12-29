"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const S = require("../gallery/spacetime.js");
const C = require("../gallery/chronicle.js");

function logOf(marks) {
  return C.appendMarks(
    C.studio(400, 200),
    marks.map((samples, i) => ({ samples, colour: "#423831", startMs: i * 300 })),
  );
}
function sample(x, y, t, p = 512) {
  return [x, y, t, p, 0, 0];
}

test("Z spacing changes the displayed gap and preserves all original pen events", async () => {
  const log = logOf([
    [sample(5, 5, 0), sample(30, 15, 100)],
    [sample(30, 15, 0), sample(50, 20, 100)],
  ]);
  const original = await C.serialize(log);
  const axis = S.axis(log),
    clock = C.timeline(log),
    expanded = C.timeline(log, 2);
  assert.equal(axis.time(clock.at(100), 1), 0.25);
  assert.equal(axis.time(clock.at(300), 1), 0.75);
  assert.equal(axis.time(clock.at(200), 1), 0.5);
  assert.equal(axis.time(expanded.at(300), 2), 0.5);
  assert.equal(axis.time(clock.at(100), 0), axis.time(clock.at(300), 0));
  const model = S.mesh(log);
  assert.equal(model.vertices, 8);
  assert.equal(model.data[27], 200);
  assert.equal(await C.serialize(log), original);
});

test("orthographic projections stay upright and vertical picks land on the same paper coordinates", () => {
  const log = logOf([[sample(40, 20, 0, 100), sample(320, 140, 100, 900)]]);
  const m = S.mesh(log);
  assert.ok(m.data[3] < m.data[7]);
  for (const yaw of [-1, 0, 2.8, 7.2]) {
    const view = S.camera(720, 400, 2, yaw, 0.52);
    const [x, y] = view.project(0.45, 0.4, 0.5);
    const hit = S.hitTest(m, view, 1, x, y);
    assert.equal(hit.index, 0);
    assert.ok(Math.abs(hit.x - 0.45) < 1e-6 && Math.abs(hit.y - 0.4) < 1e-6 && Math.abs(hit.z - 0.5) < 1e-6);
    const floor = view.project(hit.x, hit.y, 0);
    assert.ok(Math.abs(x - floor[0]) < 1e-4 && y < floor[1]);
    assert.equal(S.hitTest(m, view, 1, 0, 0), null);
  }
});

test("display-only LOD protects corners, pressure crests and dwell samples or falls back", async () => {
  const raw = Array.from({ length: 2001 }, (_, j) =>
    sample(j / 6, j < 1000 ? 20 : 20 + (j - 1000) / 6, j + (j > 500 ? 100 : 0), j === 1666 ? 1000 : 256),
  );
  const log = logOf([raw]);
  const expected = await C.serialize(log);
  const m = S.mesh(log, 100);
  assert.equal(m.full, 2000);
  assert.equal(m.vertices, 100);
  const times = Array.from({ length: m.count }, (_, i) => m.data[16 * i + 6]);
  for (const t of [500, 601, 1100, 1766, 2100]) assert.ok(times.includes(t));
  assert.equal(await C.serialize(log), expected);
  assert.equal(S.mesh(log, 8), null);
  assert.equal(S.mesh(logOf(Array.from({ length: 6 }, () => [sample(1, 2, 0)])), 20), null);
  assert.equal(S.mesh(logOf([[sample(4, 6, 0, 0)]])).count, 1);
});

test("zero coverage lifts synthetic bristles only, and a 5000-segment mesh has exactly 20000 vertices", () => {
  const stroke = Array.from({ length: 5001 }, (_, i) => sample(i / 20, 25 + 10 * Math.sin(i / 100), i));
  const log = logOf([stroke]);
  assert.equal(S.mesh(log, 20000).vertices, 20000);
  const gap = logOf([
    [sample(25, 50, 0, 10), sample(60, 50, 5, 0), sample(70, 50, 10, 10), sample(85, 50, 15, 100)],
  ]);
  assert.equal(S.mesh(gap).count, 3);
  Object.assign(gap.strokes[0], { origin: "simulated_study", stage: "structure" });
  assert.equal(S.mesh(gap).count, 1);
});

test("a full 250,000-point pen log stays within both display budgets without replacing the source", () => {
  const rows = Array.from({ length: C.MAX_POINTS }, (_, j) =>
    sample(j / 800, 80 + 30 * Math.sin(j / 7300), j),
  );
  const log = logOf([rows]);
  for (const budget of Object.values(S.LIMITS)) {
    const display = S.mesh(log, budget);
    assert.equal(display.vertices, budget);
    assert.equal(display.full, C.MAX_POINTS - 1);
    assert.equal(display.data.at(-10), C.MAX_POINTS - 1);
    assert.equal(log.strokes[0].samples, rows);
  }
  const limited = { isContextLost: () => false, getParameter: () => 2048 };
  assert.equal(
    S.graphics({ getContext: () => limited }, { vertices: 20 }, { width: 4096, height: 2048 }),
    null,
  );
});
