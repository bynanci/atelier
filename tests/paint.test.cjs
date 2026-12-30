"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { resolve } = require("node:path");
const { kubelkaMunkMix: mix } = require("../gallery/paint.js");
const canon = require("../skills/atelier/references/canon.json");

test("mineral blue and yellow overlap in the green bands", () => {
  const green = mix("#1B3A8A", "#E8C547");
  const [r, g, b] = green
    .slice(1)
    .match(/../g)
    .map((c) => parseInt(c, 16));
  assert.ok(g > r && g > b);
  assert.equal(mix("#abcdef", "#000000", -1), "#ABCDEF");
  assert.equal(mix("#ffffff", "#abcdef", 2), "#ABCDEF");
});

test("ten-band K/S matches Python for all 48 palettes, including reversed weights", () => {
  const pairs = [
    ["#000000", "#FFFFFF"],
    ["#1B3A8A", "#E8C547"],
  ];
  for (const work of canon) {
    work.palette.forEach((a, i) => {
      for (const b of work.palette.slice(i + 1)) pairs.push([a.hex, b.hex]);
    });
  }
  const vectors = pairs.flatMap(([a, b]) => [0, 0.25, 0.5, 0.75, 1].map((w) => [a, b, w]));
  const expected = JSON.parse(
    execFileSync(
      "python3",
      [
        "-c",
        "import json,sys,tactile_paint as t; print(json.dumps([t.kubelka_munk_mix(*v) for v in json.load(sys.stdin)]))",
      ],
      {
        input: JSON.stringify(vectors),
        cwd: resolve(__dirname, "../skills/atelier/scripts"),
        encoding: "utf8",
      },
    ),
  );
  assert.equal(canon.length, 48);
  vectors.forEach(([a, b, w], i) => {
    assert.equal(mix(a, b, w), expected[i], JSON.stringify(vectors[i]));
    assert.equal(mix(b, a, 1 - w), expected[i]);
  });
});

const materials = require("../gallery/materials.js");
const data = require("../gallery/material-data.js");
const reading = require("../gallery/reading.js");
const notes = require("../skills/atelier/references/emotions/resonances.json");

