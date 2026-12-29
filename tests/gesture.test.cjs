"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const R = require("../gallery/reading.js");
const T = require("../gallery/touch.js");
const C = require("../gallery/chronicle.js");
const M = require("../gallery/motion.js");
const J = require("../gallery/journal.js");
const works = require("../skills/atelier/references/canon.json");
const notes = require("../skills/atelier/references/emotions/resonances.json");
const studies = require("../gallery/study-data.js");
const { touches } = require("../gallery/material-data.js");
const compose = raw => R.compose(raw, works, notes);
const paths = raw => compose(raw).marks.flatMap(m => m.gestures || []);

test("28 archived utterances, including ordinals, no added strokes or forced closing question", () => {
  const phrases = readFileSync(resolve(__dirname, "../docs/brush-audit/phrases.txt"), "utf8").trim().split("\n");
  const expected = [
    "_", "light", "heavy", "slow", "fast", "half", "lift", "_/_", "_/half", "_/lift",
    "heavy/light", "heavy/light", "light/heavy", "_/half/_", "half", "broad", "fine", "right",
    "true", "open", "_", "light", "heavy", "_/half", "heavy/light", "light/heavy", "_/_/half", "_/_/_",
  ];
  assert.equal(phrases.length, 28);
  phrases.forEach((raw, i) => {
    const m = compose(raw);
    assert.equal(m.raw, raw);
    assert.equal(m.marks.length, 1, raw);
    assert.equal(R.stages(m).length, 1, raw);
    assert.equal(m.marks[0].kind, "trace", raw);
    assert.equal(m.marks[0].gestures.map(g => Object.values(g).join(",") || "_").join("/"), expected[i], raw);
    for (const lang of ["en", "zh"]) assert.doesNotMatch(J.read(m, lang), /[?？]\s*$/);
  });
});

test("a direction can change independently of a new subject or an explicit addition", () => {
  assert.deepEqual(paths("兩筆，第一筆重，第二筆很輕。第二筆停在一半，別補完。"),
    [{ weight: "heavy" }, { weight: "light", end: "half" }]);
  assert.deepEqual(paths("兩筆，第一筆往上，第二筆向左。"), [{ direction: "up" }, { direction: "left" }]);
  assert.deepEqual(paths("Two strokes. First one fast. Last one slow."), [{ pace: "fast" }, { pace: "slow" }]);
  assert.deepEqual(paths("三筆，最後一筆停在一半，別補完。"), [{}, {}, { end: "half" }]);
  assert.deepEqual(paths("Two strokes. Do not stop the second halfway."), [{}, { end: "lift" }]);
  assert.deepEqual(paths("兩筆，再添一筆。"), [{}, {}, {}]);
  for (const raw of ["兩筆，第一筆重，第二筆很輕。再添一筆，停在一半。",
    "Two strokes. First heavy, second very light. Add one more stroke. Stop halfway."]) {
    assert.deepEqual(paths(raw), [{ weight: "heavy" }, { weight: "light" }, { end: "half" }]);
    assert.equal(compose(raw).marks[0].stop.index, 3);
  }
  assert.equal(compose("一筆。再添一筆停在一半。").marks[0].stop.index, 2);
  const example = compose("Two strokes. The second pauses, then flicks up.");
  assert.equal(example.marks.length, 1);
  assert.deepEqual(example.marks[0].gestures, [{}, { hold: true, end: "flick" }]);
  assert.deepEqual(paths("Two strokes. Add one more stroke."), [{}, {}, {}]);
  assert.deepEqual(paths("兩筆，不要再添一筆。"), [{}, {}]);
  assert.deepEqual(paths("一筆逆入，停一下，回鋒。"), [{ reverse: true, hold: true, end: "hook" }]);
  for (const text of ["一筆記錄", "第二筆交易", "三筆款項", "不要畫一筆", "A light in the window.", "星期三是濕的，樓梯往海底長。"])
    assert.equal(paths(text).length, 0, text);
  assert.ok(compose("A light in the window.").marks.some(m => m.kind === "window" && m.inside?.kind === "light"));
  assert.deepEqual(paths("Two strokes. A light in the window."), [{}, {}]);
});

