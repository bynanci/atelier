"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const trial = require("../evals/meaning/trial.js");
const { analyse } = require("../evals/meaning/report.cjs");

test("study freezes nine cells and swaps sides in independently ordered rounds", () => {
  assert.equal(new Set(trial.slots.map(s => s.type + s.kind)).size, 9);
  for (const indices of [trial.slots.map((_, i) => i), [0, 6, 8], [1]]) {
    const [one, two] = trial.rounds(indices);
    assert.deepEqual([one, two], trial.rounds(indices));
    assert.deepEqual(one.map(x => x.index).sort(), indices);
    assert.deepEqual(two.map(x => x.index).sort(), indices);
    if (indices.length > 1) assert.notDeepEqual(one.map(x => x.index), two.map(x => x.index));
    for (const x of one) assert.notEqual(two.find(y => x.index === y.index).target, x.target);
  }
});

test("one pigment relationship varies while layout, paper and original words stay fixed", () => {
  const palette = { red: [], blue: [] };
  const subject = { kind: "moon", id: "0.0", count: 1, colour: "blue", x: 225, raw: "紅月亮" };
  const relation = { type: "correction", target: subject.id, attribute: "colour", before: "red", after: "blue" };
  const source = { groundKey: "paper", marks: [subject], relations: [relation], raw: "紅月亮。不對，藍色。" };
  const snapshot = JSON.stringify(source);
  const control = fields => trial.control({ ...source, ...fields }, trial.slots[0], palette);
  const foil = control({});
  assert.equal(foil.groundKey, source.groundKey);
  assert.equal(foil.raw, source.raw);
  assert.deepEqual(foil.marks, [{ ...subject, colour: "red", tentative: "blue", second: undefined }]);
  assert.equal(JSON.stringify(source), snapshot);
  for (const change of [{ type: "tentative" }, { target: "unknown" }, { before: null },
                        { attribute: "x" }, { after: "red" }, { after: "violet" }])
    assert.equal(control({ relations: [{ ...relation, ...change }] }), null);
  for (const change of [{ kind: "circle" }, { count: 2 }, { colour: "red" }, { inside: {} }, { second: "red" }])
    assert.equal(control({ marks: [{ ...subject, ...change }] }), null);
  for (const raw of ["不是紅色的月亮，是藍色", "不要畫紅月亮，改成藍色", "Not red. Blue.", "No red.",
    "Red and yellow moon. No, blue.", "紅黃兩色的月亮。改成藍色。"])
    assert.equal(control({ raw }), null);
  assert.equal(control({ marks: [subject, subject] }), null);
  assert.equal(control({ relations: [relation, relation] }), null);
});

const pair = (a, b) => [{ pick: a, target: "A" }, { pick: b, target: "B" }];
const full = n => trial.result(trial.slots.map((_, i) => i % 3 < n ? pair("A", "B") : pair("B", "A")));

test("stable recognition excludes position bias, ties, uncertainty and incomplete exposures", () => {
  const { counts } = trial.result([pair("A", "B"), pair("B", "A"), pair("A", "A"),
    pair("B", "B"), pair("both", "A"), pair("neither", "both"), pair("A", "uncertain"), [pair("A", "B")[0]]]);
  assert.deepEqual(counts.correction, {
    matched: 1, reversed: 1, bothA: 1, bothB: 0, both: 0, neither: 0, uncertain: 0, pending: 0,
  });
  assert.equal(counts.tentative.bothB, 1);
  assert.equal(counts.tentative.both, 1);
  assert.equal(counts.tentative.neither, 1);
  assert.equal(counts.coexistence.uncertain, 1);
  assert.equal(counts.coexistence.pending, 2);
  assert.throws(() => trial.result([[pair("A", "B")[0], pair("A", "B")[0]]]));
});

test("creator study stays pending until six complete reports and gates classes separately at 13/18", () => {
  assert.equal(analyse([]).classes.correction.stableRate, null);
  const cohort = Array.from({ length: 5 }, () => full(2));
  assert.equal(analyse(cohort).classes.correction.status, "pending");
  assert.equal(analyse([...cohort, trial.result([])]).classes.correction.status, "pending");
  const report = full(3);
  report.counts.tentative.matched--;
  report.counts.tentative.uncertain++;
  const { classes } = analyse([...cohort, report]);
  assert.equal(classes.correction.stableRate, 13 / 18);
  assert.equal(classes.correction.status, "met");
  assert.equal(classes.tentative.stableRate, 12 / 18);
  assert.equal(classes.tentative.status, "below");
  assert.throws(() => analyse([...cohort, report, report]));
  assert.throws(() => analyse([{ ...report, words: "secret" }]));
  assert.throws(() => analyse([{ ...report, schema: "other" }]));
  report.counts.tentative.matched++;
  assert.throws(() => analyse([report]));
});