test("all 48 matched works share four bilingual layers and nine renderer settings with Python", () => {
  const expected = JSON.parse(
    execFileSync(
      "python3",
      [
        "-c",
        `
import json,tactile_paint as t
print(json.dumps([{
 "physical":t.MEDIUM_PRESETS[w["physical_medium"]["medium_preset"]],
 "briefs":[t.material_brief(w["physical_medium"]["medium_preset"],lang,w["id"]) for lang in ("zh","en")]
} for w in t.load_canon()]))`,
      ],
      {
        cwd: resolve(__dirname, "../skills/atelier/scripts"),
        encoding: "utf8",
      },
    ),
  );
  const patterns = new Set();
  canon.forEach((work, i) => {
    const material = materials.read("mm…", work);
    const preset = work.physical_medium.medium_preset;
    assert.equal(material.preset, preset);
    for (const [k, v] of Object.entries(data.physical[preset])) assert.deepEqual(v, expected[i].physical[k]);
    assert.equal(material.surface.zh.length, 4);
    assert.equal(material.surface.en.length, 4);
    assert.deepEqual(
      ["zh", "en"].map((l) => materials.note(material, l)),
      expected[i].briefs,
    );
    assert.ok([...material.support, ...material.flow].every(Number.isFinite));
    patterns.add(material.pattern);
  });
  assert.deepEqual([...patterns].sort(), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  const silk = (id) => materials.profile("sized_silk_ink", id);
  assert.ok(silk("fan-kuan-travelers-1000").flow[1] > silk("hishida-shunso-fallen-leaves-1909").flow[1]);
});

test("spoken materials outrank associations without adding objects or replacing a red square", () => {
  const read = (raw) => reading.compose(raw, canon, notes);
  for (const [text, preset] of [
    ["銀箔垂込", "silver_foil_tarashikomi"],
    ["Use a woodcut", "woodblock_bokashi"],
    ["石版畫", "lithograph_laid_paper"],
    ["用生宣", "raw_xuan_ink"],
    ["熟絹水墨", "sized_silk_ink"],
    ["matte oil painting", "chalk_matte_oil"],
    ["用濕壁畫", "buon_fresco_plaster"],
    ["石膏淺浮雕", "plaster_bas_relief"],
    ["厚塗油畫", "oil_impasto_glaze"],
  ]) {
    const raw = text + "。媽媽的聲音是一顆紅色方塊。";
    const m = read(raw);
    assert.equal(m.raw, raw);
    assert.equal(m.material.preset, preset, text);
    assert.equal(m.material.workId, null);
    assert.deepEqual(
      m.marks.map((x) => x.kind),
      ["block"],
    );
    assert.equal(m.marks[0].colour, "red");
    assert.ok(m.marks[0].resonant);
  }
  assert.equal(read("不要油畫。媽媽的聲音").material, null);
  assert.equal(read("媽媽的聲音。用水彩").material, null);
  assert.equal(read("mm … mm … k").material, null);
  assert.equal(read("No woodcut. Use a fresco. Blue moon.").material.preset, "buon_fresco_plaster");
});

test("an explicit chip, an impossible container and an excluded bridge survive reading", () => {
  const read = (raw) => reading.compose(raw, canon, notes);
  const key = read("The last train is inside my key. No hands.");
  assert.equal(key.marks.find((x) => x.kind === "key").inside.kind, "train");
  assert.ok(!key.marks.some((x) => x.kind === "train"));
  for (const raw of ["I saved the chipped bowl.", "我留下那只缺口碗。"]) {
    assert.ok(read(raw).marks.find((x) => x.kind === "cup").chipped);
  }
  assert.ok(!read("a bowl").marks[0].chipped);
  for (const raw of ["Leave the bridge out.", "Omit the bridge.", "我沒有畫橋。"]) {
    assert.ok(!read(raw).marks.some((x) => x.kind === "path"));
  }
});

test("exclusions stay with their subject when materials share the same phrase", () => {
  const samples = [
    ["不要畫魚用木刻", "woodblock_bokashi", []],
    ["別畫藍月亮用木版畫", "woodblock_bokashi", []],
    ["請不要畫魚用木刻只要一輪紅月亮", "woodblock_bokashi", ["moon"]],
    ["No moon in a woodcut", "woodblock_bokashi", []],
    ["Use a woodcut without a moon", "woodblock_bokashi", []],
    ["Don't paint a bridge in an oil painting", "oil_impasto_glaze", []],
    ["Use a fresco with a moon but no stars", "buon_fresco_plaster", ["moon"]],
    ["媽媽的聲音。不要用油畫和木版畫", null, ["sound"]],
    ["木刻，不要水墨或油畫", "woodblock_bokashi", []],
    ["Avoid using an oil painting or a woodcut", null, []],
    ["No woodcut or lithograph, use a fresco.", "buon_fresco_plaster", []],
    ["一條紅線。不要木刻、油畫或石版畫", null, ["thread"]],
  ];
  const python = JSON.parse(
    execFileSync(
      "python3",
      [
        "-c",
        `
import json,sys,tactile_paint as t
work=t.load_canon()[0]
print(json.dumps([(t.choose_material(s,work) or [None])[0] for s in json.load(sys.stdin)]))`,
      ],
      {
        cwd: resolve(__dirname, "../skills/atelier/scripts"),
        input: JSON.stringify(samples.map(([s]) => s)),
        encoding: "utf8",
      },
    ),
  );
  samples.forEach(([text, preset, subjects], i) => {
    const model = reading.compose(text, canon, notes);
    assert.equal(model.material?.preset ?? null, preset, text);
    assert.equal(python[i], preset, text);
    assert.deepEqual(
      model.marks.map((m) => m.kind).filter((k) => k !== "pause"),
      subjects,
      text,
    );
  });
});

test("a named stopping point shortens a stroke without adding a second gesture", () => {
  const journal = require("../gallery/journal.js");
  for (const [start, end, index, colour] of [
    ["石版畫。三道粗線", "最後一道只畫一半", 3, undefined],
    ["三條紅線", "第一條在半途停下", 1, "red"],
    ["My signature today is three rough strokes", "The third stops halfway", 3, undefined],
    ["Two blue strokes", "The first stops halfway", 1, "blue"],
    ["兩筆", "第二筆停在一半", 2, undefined],
  ]) {
    const model = reading.compose(start + "。" + end + "。", canon, notes);
    assert.equal(model.marks.length, 1);
    assert.equal(model.marks[0].stop.index, index);
    assert.equal(model.marks[0].colour, colour);
    assert.equal(reading.stages(model).length, 1);
    assert.ok(journal.read(model, "zh").includes("「" + end + "」"));
    assert.ok(journal.read(model, "en").includes("“" + end + "”"));
  }
  for (const text of [
    "Two strokes. The second doesn't stop halfway.",
    "三筆。別在半途停下。",
    "No strokes.",
  ]) {
    assert.ok(reading.compose(text, canon, notes).marks.every((m) => !m.stop));
  }
  assert.equal(reading.compose("一條紅線", canon, notes).marks[0].kind, "thread");
});

test("delayed paper rows preserve the v4.1.0 RGBA result on nine supports", () => {
  const hash = require("node:crypto").createHash("sha256");
  const { draw } = require("../gallery/paint.js");
  // Supply the pre-finish raster directly via the bare branch. Include long
  // stretches of clean ground, off-centre pigment edges and non-opaque bytes.
  for (const preset of Object.keys(data.physical)) {
    const material = materials.profile(preset);
    const rgb = [1, 3, 5].map(i => parseInt(material.ground.slice(i, i + 2), 16));
    const ctx = {
      scale() {},
      fillRect() {},
      getImageData(x, y, w, h) {
        const data = new Uint8ClampedArray(w * h * 4);
        for (let i = 0; i < w * h; i++) {
          const u = i % w, v = Math.floor(i / w);
          const ink = (u + v) % 37 < 5 || u === w - 1 || v === 0;
          data[i * 4] = ink ? v & 255 : rgb[0];
          data[i * 4 + 1] = ink ? u & 255 : rgb[1];
          data[i * 4 + 2] = ink ? (u ^ v) & 255 : rgb[2];
          data[i * 4 + 3] = ink ? (u + v) & 255 : 255;
        }
        return { data };
      },
      putImageData(image) { hash.update(image.data); },
    };
    const canvas = { dataset: {}, getContext: () => ctx };
    for (const width of [1, 79, 537]) draw(canvas, { bare: true, material }, 3, width);
  }
  assert.equal(hash.digest("hex"), "90cd5ce182dfd3b5b8fbdb3fc431625a1ba50063e6a2f51ae01daae5f25ac892");
});
