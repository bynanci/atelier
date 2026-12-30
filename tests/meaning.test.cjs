"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { measure, describe } = require("../evals/meaning/measure.cjs");
const pairs = require("../evals/meaning/pairs.json");
const baseline = require("../evals/meaning/baseline.json");
const current = require("../evals/meaning/current.json");

global.window = global;
require("../gallery/canon-data.js");
require("../gallery/resonances.js");
const { compose, frames } = require("../gallery/reading.js");
const journal = require("../gallery/journal.js");
const read = raw => compose(raw, ATELIER_CANON, ATELIER_NOTES);
const states = raw => frames(read(raw)).map(f => f.marks.map(describe).join(" "));

test("reproduce the public structural measurement, independently of creator recognition", () => {
  assert.equal(pairs.length, 60);
  assert.equal(current.sha256, baseline.sha256);
  assert.deepEqual(measure(path.resolve(__dirname, "..")), current);
  assert.equal(current.creatorRecognition, "pending");
});

for (const type of new Set(pairs.map(row => row[0]))) {
  test("paired readings, replay and notes · " + type, () => {
    for (const [kind, zh, en, expected] of pairs.filter(row => row[0] === type)) {
      for (const [lang, raw] of [["zh", zh], ["en", en]]) {
        const model = read(raw);
        const snapshot = JSON.stringify(model);
        assert.equal(model.raw, raw);
        assert.equal(model.relations.at(-1)?.type ?? "independent", kind, raw);
        assert.equal(model.marks.map(describe).join(" "), expected, raw);
        assert.equal(new Set(model.marks.map(m => m.id)).size, model.marks.length);
        for (const p of model.pieces) assert.equal(raw.slice(p.start, p.end), p.raw);
        const result = frames(model);
        assert.deepEqual(result.at(-1)?.marks || [], model.marks);
        for (const f of result) {
          assert.equal(f.raw, raw.slice(f.pieces[0].start, f.pieces.at(-1).end));
          assert.ok(f.marks.every(m => !m.modifier && !m.withdrawn));
          assert.ok(Object.isFrozen(f) && Object.isFrozen(f.marks) && Object.isFrozen(f.pieces));
        }
        const note = journal.read(model, lang);
        assert.doesNotMatch(note, /[?？]|你內心|你其實|you must feel/i);
        if (model.relations.length)
          assert.ok(note.includes(model.pieces[model.relations.at(-1).to].raw), note);
        assert.equal(snapshot, JSON.stringify(model));
      }
    }
  });
}

test("affirmed replacements, a denied starting colour and nested edits have different histories", () => {
  assert.deepEqual(states("不是紅色的月亮，是藍色。"), ["moon:blue"]);
  for (const text of ["紅色的月亮，不對，是藍色的月亮。", "A red moon. No, a blue moon."])
    assert.deepEqual(states(text), ["moon:red", "moon:blue"]);
  assert.deepEqual(states("紅月亮，改成藍色。也許紫色。改到左邊。改成黃色。"),
    ["moon:red", "moon:blue", "moon:blue~purple", "moon:blue~purple/left", "moon:yellow/left"]);
  const model = read("紅色月亮在左邊。改到右邊。不對，改成藍色。");
  const steps = frames(model);
  assert.deepEqual(steps.map(s => s.marks[0].x), [225, 775, 775]);
  assert.deepEqual(steps.map(s => s.marks[0].id), ["0.0", "0.0", "0.0"]);
  assert.throws(() => { steps[2].marks[0].revision.original = "wrong"; }, TypeError);
  assert.equal(Object.isFrozen(model.marks[0].revision), false);
  assert.deepEqual(frames(model), steps);
  assert.deepEqual(read("用生宣。紅月亮。").material, read("用生宣。紅月亮。改成藍色。").material);
});