test("unpunctuated orders, a cancelled pause and two museum lesson texts keep the named gestures", () => {
  const order = [{ weight: "heavy" }, { weight: "light" }];
  assert.deepEqual(paths("兩筆第一筆重第二筆輕"), order);
  assert.deepEqual(paths("Two strokes the first heavy the second light"), order);
  assert.deepEqual(paths("一筆先停一下，別停了。"), [{}]);
  assert.deepEqual(paths("Two strokes. First one pauses. Don't pause on the first."), [{}, {}]);
  assert.equal(compose("一筆。我的書包很重。").marks.length, 2);
  assert.equal(compose("One stroke. My suitcase is heavy.").marks.length, 2);
  for (const lang of ["en","zh"]) {
    assert.deepEqual(paths(require("../lessons/pairs/light.json").words[lang]), [...order, { end: "half" }]);
    assert.deepEqual(paths(require("../lessons/pairs/weight.json").words[lang]),
                     [{ weight: "heavy" }, { hold: true, end: "flick" }]);
  }
  const score = end => T.score({ template: touches.raw_xuan_ink[0], g: { end }, length: 440, thickness: 60 });
  const normal = score("lift"), flick = score("flick");
  const geometry = pass => pass.centre.slice(0, 20).map(({ x, y, pressure }) => [x, y, pressure]);
  assert.deepEqual(geometry(normal), geometry(flick));
  assert.ok(flick.centre.at(-3).y < normal.centre.at(-3).y - 30);
  assert.notDeepEqual(flick.mask, normal.mask);
});

test("a new subject keeps its weight, a continuation belongs to the named stroke", () => {
  for (const raw of ["一筆，手提包很重", "一筆，手心很輕", "A stroke. My suitcase is heavy."]) {
    const m = compose(raw);
    assert.deepEqual(paths(raw), [{}]);
    assert.equal(R.stages(m).length, 2);
  }
  const pair = [{ weight: "heavy" }, { weight: "light" }];
  assert.deepEqual(paths("兩筆，一重一輕。"), pair);
  assert.deepEqual(paths("Two strokes. One heavy. The other light."), pair);
  assert.deepEqual(paths("三筆，前兩筆重，最後一筆輕。"), [pair[0], ...pair]);
  assert.deepEqual(paths("Three strokes. First two heavy. Last one light."), [pair[0], ...pair]);
  assert.deepEqual(paths("兩筆，第二筆輕，停在一半。"), [{}, { weight: "light", end: "half" }]);
  assert.deepEqual(paths("兩筆，第二筆往右，回鋒。"), [{}, { direction: "right", end: "hook" }]);
  assert.deepEqual(paths("一筆，手停一下。"), [{ hold: true }]);
  assert.deepEqual(paths("一筆，別補完。"), [{ end: "open" }]);
});

test("a change of pressure stays within one stroke and reverses ink load on all nine supports", () => {
  const [load] = paths("一筆，先輕後重。"), [ease] = paths("一筆，先重後輕。");
  assert.deepEqual(load, { weight: "light-heavy" });
  assert.deepEqual(ease, { weight: "heavy-light" });
  assert.deepEqual(paths("One stroke. Start light and finish heavy."), [load]);
  assert.deepEqual(paths("One stroke. Start heavy and finish light."), [ease]);
  assert.ok(T.contact(load, 0.1) < T.contact(ease, 0.1));
  assert.ok(T.contact(load, 0.76) > T.contact(ease, 0.76));
  for (const [medium, templates] of Object.entries(touches)) {
    for (const template of templates) {
      const [a, b] = [load, ease].map(g => T.score({ template, g, length: 460, thickness: 60 }));
      const ink = (pass, lo, hi) => pass.mask.reduce((sum, v, k) =>
        sum + (k % T.W >= lo && k % T.W < hi ? v : 0), 0);
      assert.ok(ink(a, 0, 200) < ink(b, 0, 200), medium);
      assert.ok(ink(a, 400, T.W) > ink(b, 400, T.W), medium);
    }
  }
});

