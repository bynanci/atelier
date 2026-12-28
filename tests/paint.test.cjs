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
