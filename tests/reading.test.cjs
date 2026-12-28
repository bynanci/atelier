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

test("a colour can cover an object and recur without becoming its paint", () => {
  for (const text of [
    "A teaspoon holds the ocean. A key turns behind the colour yellow. Yellow. Yellow.",
    "海在茶匙裡。鑰匙在黃色的後面。黃色。黃色。",
  ]) {
    const m = sketch(text);
    const key = m.marks.find((f) => f.kind === "key");
    assert.equal(key.veil, "yellow");
    assert.equal(key.colour, undefined);
    assert.deepEqual(
      m.marks.slice(-2).map((f) => f.colour),
      ["yellow", "yellow"],
    );
    assert.match(journal.read(m, "en"), /coastline.*far side.*echo/);
    assert.match(journal.read(m, "zh"), /海岸.*背面.*回聲/);
  }
  assert.equal(sketch("A yellow key").marks[0].colour, "yellow");
  assert.equal(sketch("The yellow key is behind the door").marks[0].veil, undefined);
});

test("snow, rain and a request for context have different roles", () => {
  for (const raw of [
    "The snow under the window is bright. Bring one painter’s experience into the sketch.",
    "窗下積雪很亮。請帶入一位畫家的生平。",
  ]) {
    const m = sketch(raw);
    assert.equal(m.raw, raw);
    assert.equal(m.pieces.length, 1);
    assert.ok(m.marks.find((f) => f.kind === "snow").settled);
    assert.equal(m.counts.rain, undefined);
    assert.ok(!/painter|畫家/.test(journal.read(m, "en")));
  }
  assert.deepEqual(kinds(sketch("飄著雪，雨也下了")), ["snow", "rain"]);
  assert.equal(sketch("Falling snow").marks[0].settled, false);
  assert.equal(sketch("A painter brings a red square. Rain.").pieces.length, 2);
  assert.equal(sketch("Bring a painter's life into a sketch.").pieces.length, 1);
  const snow = sketch("Snow under a window");
  assert.equal(snow.link?.work.id, "bruegel-hunters-in-the-snow-1565");
  assert.match(journal.artistNote(snow, "en"), /lower edge of the snow/);
  const zh = sketch("窗下積雪很亮。請帶入一位畫家的生平。");
  assert.equal(zh.link?.work.id, snow.link.work.id);
  assert.match(journal.artistNote(zh, "zh"), /積雪的下緣/);
});

test("physical darkness cannot mask a later correction of the reading", () => {
  const en = sketch("The lights are off. I am not sad. The room is just still too loud.");
  assert.match(journal.read(en, "en"), /“I am not sad”.*“The room is just still too loud”.*lines/);
  const zh = sketch("我覺得那片空白不像孤單，比較像終於可以安靜一下。");
  assert.match(journal.read(zh, "zh"), /「我覺得那片空白不像孤單」.*「比較像終於可以安靜一下」/);
});

test("bare paper and the material of a floor are not additional colour or trees", () => {
  for (const raw of ["留白", "那一片空白", "空白裡有一盞燈"]) {
    assert.ok(sketch(raw).marks.every((m) => m.colour !== "white"));
  }
  assert.equal(sketch("白色方塊").marks[0].colour, "white");
  const lit = sketch("木頭地板上的陽光。想讓時間慢一點。");
  assert.equal(lit.counts.tree, undefined);
  assert.ok(lit.marks[0].sunlit);
  assert.match(journal.read(lit, "zh"), /接縫/);
  assert.ok(!sketch("地板上沒有陽光").marks[0].sunlit);
});

test("a colour correction keeps the subject, a refusal keeps it out", () => {
  for (const raw of [
    "不是紅色的月亮，是藍色。",
    "月亮不是紅色，而是藍色。",
    "一顆紅色的月亮。不對，改成藍色。",
    "The moon isn't red. It's blue.",
    "Not a red moon, a blue one.",
    "A red moon. No, blue.",
  ]) {
    const m = sketch(raw);
    assert.deepEqual(kinds(m), ["moon"], raw);
    assert.equal(m.marks[0].colour, "blue");
    assert.equal(reading.stages(m).length, 1);
    assert.equal(reading.stages(m)[0].pieces.length, m.pieces.length);
    const note = journal.read(m, "zh");
    assert.ok(note.includes(m.pieces[0].raw) && note.includes(m.pieces.at(-1).raw));
    assert.equal(m.raw, raw);
  }
  for (const raw of [
    "不要畫紅色的月亮，只要藍色。",
    "Don't draw a red moon. Just blue.",
    "Do not draw a red moon. Just blue.",
  ]) {
    assert.deepEqual(kinds(sketch(raw)), ["pause", "trace"]);
  }
  assert.deepEqual(kinds(sketch("Not a red moon. A blue circle.")), ["pause", "circle"]);
  assert.deepEqual(kinds(sketch("紅色的月亮，藍色，藍色")), ["moon", "trace", "trace"]);
});

test("a wish to avoid turning back is a gesture, without a prescribed destination", () => {
  for (const raw of ["霧很厚，我不願回頭。", "I still don’t want to go back. The fog is here."]) {
    const m = sketch(raw);
    assert.ok(m.marks.some((mark) => mark.hesitant));
    assert.match(journal.read(m, "zh"), /沒有往回折/);
    assert.match(journal.read(m, "en"), /turning back/);
  }
  assert.equal(sketch("standing right now").marks[0].right, false);
  assert.equal(sketch("standing on the right").marks[0].right, true);
  assert.ok(!sketch("不要畫不想回頭的人").marks.some((m) => m.hesitant));
});

test("spoken weight can gather in ink while staying in the air", () => {
  for (const raw of ["天上有一股說不出的重量", "A weight in the sky"]) {
    const mark = sketch(raw).marks[0];
    assert.ok(mark.weighted);
    assert.ok(mark.high);
    assert.match(journal.read(sketch(raw), "en"), /pressure of my hand/);
  }
  for (const raw of ["without weight", "沒有重量", "weightless"])
    assert.ok(!sketch(raw).marks.some((m) => m.weighted));
});

test("a memory can reside in brick joints and distance between windows", () => {
  for (const raw of ["我想念奶奶家的紅磚牆", "My grandmother's red brick wall"]) {
    const m = sketch(raw);
    assert.deepEqual(kinds(m), ["wall"]);
    assert.equal(m.marks[0].colour, "red");
    assert.match(journal.read(m, "zh"), /磚縫/);
  }
  const ride = sketch("The train is packed. Inside it's quiet.");
  assert.match(journal.read(ride, "en"), /carriage windows/);
});
