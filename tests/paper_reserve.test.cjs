"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
global.window = global;
require("../gallery/canon-data.js");
require("../gallery/resonances.js");
const { compose, frames } = require("../gallery/reading.js");
const journal = require("../gallery/journal.js");
const read = text => compose(text, ATELIER_CANON, ATELIER_NOTES);

test("no mark, story or invented step on paper left to the author", () => {
  for (const text of ["", "……", "還沒想好。", "留白。", "這裡我自己來。", "我想自己畫月亮。",
    "我還沒想好要畫什麼。", "這一段留給我畫。", "先不畫。", "什麼都不要畫。",
    "這張紙留給我。", "先不要畫。紅月亮。", "I'm still thinking.", "I haven’t decided yet.",
    "Leave this to me.", "I'll draw the moon myself.", "Please don't paint yet. A moon."]) {
    const m = read(text);
    assert.equal(m.raw, text);
    assert.equal(m.bare, true, text);
    assert.equal(m.link, null);
    assert.ok(m.marks.every(k => k.kind === "pause"));
    assert.deepEqual(frames(m), []);
    for (const lang of ["zh", "en"]) assert.doesNotMatch(journal.read(m, lang), /[?？]|undefined/);
  }
});

test("a wait can precede a drawing, while an explicit stop closes it", () => {
  for (const [t, kind] of [
    ["還沒想好。月亮是紅的。", "moon"],
    ["I’m still thinking. A red moon.", "moon"],
    ["紅月。畫到這裡就好。深夜。版畫。再來一個藍色方塊。", "moon"],
    ["A red moon. Stop here. Midnight. A blue square.", "moon"],
    ["一顆紅色方塊。接下來我自己來。月亮。", "block"],
    ["A red square. I'll take it from here. A moon.", "block"],
  ]) {
    const m = read(t);
    assert.deepEqual(m.marks.map(k => [k.kind, k.colour]), [[kind, "red"]], t);
    assert.equal(m.dark, false);
    assert.equal(t.slice(m.boundary.start, m.boundary.end), m.boundary.raw);
    assert.equal(frames(m).length, 1);
    for (const p of m.pieces) assert.equal(t.slice(p.start, p.end), p.raw);
  }
});

test("a later exclusion still applies to every earlier view", () => {
  for (const raw of ["紅月。先停。不要畫月亮。", "一盞燈。這裡我自己來。別畫它。",
    "A red moon. Stop here. Don’t draw the moon.", "紅月。到這裡就好。不要畫月亮只要畫一盞燈。"]) {
    const m = read(raw);
    assert.equal(m.bare, true, raw);
    assert.deepEqual(frames(m), []);
    assert.equal(m.raw, raw);
  }
});

test("the last group keeps its original spacing and honours the first reserved contact", () => {
  for (const raw of ["兩筆。第一筆重。第二筆我自己畫。", "Two strokes. First heavy. Leave the second to me.",
    "兩筆，第一筆重。第二筆我來畫。", "兩筆，第一筆重。最後一筆我自己來。", "Two strokes. First heavy. I'll draw the last stroke."]) {
    const m = read(raw);
    assert.equal(m.marks.length, 1, raw);
    assert.equal(m.marks[0].layoutSlots, 2);
    assert.equal(m.marks[0].strokes, 1);
    assert.deepEqual(m.marks[0].gestures, [{ weight: "heavy" }]);
  }
  assert.equal(read("兩筆。第一筆我自己畫。").bare, true);
  for (const raw of ["一筆。另一半我自己來。", "One stroke. Leave the other half to me.",
    "一筆，畫到一半就停。剩下我自己來。", "One stroke. Stop halfway. I'll take it from here."]) {
    const m = read(raw);
    assert.equal(m.marks.length, 1);
    assert.equal(m.marks[0].gestures[0].end, "half", raw);
  }
});

test("quoted instructions, imagery, breath, tentative colour and a two-way wish remain paintable", () => {
  for (const raw of ["她說「停在這裡。接下來我自己來。」紅月亮。", "She said “Stop here. Leave this to me.” A moon.",
    "她說「他說『等一下。停在這裡。』」月亮。", "雨停在窗邊。月亮。", "The rain stops at the window. A moon.", "我自己畫的月亮是紅色的。", "不要停。紅月。"]) {
    const m = read(raw);
    assert.equal(m.boundary, null, raw);
    assert.ok(m.marks.some(k => k.kind === "moon"), raw);
  }
  assert.equal(read("嗯 … 嗯 … 喀。").marks.length, 3);
  assert.equal(read("我想回家，又不想回家。").marks[0].ambivalence, "back");
  assert.equal(read("月亮是紅的……也許是藍的。").marks[0].tentative, "blue");
  assert.deepEqual(read("一筆，停一下，再往上。").marks[0].gestures, [{ hold: true, direction: "up" }]);
});
