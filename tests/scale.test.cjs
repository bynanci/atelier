"use strict";
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { calibrate, crop } = require("../gallery/scale.js");
const { glb, usdz, dimensions } = require("../gallery/plate.js");
const { crc32 } = require("../gallery/recorder.js");

// A 1 × 1 PNG. Actual 1500 × 1620 canvas downloads run in browser_scale.py.
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64",
);
const bytes = async (b) => Buffer.from(await b.arrayBuffer());

test("cm scale preserves aspect ratio, even at non-integer pixels/mm", () => {
  assert.equal(calibrate(180, 45), 4);
  assert.equal(calibrate(180, 48), 3.75);
  assert.deepEqual(dimensions(30, 1500, 1620), { widthCm: 30, heightCm: 32.4 });
  for (const n of [NaN, 0, -1, 1, 181, Infinity, "12"]) assert.throws(() => calibrate(180, n));
  for (const n of [NaN, 0, -1, 501, Infinity, "33"]) assert.throws(() => dimensions(n, 100, 100));
  for (const u of [0, 0.4, 0.75, 1])
    for (const width of [1, 20.2, 30, 318, 500]) {
      const c = crop(1500, 1620, width, 3.75, 610, 587, u, 1 - u);
      assert.ok(c.x >= 0 && c.y >= 0 && c.x + c.sw <= 1500 && c.y + c.sh <= 1620);
      assert.ok(c.width <= 150 && c.height <= 155);
      assert.ok(Math.abs(c.width * 1500 - width * 10 * c.sw) < 1e-8);
      assert.ok(Math.abs(c.height * 1500 - width * 10 * c.sh) < 1e-8);
    }
  assert.throws(() => crop(30, 30, 10, Infinity, 20, 20, 0, 0));
  for (const fn of [usdz, glb]) assert.throws(() => fn(Buffer.alloc(100), 12));
});

test("GLB uses embedded original PNG, 4-byte alignment, metres and consistent UV", async () => {
  const b = await bytes(glb(png, 40));
  assert.deepEqual(b, await bytes(glb(png, 40)));
  const u32 = (i) => b.readUInt32LE(i);
  assert.deepEqual([u32(0), u32(4), u32(8), u32(12) % 4, u32(16)], [0x46546c67, 2, b.length, 0, 0x4e4f534a]);
  const json = JSON.parse(b.subarray(20, 20 + u32(12)));
  const start = 28 + u32(12);
  assert.equal(u32(start - 4), 0x004e4942);
  assert.equal(start + u32(start - 8), b.length);
  assert.deepEqual(json.accessors[0].max, [0.2, 0.4, 0]);
  const [xyz, , uv, , image] = json.bufferViews.map((v) =>
    b.subarray(start + v.byteOffset, start + v.byteOffset + v.byteLength),
  );
  assert.ok(Math.abs(xyz.readFloatLE(0) + 0.2) < 1e-6 && Math.abs(xyz.readFloatLE(28) - 0.4) < 1e-6);
  assert.equal(uv.readFloatLE(4), 1);
  assert.deepEqual(image, png);
  assert.ok(!JSON.stringify(json).includes("uri"));
});

test("USDZ entries are aligned, uncompressed and bound to a single local texture", async () => {
  const b = await bytes(usdz(png, 40));
  assert.deepEqual(b, await bytes(usdz(png, 40)));
  let i = 0;
  const files = {};
  while (b.readUInt32LE(i) === 0x04034b50) {
    const size = b.readUInt32LE(i + 18),
      n = b.readUInt16LE(i + 26),
      label = b.subarray(i + 30, i + 30 + n).toString();
    const start = i + 30 + n + b.readUInt16LE(i + 28);
    assert.equal(start % 64, 0);
    assert.equal(b.readUInt16LE(i + 8), 0);
    assert.equal(b.readUInt32LE(i + 22), size);
    files[label] = b.subarray(start, start + size);
    assert.equal(crc32(files[label]), b.readUInt32LE(i + 14));
    i = start + size;
  }
  assert.equal(b.readUInt32LE(i), 0x02014b50);
  assert.deepEqual(Object.keys(files), ["plate.usda", "sheet.png"]);
  assert.deepEqual(files["sheet.png"], png);
  const scene = files["plate.usda"].toString();
  assert.match(scene, /metersPerUnit = 1/);
  assert.match(scene, /\(0\.2, 0\.4, 0\)/);
  assert.deepEqual(scene.match(/@[^@]+@/g), ["@sheet.png@"]);
});