test("arc-length cut preserves the original prefix, a hold freezes travel, heavier pressure deposits more", () => {
  const mass = mask => mask.reduce((n, p) => n + p, 0);
  for (const [medium, templates] of Object.entries(touches)) {
    for (const template of templates) {
      const render = g => T.score({ g, template, length: 618, thickness: 60 });
      const full = render({}), half = render({ end: "half" }), hold = render({ hold: true });
      assert.equal(half.cutoff * 2, full.cutoff);
      assert.deepEqual(hold.mask, full.mask);
      assert.ok(mass(half.mask) < mass(full.mask), medium);
      for (let i = 0; i < half.mask.length; i++) {
        if (half.mask[i] > full.mask[i] || (i % T.W < 220 && half.mask[i] !== full.mask[i]))
          assert.fail("prefix changed at " + i + " on " + medium);
      }
      assert.ok(mass(render({ weight: "light" }).mask) < mass(render({ weight: "heavy" }).mask));
      assert.ok(render({ pace: "fast" }).duration < render({ pace: "slow" }).duration);
      assert.equal(T.elapsed(hold, hold.pivot), T.elapsed(hold, hold.pivot + hold.hold));
      assert.ok(T.elapsed(hold, hold.pivot + hold.hold + 1) > hold.pivot);
    }
  }
});

test("neither the spread nor the loaded tip reaches a raster edge on any material", () => {
  for (const [medium, templates] of Object.entries(touches)) {
    for (const template of templates) {
      for (const end of ["hook", "flick", "lift"]) {
        const { mask } = T.score({
          g: { end, weight: "heavy", reverse: true }, template, length: 618, thickness: 67, timing: false,
        });
        const name = medium + " " + end;
        assert.ok(mask.some(Boolean), name);
        assert.equal(mask.subarray(0, T.W).some(Boolean), false, name);
        assert.equal(mask.subarray(-T.W).some(Boolean), false, name);
        for (let y = 0; y < T.H; y++) {
          assert.equal(mask[y * T.W] + mask[(y + 1) * T.W - 1], 0, name);
        }
      }
    }
  }
});

test("48 opt-in turn and pause studies preserve duration, source and hand time at all playback ratios", async () => {
  for (const work of works) {
    const p = studies[work.id], raw = C.study(work, p);
    const sealed = await C.serialize(raw);
    const natural = M.view(raw, p), press = M.view(raw, p, "press"), phrase = M.view(raw, p, "phrase");
    assert.ok(press.strokes.some(s => s.holds?.length), work.id);
    for (const ma of [0, 0.5, 1, 2, 4]) {
      const c = C.timeline(natural, ma), a = C.timeline(press, ma), b = C.timeline(phrase, ma);
      assert.equal(c.duration, a.duration);
      assert.equal(c.duration, b.duration);
      assert.deepEqual(a.items.map(i => i.wait), c.items.map(i => i.wait));
      if (ma) assert.notDeepEqual(b.items.map(i => i.wait), c.items.map(i => i.wait));
      else assert.deepEqual(b.items.map(i => i.wait), c.items.map(i => i.wait));
      for (const item of a.items) {
        for (const { centre, half } of item.stroke.holds ?? []) {
          const t = item.start + centre;
          const enter = a.at(t - half), leave = a.at(t + half);
          assert.deepEqual(M.tip(enter), M.tip(leave));
          assert.equal(enter.travel, leave.travel);
          assert.notEqual(c.at(t - half).travel, c.at(t + half).travel);
        }
      }
    }
    for (const s of press.strokes.filter(s => s.travelAt)) {
      const end = s.samples.at(-1)[2];
      let previous = 0;
      for (let i = 0; i <= end; i++) {
        const elapsed = s.travelAt(i);
        assert.ok(elapsed >= previous && elapsed <= end, work.id);
        previous = elapsed;
      }
      assert.equal(previous, end);
    }
    assert.equal(await C.serialize(raw), sealed);
  }
  const hand = C.appendMarks(C.studio(60, 60), [
    { startMs: 123, colour: "#456712", samples: [[10, 5, 0, 300, 1, 0], [1, 5, 38, 0, 0, 0]] },
  ]);
  for (const variant of ["press", "phrase"]) assert.deepEqual(M.view(hand, null, variant), M.view(hand));
});
