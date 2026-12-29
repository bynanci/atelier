// A playback score is a view of the chronicle. It has no seal and is never
// serialized. The three groups below are the hairs of three simulated brushes.
"use strict";
const AtelierMotion = (() => {
  const GROUPS = [
    ["ghost", 1, 4],
    ["broad", 4, 13],
    ["fine", 14, 19],
  ];

  function matches(header, strokes, packet) {
    if (!packet?.motion || header.edition !== 0 || packet.seed !== header.surface.seed) return false;
    // An imported log may name a known work but contain a different gesture.
    // Never apply the gallery clock just because the filename or id matches.
    return GROUPS.every(([name, from, to]) => {
      const path = packet.motion[name];
      return (
        path?.length === strokes[from].samples.length &&
        path.every(
          ([t, p, lift, hold], i) =>
            Number.isSafeInteger(t) &&
            (i ? t > path[i - 1][0] : t === 0) &&
            p >= 0 &&
            p <= 255 &&
            lift >= 0 &&
            lift <= 255 &&
            hold >= 0,
        ) &&
        strokes.slice(from, to).every((s, i) => {
          const line = packet[name][i];
          return s.samples.every(
            ([x, y, , a], j) => line[j * 3] === x && line[j * 3 + 1] === y && line[j * 3 + 2] === a,
          );
        })
      );
    });
  }

  // Imported editions need no lookup or added file fields. Recover travel
  // from the given geometry, retaining the original dry gaps in every hair.
  function estimate(rows) {
    let time = 0;
    return rows.map(([x, y, , coverage], i) => {
      const a = rows[i - 1],
        b = rows[i + 1];
      const distance = a ? Math.hypot(x - a[0], y - a[1]) : 0;
      const next = b ? Math.hypot(b[0] - x, b[1] - y) : 0;
      const turn =
        distance && next
          ? Math.acos(
              Math.max(
                -1,
                Math.min(1, ((x - a[0]) * (b[0] - x) + (y - a[1]) * (b[1] - y)) / (distance * next)),
              ),
            )
          : 0;
      const dwell = Math.round(38 * turn);
      if (i) time += 8 + Math.round(3 * distance) + dwell;
      return [time, coverage, Math.round(255 * Math.min(1, i / 3, (rows.length - 1 - i) / 4)), dwell];
    });
  }

  function gesture(lines, motion) {
    const middle = lines[Math.floor(lines.length / 2)];
    const centre = middle.samples.map((row, i) => {
      let x = 0,
        y = 0,
        load = 0,
        peak = 0;
      for (const line of lines) {
        const [px, py, , a] = line.samples[i];
        x += px * a;
        y += py * a;
        load += a;
        peak = Math.max(peak, a);
      }
      return [load ? x / load : row[0], load ? y / load : row[1], 0, peak, 0, 0];
    });
    motion ??= estimate(centre);
    const down = centre.map((_, i) => i > 0 && lines.some((s) => s.samples[i - 1][3] && s.samples[i][3]));
    const first = down.indexOf(true),
      last = down.lastIndexOf(true);
    let time = 0;
    // Ease into and out of actual contact. Some dry studies have a long
    // invisible approach or tail. Spend the time on the paper instead.
    const span = Math.max(1, last - first + 1);
    const ease = (distance) => Math.max(0, 1 - distance / Math.min(6, span / 3)) ** 2;
    for (let i = 1; i < motion.length; i++) {
      const dt = motion[i][0] - motion[i - 1][0];
      const contact = first >= 0 && i >= first && i <= last;
      const landing = contact ? 67 * ease(i - first) + 73 * ease(last - i) : 0;
      time += Math.max(1, Math.round((contact ? dt : Math.min(6, dt)) + landing));
      centre[i][2] = time;
    }
    // A shared clock keeps the pressure cone intact. Lag and split are
    // already encoded in each bristle's coordinates and contact coverage.
    const strands = lines.map((s) => s.samples.map(([x, y, , a], i) => [x, y, centre[i][2], a]));
    return { ...middle, samples: centre, strands, motion };
  }

  // Spend part of the existing dwell on a planted tip. Do not put a
  // synthetic stop at a dry break, an approach or an unmarked departure.
  function turns(s) {
    const { motion, samples } = s;
    const spans = [];
    const duration = samples.at(-1)[2];
    for (let i = 2; i < samples.length - 2; i++) {
      const dwell = motion[i][3];
      if (dwell < 24 || motion[i][1] < 60 || !s.strands.some(line =>
        line[i - 1][3] && line[i][3] && line[i + 1][3])) continue;
      const centre = samples[i][2];
      const reach = Math.min(135, centre, duration - centre);
      if (reach < 70) continue;
      spans.push({ centre, reach, dwell });
    }
    const planted = [];
    for (const turn of spans.sort((a, b) => b.dwell - a.dwell)) {
      if (planted.length >= 3) break;
      if (planted.some(s => Math.abs(s.centre - turn.centre) <= s.reach + turn.reach)) continue;
      const budget = spans.filter(s => Math.abs(s.centre - turn.centre) < turn.reach)
        .reduce((sum, s) => sum + s.dwell, 0);
      const half = Math.min(Math.floor(turn.reach * 0.33), Math.round(budget * 0.42));
      planted.push({ ...turn, half });
    }
    return planted.sort((a, b) => a.centre - b.centre);
  }

  function travel(elapsed, planted) {
    for (const { centre, reach, half } of planted) {
      const d = Math.abs(elapsed - centre);
      if (d >= reach) continue;
      if (d <= half) return centre;
      // Cubic Hermite. At the shoulder the slope is one, at the hold zero.
      const u = (d - half) / (reach - half);
      return centre + Math.sign(elapsed - centre) * u * u * ((2 - u) * reach + (1 - u) * half);
    }
    return elapsed;
  }

  function view(log, packet, variant = "natural") {
    const { header, strokes: source } = log;
    if (header.track === "studio") return { header, strokes: source, source: log };
    const known = matches(header, source, packet);
    const strokes = [];
    // Redistribute only these four simulated waits. Give the light search
    // pass a shorter breath and let the wash settle before the last marks.
    const indices = [1, 4, 13, 14];
    const budget = indices.reduce((ms, i) => ms + source[i].pause_before_ms, 0);
    const waits = new Map();
    if (variant === "phrase" && budget) {
      const wet = 1 - header.surface.dry / 255;
      const weights = [0.8, 0.54, 1.22, 1 + wet * 1.15];
      const total = weights.reduce((a, b) => a + b);
      let used = 0;
      for (const [i, key] of indices.entries()) {
        const gap = i === 3 ? budget - used : 2 * Math.floor(budget * weights[i] / total / 2);
        waits.set(key, gap);
        used += gap;
      }
    }
    let time = 0;
    function add(s, from, to) {
      const gap = waits.get(from) ?? source[from].pause_before_ms;
      if (variant === "press" && s.strands) {
        const holds = turns(s);
        s = { ...s, holds, travelAt: elapsed => travel(elapsed, holds) };
      }
      time += gap;
      strokes.push({ ...s, first: from, last: to - 1, t_ms: time, pause_before_ms: gap });
      time += s.samples.at(-1)[2];
    }
    add(source[0], 0, 1);
    for (const [name, from, to] of GROUPS) {
      if (from === 14) {
        // Give the wash time to wick into the paper. It has only two
        // coordinates in the archival sweep, independent of the support.
        const wash = source[13];
        const ms = 960 + 2 * (255 - header.surface.dry);
        add({ ...wash, samples: wash.samples.map((s, i) => [s[0], s[1], i * ms, ...s.slice(3)]) }, 13, 14);
      }
      add(gesture(source.slice(from, to), known ? packet.motion[name] : null), from, to);
    }
    for (let i = 19; i < source.length; i++) add(source[i], i, i + 1);
    return { header, strokes, source: log };
  }

  // The visible tip is only a partial edge. Do not add points to the source
  // or interpolate through a lift, a pen-up pause or coincident time samples.
  function tip(m) {
    const rows = m.stroke.samples;
    let i = m.visible - 1;
    if (i < 0) return null;
    const hand = m.stroke.origin === "human_marks";
    if (!hand && !rows[i][3]) return null;
    const a = rows[i],
      b = rows[i + 1];
    if (!b || !m.blend || (!hand && !b[3])) return a;
    return [a[0] + (b[0] - a[0]) * m.blend, a[1] + (b[1] - a[1]) * m.blend, m.elapsed];
  }
  // Keep the same place within a pass when opening its constituent records.
  // Inter-pass waits retain their own progress. Hand strokes map one-to-one.
  function remap(moment, from, to) {
    if (from.items.length === to.items.length) {
      const { index, pause } = moment;
      if (pause?.wait) {
        const gap = to.items[pause.index];
        return { time: gap.start - gap.wait * (pause.start - moment.time) / pause.wait, index };
      }
      return { time: to.items[index].start + moment.elapsed, index };
    }
    const grouped = moment.stroke.first !== undefined;
    const passes = grouped ? from : to,
      records = grouped ? to : from;
    const pass = grouped ? moment : passes.items.find((e) => e.stroke.last >= moment.index);
    const { first, last } = pass.stroke;
    const start = records.items[first].start,
      end = records.items[last].end;
    const sourceEnd = grouped ? pass.end : end;
    const targetEnd = grouped ? end : pass.end;
    const index = grouped ? last : pass.index;
    if (moment.time > sourceEnd && moment.pause) {
      const waited = (moment.time - sourceEnd) / moment.pause.wait;
      return { time: targetEnd + waited * to.items[index + 1].wait, index };
    }
    const sourceStart = grouped ? pass.start : start;
    const targetStart = grouped ? start : pass.start;
    const span = sourceEnd - sourceStart;
    const progress = span ? (moment.time - sourceStart) / span : 1;
    return { time: targetStart + progress * (targetEnd - targetStart), index };
  }
  return { view, tip, remap };
})();
if (typeof module !== "undefined" && module.exports) module.exports = AtelierMotion;
