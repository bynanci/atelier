// Shared by the offline demo and the independent browser measurements.
// A contact segment needs two non-zero endpoints on the SAME bristle.
"use strict";
const AtelierContact = (() => {
  function trace(stroke) {
    const { samples, strands, motion } = stroke;
    const points = samples.map(([x, y, t], i) => {
      const a = samples[i - 1] || samples[0];
      const hairs = strands.filter(line => i && line[i - 1][3] && line[i][3]).length;
      const distance = Math.hypot(x - a[0], y - a[1]);
      const dt = t - a[2];
      const [, pressure, taper, dwell] = motion[i];
      return { x, y, t, i, pressure, taper, dwell, hairs, dt, distance, speed: dt ? 1000 * distance / dt : 0 };
    });
    const wet = points.filter(p => p.hairs);
    if (!wet.length) throw Error("Expected a study with bristle contact");
    const turn = wet.reduce((a, b) => b.dwell > a.dwell ? b : a);
    const speeds = wet.map(p => p.speed).sort((a, b) => a - b);
    const n = speeds.length;
    const median = (speeds[Math.floor((n - 1) / 2)] + speeds[Math.floor(n / 2)]) / 2;
    return {
      points, turn, first: points[wet[0].i - 1], last: wet.at(-1),
      peak: Math.max(...points.map(p => p.pressure)), median, duration: points.at(-1).t,
    };
  }

  function paper() {
    const c = document.createElement("canvas");
    c.width = 640;
    c.height = 288;
    return c.getContext("2d", { willReadFrequently: true });
  }

  // The threshold is a contrast probe, not a perceptual pass/fail gate.
  function delta(a, b) {
    let n4 = 0, n8 = 0, n16 = 0, max = 0;
    for (let i = 0; i < a.length; i += 4) {
      const d = Math.max(
        Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2]),
      );
      n4 += d >= 4;
      n8 += d >= 8;
      n16 += d >= 16;
      max = Math.max(d, max);
    }
    return { n4, n8, n16, max };
  }

  function study(work) {
    const packet = AtelierStudies[work.id];
    const raw = AtelierChronicle.study(work, packet);
    const view = AtelierMotion.view(raw, packet);
    return { raw, view, packet, clock: AtelierChronicle.timeline(view) };
  }

  return { trace, paper, delta, study };
})();