test("an exclusion filters every prefix, including enclosed and revised motifs", () => {
  for (const text of ["燈。請別畫燈。", "不必畫燈。", "A lamp. Never paint a lamp.",
    "紅月亮。改成綠色。改到右邊。不要畫它。"]) assert.deepEqual(states(text), [], text);
  const inside = read("月亮裡有一盞燈。別畫燈。");
  assert.equal(inside.marks[0].kind, "moon");
  assert.ok(frames(inside).every(f => f.marks.every(m => !m.inside && m.kind !== "light")));
  for (const raw of ["紅月亮。改成藍色。不要畫紅色的月亮。", "Red moon. Make it blue. Don't paint red."])
    assert.ok(states(raw).every(s => s.includes("moon:blue") && !s.includes("red")), raw);
  assert.equal(read("紅色月亮。燈。別畫燈。改成藍色。").marks[0].colour, "red");
  assert.equal(read("月亮。他說「不要畫月亮」。").marks[0].kind, "moon");
});

test("avoid guesses across multiple referents, changes of subject, and quoted speech", () => {
  for (const raw of ["我想回家，又不想離開。", "我想畫月亮，又不想畫月亮。", "I want to stay, but I don't want to leave.",
    "紅月亮。「不對，藍色。」", "紅月亮。另一輪藍月亮。", "兩顆紅色月亮，改成藍色。", "紅色的圓和月亮。改成藍色。"]) {
    const m = read(raw);
    assert.equal(m.relations.filter(r => r.type !== "withdrawal").length, 0, raw);
    assert.ok(!m.marks.some(mark => mark.ambivalence));
  }
  assert.deepEqual(states("紅月亮。另一輪藍月亮。"), ["moon:red", "moon:red moon:blue"]);
  assert.deepEqual(states("我想回家，又不想回家。"), ["trace/out", "trace/back"]);
});

test("raw offsets survive repetition, astral characters, normalisation and the 18-mark budget", () => {
  const raw = "🌙，紅月亮，改成藍色。" + "嗯……".repeat(32) + "月亮。不對，改成黃色。最後。";
  const m = read(raw);
  assert.equal(m.marks.length, 18);
  assert.equal(m.relations.length, 2);
  assert.equal(m.marks.at(-1).raw, "最後");
  assert.deepEqual(frames(m).at(-1).marks, m.marks);
  const wide = read("🌑，ＲＥＤ  ｍｏｏｎ。Ｎｏ，ｂｌｕｅ。");
  assert.equal(wide.marks.at(-1).colour, "blue");
  for (const model of [wide, m]) {
    let last = 0;
    for (const p of model.pieces) {
      assert.ok(p.start >= last);
      assert.equal(model.raw.slice(p.start, p.end), p.raw);
      last = p.end;
    }
  }
});

test("a colour ban also covers aliases, simulated strokes, and withdrawn edge captions", () => {
  for (const [prefix, refusal] of [
    ["A red moon. Turn it blue.", " Don’t draw a blue moon."],
    ["紅月亮。變成藍色。", "不要畫藍色月亮。"],
  ]) {
    assert.deepEqual(states(prefix), ["moon:red", "moon:blue"]);
    assert.deepEqual(states(prefix + refusal), []);
  }
  assert.deepEqual(states("Two red strokes. Do not paint red."), []);
  for (const raw of ["Red moon. Also blue. Do not paint blue.", "紅月……也許藍色。不要畫藍色。"]) {
    const model = read(raw);
    assert.ok(model.relations.every(r => r.type === "withdrawal"));
    assert.ok(frames(model).every(f => f.marks.map(describe).join(" ").trim().startsWith("moon:red")));
    assert.ok(frames(model).every(f => !f.relation && !f.marks[0].second && !f.marks[0].tentative));
  }
  const chain = read("Red moon. No, blue. No, yellow. Do not paint blue.");
  const replay = frames(chain);
  assert.equal(replay[0].marks[0].colour, "red");
  assert.equal(replay[1].relation.after, "yellow");
  assert.ok(replay.every(f => f.marks[0].colour !== "blue"));
  assert.deepEqual(states("我想回家，又不想。"), ["trace/out", "trace/back"]);
  assert.deepEqual(states("I want to go home and I don’t."), ["trace/out", "trace/back"]);
  assert.deepEqual(states("紅月……也許藍色。"), ["moon:red", "moon:red~blue"]);
  assert.ok(!read("十二月。").counts.moon);
});
