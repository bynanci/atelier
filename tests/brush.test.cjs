"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { resolve } = require("node:path");
const { createHash } = require("node:crypto");
const brush = require("../gallery/brush.js");
const packets = require("../gallery/study-data.js");
const canon = require("../skills/atelier/references/canon.json");
const materials = require("../gallery/material-data.js");
const { read, note } = require("../gallery/materials.js");

test("all 48 public packets are valid, lift off the page, and use the right medium", () => {
  assert.equal(Object.keys(packets).length, 48);
  for (const { id, physical_medium } of canon) {
    const p = packets[id];
    assert.ok(brush.valid(p), id);
    assert.equal(p.preset, physical_medium.medium_preset);
    const preset = materials.physical[p.preset];
    assert.equal(p.grain, preset.svg_grain_opacity);
    for (const pass of ["broad", "fine"]) {
      assert.ok(p[pass].every((line) => line.at(-1) === 0));
      const mask = brush.studyMask(p, pass);
      assert.ok(
        mask.some((a) => a > 0),
        id + " missing " + pass,
      );
    }
    assert.equal(p.ghost.length, 3);
    assert.ok(p.ghost.every((line) => line.length === 48 && line.at(-1) === 0));
    assert.ok(Math.abs(p.smudge - 255 * preset.charcoal_bloom) <= 0.5);
    assert.ok(Math.abs(p.rough - 255 * preset.edge_roughness) <= 0.5);
    assert.ok(Math.abs(p.glaze - 255 * preset.layer_glaze) <= 0.5);
  }
});

test("a blank sample breaks the hair and self-intersection never doubles ink", () => {
  const cross = [1, 1, 131, 7, 7, 131, 7, 1, 131, 1, 7, 131];
  const a = brush.maxInkMask([cross], 9, 9, 1);
  assert.equal(a[4 * 9 + 4], 131);
  assert.deepEqual(a, brush.maxInkMask([cross, cross], 9, 9, 1));
  assert.ok(!brush.maxInkMask([[1, 4, 120, 4, 4, 0, 7, 4, 255]], 9, 9, 2).some(Boolean));
  assert.throws(() => brush.maxInkMask([], 100000, 1, 1), RangeError);
});

test("browser pigment masks match Python byte-for-byte across all nine supports", () => {
  const picked = new Map();
  for (const [id, p] of Object.entries(packets)) picked.set(p.preset, id);
  assert.equal(picked.size, 9);
  const ids = [...picked.values()];
  const expected = JSON.parse(
    execFileSync(
      "python3",
      [
        "-IS",
        "-c",
        `
import hashlib, json, sys
sys.path.insert(0,"skills/atelier/scripts")
import tactile_paint as tp
ids=json.load(sys.stdin)
by_id={x["id"]:x for x in tp.load_canon()}
def hashes(packet):
    return [hashlib.sha256(tp.study_mask(packet, name)).hexdigest() for name in ("broad","fine")]
print(json.dumps({key:hashes(tp.study_packet(by_id[key])) for key in ids}))
`,
      ],
      { cwd: resolve(__dirname, ".."), encoding: "utf8", input: JSON.stringify(ids) },
    ),
  );
  for (const id of ids) {
    const actual = ["broad", "fine"].map((name) =>
      createHash("sha256").update(brush.studyMask(packets[id], name)).digest("hex"),
    );
    assert.deepEqual(actual, expected[id], id);
  }
  const litho = packets[picked.get("lithograph_laid_paper")];
  const noSmudge = { ...litho, smudge: 0 };
  assert.ok(
    brush.studyMask(litho, "broad").filter((v) => v > 0).length >
      brush.studyMask(noSmudge, "broad").filter((v) => v > 0).length,
  );
});

test("untrusted MCP recipes never control URLs, canvas sizes or work factors", () => {
  const sample = Object.values(packets)[0];
  for (const change of [
    (p) => (p.size = [5000000, 288]),
    (p) => (p.field = 4096),
    (p) => (p.broad[0][0] = NaN),
    (p) => (p.wash[0] = -5),
    (p) => (p.radii[1] = Infinity),
    (p) => (p.notes.zh[0] = {}),
    (p) => (p.colors[0] = "url(bad)"),
    (p) => (p.fine[0][0] = -640),
    (p) => p.broad.push(...p.broad),
    (p) => (p.smudge = 300),
    (p) => (p.rough = -1),
    (p) => (p.glaze = 256),
    (p) => (p.ghost = []),
    (p) => (p.ghost[0][0] = 9999),
  ]) {
    const packet = JSON.parse(JSON.stringify(sample));
    change(packet);
    assert.equal(brush.valid(packet), false);
    assert.equal(brush.mount(null, packet, true), null);
  }
  assert.ok(!brush.valid(null));
});

test("the same four spoken material cases evoke imperfection without spelling out the answer", () => {
  const rows = require("node:fs")
    .readFileSync(resolve(__dirname, "../evals/gestures/prompts.jsonl"), "utf8")
    .trim()
    .split("\n")
    .map(JSON.parse)
    .filter((p) => p.term);
  assert.equal(rows.length, 4);
  for (const c of rows) {
    assert.ok(!c.prompt.includes(c.term));
    const material = read(c.prompt, null);
    assert.equal(material.preset, c.preset);
    assert.ok(note(material, "zh").includes(c.term));
  }
  assert.equal(Object.keys(materials.touches).length, 9);
  for (const variants of Object.values(materials.touches)) {
    assert.equal(variants.length, 3);
    assert.equal(new Set(variants.map((v) => JSON.stringify(v))).size, 3);
    for (const lines of variants) assert.ok(brush.maxInkMask(lines, 640, 128, 8).some((alpha) => alpha > 64));
  }
});
