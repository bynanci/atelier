"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
global.window = global;
require("../gallery/canon-data.js");
require("../gallery/resonances.js");
const reading = require("../gallery/reading.js");
const journal = require("../gallery/journal.js");

const sketch = (raw) => reading.compose(raw, ATELIER_CANON, ATELIER_NOTES);
const kinds = (m) => m.marks.map((p) => p.kind);

test("wet Wednesday, descending stairs and a square voice coexist", () => {
  for (const raw of [
    "星期三是濕的。樓梯往海底長。\n媽媽的聲音是一顆紅色方塊。",
    "Wednesday is wet. Stairs grow down to the seabed. My mother’s voice is a red square.",
  ]) {
    const m = sketch(raw);
    assert.equal(m.raw, raw);
    assert.deepEqual(kinds(m), ["mist", "stairs", "sea", "block"]);
    assert.ok(m.marks[0].wet);
    assert.ok(m.marks[1].down);
    assert.ok(m.marks[3].resonant);
    assert.equal(m.marks[3].colour, "red");
    assert.deepEqual(reading.stages(m).map(kinds), [["mist"], ["stairs", "sea"], ["block"]]);
    for (const lang of ["zh", "en"]) {
      const note = journal.read(m, lang);
      assert.ok(note.includes(m.pieces.at(-1).raw));
      assert.doesNotMatch(note, /[?？]|過世|離世|died|passed away/);
    }
  }
});

test("the container determines the relationship, including reversed word order", () => {
  for (const raw of ["海在茶匙裡", "茶匙裡有海", "A teaspoon holds the ocean", "the ocean in a teaspoon"]) {
    const model = sketch(raw);
    assert.deepEqual(kinds(model), ["cup"]);
    assert.equal(model.marks[0].inside.kind, "sea");
  }
  for (const raw of ["茶匙在海裡", "a teaspoon in the ocean"]) {
    const m = sketch(raw);
    assert.deepEqual(kinds(m), ["cup", "sea"]);
    assert.ok(m.marks[0].low);
    assert.notEqual(journal.read(m, "zh"), journal.read(sketch("海在茶匙裡"), "zh"));
  }
});

test("directions, colours and corrections stay attached to the right object", () => {
  const [circle, square] = sketch("紅色的圓在左邊藍色的方塊在右邊").marks;
  assert.ok(circle.x < square.x);
  assert.deepEqual([circle.colour, square.colour], ["red", "blue"]);
  assert.equal(sketch("我的聲音是紅色的方塊").marks[0].colour, "red");
  assert.equal(sketch("深藍的海在呼吸").marks[0].colour, "navy");
  assert.equal(sketch("月亮，改成紫色").marks[0].colour, "purple");
  assert.equal(reading.stages(sketch("月亮，改成紫色")).length, 1);
  assert.equal(sketch("倒過來的海").marks[0].upside, true);
});

test("a negation leaves space and never becomes a lit lamp", () => {
  for (const raw of ["不想開燈", "燈沒開", "關掉燈", "lights off", "no light", "I turned off the light"]) {
    const scene = sketch(raw);
    assert.ok(scene.dark);
    assert.ok(!kinds(scene).includes("light"));
  }
  assert.ok(!kinds(sketch("沒有聲音的雨")).includes("sound"));
  assert.ok(!kinds(sketch("不要畫月亮，只剩雨。")).includes("moon"));
  const m = sketch("不是孤單，只是安靜。");
  assert.match(journal.read(m, "zh"), /「不是孤單」和「只是安靜」/);
  assert.doesNotThrow(() => journal.read(sketch("There was only rain, not anger."), "en"));
});

test("the viewer follows the speaker's judgment and the timing of an event", () => {
  const memory = sketch("爸爸把原本朝外的鞋尖轉向屋裡。我覺得，這是他說歡迎的方式。");
  const note = journal.read(memory, "zh");
  assert.ok(note.includes("我覺得，這是他說歡迎的方式"));
  assert.ok(note.includes("鞋尖轉向屋裡"));
  const event = sketch("會議結束了，腦袋還是很吵。");
  assert.match(journal.read(event, "zh"), /兩種速度/);
  assert.match(journal.read(event, "en"), /two speeds/);
});

test("unfamiliar syllables, punctuation and spaces can be the whole piece", () => {
  const m = sketch("mm   …   mm … k");
  assert.equal(m.link, null);
  assert.deepEqual(kinds(m), ["trace", "trace", "trace"]);
  assert.notEqual(m.marks[0].rhythmX, sketch("mm,mm,k").marks[0].rhythmX);
  assert.match(journal.read(m, "en"), /“mm” appears 2 times/);
  assert.deepEqual(kinds(sketch("…")), ["pause"]);
  assert.doesNotMatch(journal.read(sketch("…"), "zh"), /[?？]/);
});

test("bounded drawing preserves the last image and the complete passage", () => {
  const long = "雨，".repeat(295) + "一艘船";
  const m = sketch(long);
  assert.ok(m.marks.length <= 18);
  assert.equal(m.raw, long);
  assert.equal(m.marks.at(-1).kind, "boat");
  assert.deepEqual(
    reading.stages(m).flatMap((s) => s.marks),
    m.marks,
  );
});
