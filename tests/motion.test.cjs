"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const C = require("../gallery/chronicle.js");
const M = require("../gallery/motion.js");
const packets = require("../gallery/study-data.js");
const works = require("../skills/atelier/references/canon.json");

test("48 studies keep their seal and group simultaneous hairs on the original physical clock", async () => {
  for (const work of works) {
    const p = packets[work.id],
      raw = C.study(work, p);
    const original = await C.serialize(raw);
    const imported = await C.deserialize(original);
    const score = M.view(imported, p);
    assert.deepEqual(
      score.strokes.map((s) => s.stage),
      C.STAGES.slice(0, 5),
    );
    assert.deepEqual(
      score.strokes.map((s) => [s.first, s.last]),
      [
        [0, 0],
        [1, 3],
        [4, 12],
        [13, 13],
        [14, 18],
      ],
    );
    for (const [stage, key] of [
      [1, "ghost"],
      [2, "broad"],
      [4, "fine"],
    ]) {
      const s = score.strokes[stage];
      assert.equal(s.motion, p.motion[key]);
      assert.equal(s.pause_before_ms, raw.strokes[s.first].pause_before_ms);
      const t = s.samples.map((row) => row[2]);
      assert.equal(t[0], 0);
      assert.ok(t.every((v, i) => i === 0 || v > t[i - 1]));
      assert.ok(t.at(-1) > 100 && t.at(-1) < 6000);
      for (const [i, strand] of s.strands.entries()) {
        assert.deepEqual(
          strand.map((row) => row[2]),
          t,
        );
        const points = (rows) => rows.map(([x, y, , a]) => [x, y, a]);
        assert.deepEqual(points(strand), points(raw.strokes[s.first + i].samples));
      }
    }
    assert.equal(
      C.timeline(score, 0).duration,
      score.strokes.reduce((n, s) => n + s.samples.at(-1)[2], 0),
    );
    assert.equal(await C.serialize(imported), original);
  }
});

test("a local edition with different bristles never borrows a namesake's movement", () => {
  const p = packets[works[0].id],
    raw = C.study(works[0], p);
  raw.strokes[5].samples[9][0] += 1;
  const estimated = M.view(raw, p);
  assert.notEqual(estimated.strokes[2].motion, p.motion.broad);
  assert.deepEqual(estimated, M.view(raw));
  assert.equal(estimated.strokes[2].strands[1][9][0], raw.strokes[5].samples[9][0]);
  assert.ok(Number.isFinite(C.timeline(estimated).duration));
});

test("the moving tip stays on the recorded segment, including pauses, repeats and pen lifts", async () => {
  const marks = [
    {
      colour: "#171717",
      startMs: 10,
      samples: [
        [1, 2, 0, 0, 0, 0],
        [9, 4, 120, 420, 0, 0],
        [9, 4, 120, 0, 0, 0],
        [9, 4, 300, 0, 0, 0],
      ],
    },
    { colour: "#171717", startMs: 600, samples: [[30, 50, 0, 600, 0, 0]] },
  ];
  const raw = C.appendMarks(C.studio(100, 100), marks),
    before = await C.serialize(raw);
  const score = M.view(raw),
    clock = C.timeline(score);
  assert.equal(score.strokes, raw.strokes);
  assert.deepEqual(M.tip(clock.at(30)), [3, 2.5, 30]);
  assert.equal(clock.at(120).visible, 3);
  assert.deepEqual(M.tip(clock.at(240)), [9, 4, 240]);
  assert.equal(clock.at(380).blend, 0);
  assert.equal(clock.at(380).pause.wait, 290);
  assert.equal(M.tip(clock.at(380))[0], 9);
  assert.equal(M.tip(clock.at(590))[0], 30);
  assert.equal(await C.serialize(raw), before);

  const item = works[0],
    study = C.appendMarks(C.study(item, packets[item.id]), marks);
  const together = M.view(study, packets[item.id]);
  assert.equal(together.strokes[5].samples, study.strokes[19].samples);
  assert.equal(together.strokes[6].pause_before_ms, 290);
  assert.equal(together.strokes[6].t_ms - together.strokes[5].t_ms, 590);
  assert.equal(C.timeline(together).duration, together.strokes[6].t_ms);
});
