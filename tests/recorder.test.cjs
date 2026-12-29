"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const R = require("../gallery/recorder.js");
const C = require("../gallery/chronicle.js");
const M = require("../gallery/motion.js");
const packets = require("../gallery/study-data.js");
const works = require("../skills/atelier/references/canon.json");
const { createHash } = require("node:crypto");
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");

const tick = () => new Promise((resolve) => setImmediate(resolve));

test("movies sample the moving brush at 30 fps by default, including entry, turns and release", () => {
  for (const work of works) {
    const p = packets[work.id],
      raw = C.study(work, p);
    const view = M.view(raw, p),
      clock = C.timeline(view);
    const normal = R.schedule(clock);
    assert.equal(normal.fps, 30);
    assert.equal(R.schedule(C.timeline(raw), { every: 1 }).fps, 12);
    assert.equal(normal.count, Math.ceil(clock.duration * 0.03) + 1);
    const fast = R.schedule(clock, { fps: 60, speed: 2 });
    assert.equal(fast.count, normal.count);
    assert.equal(normal.at(0).time, 0);
    assert.equal(normal.at(normal.count - 1).time, clock.duration);
    assert.equal(normal.at(normal.count - 1).fraction, 1);
    const parts = [0, 0, 0];
    for (let i = 0; i < normal.count; i++) {
      const m = normal.at(i);
      assert.equal(m.time, fast.at(i).time);
      if (m.pause) {
        assert.equal(m.blend, 0);
        assert.equal(m.fraction, 1);
      } else if (m.stage === 2 && m.blend) {
        parts[Math.min(2, Math.floor(3 * m.fraction))]++;
      }
    }
    assert.ok(
      parts.every((n) => n > 4),
      work.id,
    );
    assert.ok(R.schedule(C.timeline(view, 0)).count < normal.count);
    assert.equal(R.schedule(clock, { fps: 60 }).count, Math.ceil(clock.duration * 0.06) + 1);
    for (const every of [1, 2, 5, 10]) {
      const step = R.schedule(C.timeline(raw, 0), { every, fps: 12 });
      assert.equal(step.count, Math.ceil(19 / every));
      assert.equal(step.at(step.count - 1).index, 18);
    }
  }
});

test("a sparse pen follows its own sample times, including zero pressure and stationary holds", () => {
  const raw = C.appendMarks(C.studio(180, 90), [
    {
      colour: "#291611",
      startMs: 10,
      samples: [
        [0, 24, 0, 0, 0, 0],
        [120, 24, 1000, 651, 8, 0],
        [120, 24, 1330, 0, 0, 0],
      ],
    },
    { colour: "#291611", startMs: 2010, samples: [[130, 60, 0, 600, 0, 0]] },
  ]);
  const plan = R.schedule(C.timeline(M.view(raw)));
  assert.equal(plan.count, 61);
  assert.deepEqual(M.tip(plan.at(15)), [60, 24, 500]);
  assert.deepEqual(M.tip(plan.at(33)), [120, 24, 1100]);
  assert.equal(plan.at(50).pause.index, 1);
  assert.equal(plan.at(60).index, 1);
});

function codec({ encodeError = false, callbackError = false } = {}) {
  const stats = { frames: 0, closed: 0, peak: 0, times: [], encodersClosed: 0 };
  class VideoFrame {
    constructor(_, meta) {
      stats.frames++;
      stats.times.push([meta.timestamp, meta.duration]);
    }
    close() {
      assert.equal(this.closed, undefined);
      this.closed = true;
      stats.closed++;
    }
  }
  class VideoEncoder extends EventTarget {
    constructor(callbacks) {
      super();
      this.state = "unconfigured";
      this.cb = callbacks;
      this.encodeQueueSize = 0;
    }
    configure() {
      this.state = "configured";
    }
    encode(f) {
      assert.equal(f.closed, undefined);
      if (encodeError) throw Error("encode error");
      const id = stats.frames;
      stats.peak = Math.max(stats.peak, ++this.encodeQueueSize);
      setImmediate(() => {
        this.encodeQueueSize--;
        if (this.state === "closed") return;
        if (callbackError) this.cb.error(Error("output error"));
        else this.cb.output({ id }, {});
        this.dispatchEvent(new Event("dequeue"));
      });
    }
    async flush() {
      while (this.encodeQueueSize) await tick();
    }
    close() {
      assert.notEqual(this.state, "closed");
      this.state = "closed";
      stats.encodersClosed++;
    }
  }
  return { VideoFrame, VideoEncoder, stats };
}
const opts = { count: 1000, fps: 24, config: {}, render: () => null, write: () => {} };

test("1000 frames close exactly once under encoder and slow writer backpressure", async () => {
  const runtime = codec();
  const s = runtime.stats;
  let written = 0;
  await R.encodeFrames({
    ...opts,
    runtime,
    write: async ({ id }) => {
      assert.equal(id, ++written);
      await tick();
    },
  });
  assert.equal(s.peak, 4);
  assert.equal(written, 1000);
  assert.equal(s.frames, 1000);
  assert.equal(s.frames, s.closed);
  assert.equal(s.encodersClosed, 1);
  s.times.forEach(([t, d], i) => {
    assert.equal(t, Math.round((i * 1e6) / 24));
    assert.equal(t + d, Math.round(((i + 1) * 1e6) / 24));
  });
});

