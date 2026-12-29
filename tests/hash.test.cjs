"use strict";
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { readFileSync } = require("node:fs");
const { execFileSync } = require("node:child_process");
const { runInNewContext } = require("node:vm");
const source = readFileSync(require.resolve("../gallery/chronicle.js"), "utf8");
const create = (provider = {}) => runInNewContext(source + "\nAtelierChronicle", {
  TextEncoder, Uint8Array, btoa, atob, ...provider,
});
const C = require("../gallery/chronicle.js");
const web = require("node:crypto").webcrypto;
const drafts = C.appendMarks(C.studio(320, 240), [{
  startMs: 10, colour: "#654321", samples: [[11, 22, 0, 431, -12, 22], [51, 12, 350, 12, 3, -8]],
}]);
const vectors = ["", "abc", "頓", ...[55, 56, 63, 64, 65, 119, 120, 255, 256, 1000000].map(n => "a".repeat(n))];
const digests = JSON.parse(execFileSync("python3", ["-IS", "-c",
  "import json,sys,hashlib;print(json.dumps([hashlib.sha256(s.encode()).hexdigest() for s in json.load(sys.stdin)]))",
], { input: JSON.stringify(vectors), encoding: "utf8" }));

for (const [label, provider] of [
  ["Web Crypto", { crypto: web, require() { throw Error("wrong provider"); }, module: { exports: {} } }],
  ["CommonJS", { module: { exports: {} }, require }],
  ["offline JS", {}],
]) {
  test(label + " matches hashlib and rejects damaged, truncated and replaced v1 records", async () => {
    const api = create(provider);
    for (const [i, text] of vectors.entries())
      assert.equal(Buffer.from(await api.digest256(new TextEncoder().encode(text))).toString("hex"), digests[i]);
    const bytes = await C.serialize(drafts);
    const root = (await C.deserialize(bytes)).root;
    assert.equal(await api.serialize(await api.deserialize(bytes, root)), bytes);
    await assert.rejects(api.deserialize(bytes.replaceAll("#654321", "#654320")), /chain/);
    await assert.rejects(api.deserialize(bytes.replace(root, "0".repeat(64))), /chain/);
    await assert.rejects(api.deserialize(bytes.split("\n").slice(0, -2).join("\n") + "\n"));
    await assert.rejects(api.deserialize(bytes, "0".repeat(64)), /external root/);
  });
}
test("subtle failures cannot silently bypass verification", async () => {
  for (const digest of [async () => { throw Error("provider error"); }, async () => new ArrayBuffer(0)]) {
    const api = create({ crypto: { subtle: { digest } } });
    await assert.rejects(api.deserialize(await C.serialize(drafts)), /provider|digest/);
  }
});
