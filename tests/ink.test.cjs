"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const C = require("../gallery/chronicle.js");
const B = require("../gallery/brush.js");
const M = require("../gallery/motion.js");
const I = require("../gallery/ink.js");
const S = require("../gallery/spacetime.js");
const packets = require("../gallery/study-data.js");
const works = require("../skills/atelier/references/canon.json");

function study(work) {
  const p = packets[work.id];
  const log = C.study(work, p);
  return { p, log, view: M.view(log, p) };
}

test("updating the active footprint, scrubbing and playing to the end match all 48 settled masks", () => {
  for (const work of works) {
    const { p, view } = study(work);
    for (const stage of [1, 2, 4]) {
      const stroke = view.strokes[stage],
        end = stroke.samples.at(-1)[2];
      const pen = I.deposits(p, stroke, stage === 2);
      const name = stage === 4 ? "fine" : "broad";
      const target = B.studyMask(stage === 1 ? { ...p, broad: [] } : p, name);
      const half = Math.round(end * 0.48);
      pen.advance(0);
      for (let t = 20; t < half; t += 37) pen.advance(t);
      pen.advance(half);
      const expected = Buffer.from(pen.alpha);
      const wet = Buffer.from(pen.film);
      assert.ok(!wet.some((v, k) => v > pen.raw[k]), work.id + " film outside a contact");
      assert.equal(pen.advance(half), null);
      pen.advance(end);
      assert.ok(!pen.film.some(Boolean), work.id + " wet after lift");
      assert.ok(Buffer.from(pen.alpha).equals(target), work.id + " " + stage);
      pen.advance(half);
      assert.ok(expected.equals(pen.alpha), work.id + " seek " + stage);
      assert.ok(wet.equals(pen.film), work.id + " wet edge on seek " + stage);
      pen.advance(0);
      pen.advance(end);
      assert.ok(Buffer.from(pen.alpha).equals(target), work.id + " restart " + stage);
    }
  }
});

test("the first crossing is light, dry lifts stay open, and contact grows within a single segment", () => {
  const p = { ...packets[works[0].id], radii: [2, 2], dry: 0, rough: 0, smudge: 0 };
  const rows = [
    [20, 10, 0, 80],
    [100, 10, 800, 80],
    [100, 40, 1000, 0],
    [60, 40, 1200, 240],
    [60, 4, 1560, 240],
  ];
  const stroke = {
    stage: "structure",
    samples: rows,
    strands: [rows],
    motion: rows.map(([, , t, p]) => [t, p, 255, 0]),
  };
  const { alpha, advance, film } = I.deposits(p, stroke);
  const at = (x, y) => alpha[y * 640 + x];
  advance(0);
  assert.equal(at(20, 10), 0);
  advance(210);
  assert.ok(film[10 * 640 + 34] > 0);
  assert.equal(at(30, 10), 80);
  assert.equal(at(60, 10), 0);
  const box = advance(640);
  assert.equal(film[10 * 640 + 34], 0);
  assert.ok(box[2] - box[0] < 70 && box[3] - box[1] < 12);
  assert.equal(at(60, 10), 80);
  assert.equal(at(95, 10), 0);
  advance(1300);
  assert.equal(film[30 * 640 + 100], 0);
  assert.equal(at(60, 10), 80);
  assert.equal(at(100, 30), 0);
  advance(1560);
  assert.equal(at(60, 10), 240);
  assert.equal(at(100, 30), 0);
  advance(600);
  assert.equal(at(60, 10), 80);
});

test("simultaneous strands share the time plane, with individual gaps and pressure", () => {
  const { view } = study(works[0]);
  const clock = C.timeline(view);
  const geometry = S.mesh(view);
  assert.equal(geometry.axis.length(1), clock.duration);
  assert.equal(geometry.firstHand, 5);
  const main = view.strokes[2],
    origin = geometry.axis.starts[2];
  const times = new Map();
  for (let j = 0; j < geometry.data.length; j += 16) {
    if (geometry.data[j + 15] !== 2) continue;
    assert.equal(geometry.data[j + 11], origin.wait);
    const t = geometry.data[j + 2] - origin.move;
    assert.ok(main.samples.some((row) => row[2] === t));
    times.set(t, (times.get(t) || 0) + 1);
  }
  assert.equal(Math.max(...times.values()), 9);
  const t = clock.items[2].start + main.samples[31][2] + 0.5;
  assert.ok(Math.abs(geometry.axis.time(clock.at(t), 1) - t / clock.duration) < 1e-7);
  assert.equal(M.tip(clock.at(t))[2], main.samples[31][2] + 0.5);
});

test("ink moves locally through entry, travel and lift at 30 fps, with a slower, heavier corner", () => {
  for (const work of works.filter((w) => /fan-kuan|vermeer|tohaku/.test(w.id))) {
    const { p, view } = study(work);
    const main = view.strokes[2],
      end = main.samples.at(-1)[2];
    const pen = I.deposits(p, main);
    const activity = [0, 0, 0];
    let count = 0,
      steps = 0;
    for (let t = 0; t < end; t += 1000 / 30) {
      const box = pen.advance(t);
      if (steps++ && box) {
        count++;
        activity[t < end * 0.2 ? 0 : t > end * 0.8 ? 2 : 1]++;
      }
    }
    assert.ok(count / steps > 0.8, work.id + " advancing frames " + count + "/" + steps);
    assert.ok(
      activity.every((n) => n >= 6),
      work.id + " landing, travel and lift " + activity,
    );
    const turn = main.motion.reduce((a, b, i, m) => (b[3] > m[a][3] ? i : a), 0);
    const ms = main.samples.map((r, i) => (i ? r[2] - main.samples[i - 1][2] : 0));
    assert.ok(ms[turn] > ms.slice().sort((a, b) => a - b)[36]);
    assert.ok(main.motion[turn][1] > main.motion[0][1]);
    assert.equal(main.motion.at(-1)[1], 0);
  }
});