test(
  "cancellation and synchronous, encoder callback and muxer failures release frames",
  { timeout: 5000 },
  async () => {
    for (const failure of ["encodeError", "callbackError", "write", "cancel"]) {
      const runtime = codec({ [failure]: true }),
        ac = new AbortController();
      const promise = R.encodeFrames({
        ...opts,
        runtime,
        signal: ac.signal,
        write: async () => {
          if (failure === "write") throw Error("Disk full");
        },
      });
      if (failure === "cancel") ac.abort();
      await assert.rejects(promise);
      assert.equal(runtime.stats.frames, runtime.stats.closed);
      assert.equal(runtime.stats.encodersClosed, 1);
    }
  },
);

test("stepped frames honor Ma, include the final partial group and use the same source clock", () => {
  const log = C.appendMarks(
    C.studio(300, 200),
    [0, 1100, 1200, 2300, 2400].map((startMs) => ({
      startMs,
      colour: "#101010",
      samples: [
        [1, 2, 0, 300, 0, 0],
        [1, 3, 50, 440, 0, 0],
        [2, 3, 100, 400, 0, 0],
      ],
    })),
  );
  const clock = C.timeline(log);
  const framePlan = (ma, every) => R.schedule(C.timeline(log, ma), { every, fps: 10 });
  assert.equal(framePlan(1, 1).count, 25);
  assert.equal(framePlan(2, 1).count, 45);
  const plan = framePlan(0, 2);
  assert.deepEqual(
    Array.from({ length: plan.count }, (_, i) => plan.at(i).index),
    [1, 3, 4],
  );
  const timed = framePlan(1, 0);
  assert.equal(timed.at(timed.count - 1).time, clock.duration);
  assert.equal(timed.at(2).pause.index, 1);
  assert.throws(() => R.schedule(clock, { fps: 0 }));
  assert.throws(() => R.schedule({ ...clock, duration: 1e12 }, { every: 0 }));
  assert.equal(log.strokes[1].pause_before_ms, 1000);
});

test("vetted offline muxer and MPL source notice stay intact", () => {
  const vendor = readFileSync(resolve(__dirname, "../gallery/vendor/mediabunny.min.js"));
  assert.equal(
    createHash("sha256").update(vendor).digest("hex"),
    "5a102e97d19c7d9be9c3ba6f7b148cbce927f3041609eee95f8712a95ceeb84f",
  );
  assert.match(vendor.toString(), /MPL-2.0/);
  assert.doesNotMatch(vendor.toString(), /\b(fetch|WebSocket|XMLHttpRequest|sendBeacon|eval)\s*\(/);
});

test("deferred encoder output cannot build an unbounded flush batch", { timeout: 5000 }, async () => {
  const runtime = codec();
  let pending = 0,
    peak = 0,
    flushed = 0;
  const packets = [];
  class DeferredEncoder extends runtime.VideoEncoder {
    encode() {
      packets.push({ id: runtime.stats.frames });
      peak = Math.max(peak, ++pending);
    }
    async flush() {
      flushed++;
      for (const chunk of packets.splice(0)) this.cb.output(chunk, {});
    }
  }
  runtime.VideoEncoder = DeferredEncoder;
  await R.encodeFrames({
    ...opts,
    runtime,
    async write() {
      await tick();
      pending--;
    },
  });
  assert.ok(flushed > 1);
  assert.ok(peak <= 16);
  assert.equal(pending, 0);
  assert.equal(runtime.stats.closed, 1000);
});

test("a grouped step holds the preceding stroke across an early or interior pause", () => {
  const log = C.appendMarks(
    C.studio(400, 200),
    [0, 10100, 10200, 10300, 11600, 11700].map((startMs, i) => ({
      startMs,
      colour: "#342F47",
      samples: [
        [i, 1, 0, 500, 0, 0],
        [i + 1, 2, 100, 160, 0, 0],
      ],
    })),
  );
  for (const every of [1, 2, 5, 10]) {
    const plan = R.schedule(C.timeline(log), { fps: 10, every });
    assert.equal(plan.count, 112 + Math.ceil(6 / every));
    const held = Array.from({ length: plan.count }, (_, i) => plan.at(i).index);
    assert.ok(held.slice(0, 100).every((i) => i === 0));
    assert.equal(held.filter((i) => i === 3).length, 12 + (4 % every === 0 ? 1 : 0));
    assert.equal(held.at(-1), 5);
    assert.equal(R.schedule(C.timeline(log, 0), { fps: 10, every }).count, Math.ceil(6 / every));
    assert.equal(R.schedule(C.timeline(log, 2), { fps: 10, every, speed: 2 }).count, plan.count);
  }
});
