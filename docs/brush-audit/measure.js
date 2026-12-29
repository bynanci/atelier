// Executed only by run.py on the pinned, public, offline v3.0.0 build.
"use strict";
const AtelierExperiment = (() => {
  const { study, trace, paper, delta } = AtelierContact;
  const C = AtelierChronicle;
  const digits = v => +v.toFixed(5);

  async function measure(work) {
    const { raw, view, clock, packet } = study(work);
    const data = await C.serialize(raw);
    if (raw.strokes.length !== 19 || clock.items.map(m => m.wait).join() !== "0,680,920,1200,1150")
      throw Error("Different record count or default waits for " + work.id);
    const ctx = paper();
    const draw = AtelierReplay.renderer(view);
    const read = m => {
      draw(ctx, m);
      return ctx.getImageData(0, 0, 640, 288).data;
    };
    const rows = [];
    for (const i of [1, 2, 4]) {
      const { stroke, start, end } = clock.items[i];
      const { points, first, last, turn, peak, median } = trace(stroke);
      // Compare only neighbours in the same uninterrupted contact. The
      // coverage-weighted centre can move when a bristle dries up.
      const gaps = points.slice(first.i + 1, last.i + 1).filter(p => !p.hairs);
      const ratios = [];
      for (const b of points.slice(1)) {
        const a = points[b.i - 1];
        if (a.hairs && b.hairs && a.speed && b.speed)
          ratios.push(Math.max(a.speed, b.speed) / Math.min(a.speed, b.speed));
      }
      const pixels = t => read(clock.at(t, i));
      const a = pixels(start), b = pixels(start + 120), c = pixels(end - 120), d = pixels(end);
      const row = {
        work: work.id, medium: packet.preset, stage: i, duration_ms: clock.duration,
        start_ms: start, end_ms: end, contact_in_ms: first.t, contact_out_ms: last.t,
        p0: points[0].pressure, p_first: first.pressure, p_peak: peak,
        p_last: last.pressure, p_end: points.at(-1).pressure, tail_alpha: stroke.samples[last.i][3],
        turn_ms: turn.t, dwell_ms: turn.dwell, interval_ms: turn.dt,
        interval_px: digits(turn.distance), relative_speed: digits(turn.speed / median),
        gap_ms: gaps.reduce((sum, p) => sum + p.dt, 0),
        adjacent: ratios.length, jump2: ratios.filter(r => r >= 2).length,
        intro8: delta(a, b).n8, outro8: delta(c, d).n8, whole8: delta(a, d).n8,
        tail_max: delta(c, d).max,
      };
      for (const fps of [30, 60]) {
        const plan = AtelierRecorder.schedule(clock, { fps });
        const deposits = AtelierInk.deposits(AtelierReplay.packet(view), stroke);
        const prior = new Uint8Array(640 * 288);
        let previous = a;
        const tally = { n: 0, rgb4: 0, rgb8: 0, rgb16: 0, raw8: 0, unchanged: 0 };
        for (let j = 1; j < plan.count; j++) {
          const m = plan.at(j);
          if (m.time < start || m.time >= end) continue;
          const current = read(m);
          const changes = delta(previous, current);
          deposits.advance(m.elapsed);
          let ink = 0;
          for (let k = 0; k < prior.length; k++) ink += deposits.raw[k] - prior[k] >= 8;
          prior.set(deposits.raw);
          tally.n++;
          tally.rgb4 += changes.n4 >= 6;
          tally.rgb8 += changes.n8 >= 6;
          tally.rgb16 += changes.n16 >= 6;
          tally.raw8 += ink >= 6;
          tally.unchanged += !changes.max;
          previous = current;
        }
        for (const [key, v] of Object.entries(tally)) row[key + "_" + fps] = v;
      }
      rows.push(row);
    }
    const still = paper();
    AtelierBrush.compose(still, AtelierBrush.layers(packet), 4);
    for (const fps of [30, 60]) {
      const plan = AtelierRecorder.schedule(clock, { fps });
      if (delta(still.getImageData(0, 0, 640, 288).data, read(plan.at(plan.count - 1))).max)
        throw Error("Different final image for " + work.id);
    }
    for (const t of [clock.duration - 55, clock.items[2].start + 89, clock.items[4].start + 123,
                     1280, clock.items[2].end - 52, clock.items[3].end - 130, clock.duration]) {
      const m = clock.at(t), reused = read(m);
      AtelierReplay.renderer(view)(still, m);
      if (delta(reused, still.getImageData(0, 0, 640, 288).data).max)
        throw Error("Seek mismatch for " + work.id + " at " + t);
    }
    if (data !== await C.serialize(raw) || data !== await C.serialize(await C.deserialize(data)))
      throw Error("Changed JSONL for " + work.id);
    return rows;
  }

  // Compare consecutive pre-encoder canvases using rounded BT.601 luma.
  // Third field is the sum of absolute changes. Keep all source timestamps.
  function reference(work, fps) {
    const { view, clock } = study(work);
    const plan = AtelierRecorder.schedule(clock, { fps });
    const job = AtelierRecorder.movieFrames(view, null, plan, true, false);
    const stats = [];
    let prior = null, previous = null;
    for (let j = 0; j < plan.count; j++) {
      const m = plan.at(j);
      let change = 0;
      if (m.index !== prior?.index || m.elapsed !== prior.elapsed) {
        const pixels = job.render(j).getContext("2d").getImageData(0, 0, 640, 288).data;
        const y = new Uint8Array(640 * 288);
        for (let i = 0; i < y.length; i++) {
          const k = 4 * i;
          y[i] = Math.round(0.299 * pixels[k] + 0.587 * pixels[k + 1] + 0.114 * pixels[k + 2]);
          if (previous) change += Math.abs(y[i] - previous[i]);
        }
        previous = y;
        prior = m;
      }
      stats.push([m.stage, m.time, change]);
    }
    return { id: work.id, fps, stats, count: plan.count, stages: clock.items.map(e => [e.start, e.end]) };
  }

  // Count actual stamp calls for fictional, explicit stroke requests. Other visual elements
  // are not stamps. Observe the generated draft only, then restore the canvas method.
  async function language(texts) {
    const rows = [];
    for (const text of texts) {
      const model = AtelierReading.compose(text, ATELIER_CANON, ATELIER_NOTES);
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d", { alpha: false, willReadFrequently: true });
      const original = ctx.drawImage, stamps = [];
      ctx.drawImage = function (image, ...args) {
        if (image.width === 640 && image.height === 128)
          stamps.push({ image, length: args[2], width: args[3] });
        return Reflect.apply(original, this, [image, ...args]);
      };
      try {
        AtelierPrint.draw(canvas, model, 0, 600);
      } finally {
        delete ctx.drawImage;
      }
      const ids = [];
      for (const { image } of stamps) {
        const data = image.getContext("2d").getImageData(0, 0, 640, 128).data;
        const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
        ids.push(Array.from(digest, b => b.toString(16).padStart(2, "0")).join("").slice(0, 16));
      }
      rows.push({ text, parts: model.marks.map(m => m.kind + (m.strokes || "")).join(" "),
        stamps: stamps.length, lengths: stamps.map(s => digits(s.length)).join(" "),
        widths: stamps.map(s => digits(s.width)).join(" "), stamp_ids: ids.join(" ") });
    }
    return rows;
  }

  return { measure, language, reference };
})();
