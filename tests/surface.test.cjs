"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const F = require("../gallery/wetfield.js");
const P = require("../gallery/foley.js");
const M = require("../gallery/motion.js");
const C = require("../gallery/chronicle.js");
const {physical} = require("../gallery/material-data.js");
const p = require("../gallery/study-data.js");
const works = require("../skills/atelier/references/canon.json");

test("material ticks are reproducible after rewind, idle and dry/blot edits on all nine papers", async () => {
  const seen = new Set();
  for (const work of works) {
    const packet = p[work.id];
    if (seen.has(packet.preset)) continue;
    seen.add(packet.preset);
    const v = M.view(C.study(work, packet), packet);
    const src = F.source(v, physical[packet.preset]);
    const field = F.solver(src, F.canvasField(src));
    const t = src.clock.items[2].start + 945;
    const first = await field.read(t);
    const wet = a => a.some((n,i) => n && i%4 !== 3);
    assert.ok(wet(first), work.id);
    assert.equal(await field.read(t), first);
    await field.read(t + 180);
    await field.read(t - 873);
    assert.deepEqual(await field.read(t), first);
    const dry = await field.read(t, F.edit([], "dry", t, src.duration));
    assert.equal(wet(dry), false);
    const blot = await field.read(t, F.edit([], "blot", t, src.duration));
    assert.equal(wet(blot), false);
    assert.equal(dry.some((v,i) => v > blot[i]), true);
    assert.deepEqual(await field.read(t), first);
    const image = new Uint8ClampedArray(first.length);
    F.shade(src, first, image, src.duration);
    assert.equal(image.some((v,i) => i%4 === 3 && v), false);
  }
  assert.equal(seen.size, 9);
  assert.throws(() => F.source(M.view(C.studio(640,288)), null));
});

test("a lighter crossing reaches the paper before a heavier return, without doubling ink", () => {
  const w = works.find(row => row.id === "xu-wei-miscellaneous-flowers-1575");
  const packet = p[w.id], view = M.view(C.study(w, packet), packet);
  for (const full of [true, false]) {
    const src = F.source(view, physical[packet.preset], full);
    const k = 4 * ((full ? 91 : 45) * src.w + (full ? 296 : 148));
    const load = [0, 0], final = full ? [135, 161] : [142, 169];
    const main = src.clock.items[2];
    for (let tick = Math.ceil(main.start/F.DT); tick <= Math.ceil(main.end/F.DT); tick++) {
      const ms = tick * F.DT;
      const input = src.deposit(tick, ms === 4224 ? "blot" : null);
      load[0] += input[k];
      load[1] += input[k+1];
      if (ms === 4224) {
        assert.equal(input[k+3], 2);
        assert.ok(load[1] >= 120 && load[1] < final[1]);
      }
    }
    assert.deepEqual(load, final);
  }
});

test("sidecar is canonical, sealed against a v1 root, ordered and bounded", async () => {
  const root = "f".repeat(64);
  const events = F.edit(F.edit([], "dry", 3011, 6000), "blot", 211, 6000);
  assert.deepEqual(events, [{kind:"blot", at_ms:192}, {kind:"dry", at_ms:3008}]);
  const text = await F.serialize(root, events, 6000);
  const out = execFileSync("python3", ["-IS","-c", `
import sys,json,hashlib
data=json.load(sys.stdin)
assert data.pop("sha256")==hashlib.sha256(json.dumps(data,separators=(",",":")).encode()).hexdigest()
print("ok")`], {input:text, encoding:"utf8"});
  assert.equal(out.trim(), "ok");
  assert.deepEqual(await F.deserialize(text,root,6000),events);
  await assert.rejects(F.deserialize(text,"e".repeat(64),6000));
  await assert.rejects(F.deserialize(text.replace("dry", "blot"),root,6000));
  await assert.rejects(F.deserialize(text,root,3008));
  for (const list of [[events[0],events[0]], events.slice().reverse(), [{kind:"dry",at_ms:65}],
      [{kind:"dry",at_ms:64,note:"private"}], Array(F.LIMIT+1).fill({kind:"dry",at_ms:64})])
    assert.throws(() => F.validate(list, 6000));
});

test("friction is bounded and silent on Ma, a planted turn, a dry break or the pen layer", () => {
  const work = works[0], packet = p[work.id], raw = C.study(work, packet);
  const v = M.view(raw, packet, "press"), clock = C.timeline(v);
  const item = clock.items[2], h = item.stroke.holds[0];
  assert.equal(P.contact(clock.at(item.start+h.centre), 0.2).gain, 0);
  assert.equal(P.contact(clock.at(item.start-10),0.2).gain, 0);
  const points = Array.from({length:item.end-item.start}, (_,i)=>clock.at(item.start+i));
  const moving = points.find(m => P.contact(m, 0.5).gain > 0.2);
  assert.ok(moving);
  assert.equal(P.contact({...moving,stroke:{...moving.stroke,origin:"human_marks"}}, 0).gain,0);
  const lifted = {...moving,stroke:{...moving.stroke,strands:moving.stroke.strands.map(
    line=>line.map(row=>[...row.slice(0,3),0]))}};
  assert.equal(P.contact(lifted,0.1).gain,0);
  const output = water => {
    const make = P.friction(48000,147), a = new Float32Array(128);
    for (let i=0;i<130;i++) make(a,P.contact(moving,water));
    assert.ok(a.every(v=>Number.isFinite(v)&&Math.abs(v)<=0.081));
    assert.ok(a.some(v=>v!==0));
    return a;
  };
  assert.deepEqual(output(0), output(0));
  assert.notDeepEqual(output(0),output(1));
});
