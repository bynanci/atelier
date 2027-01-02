/** Landscape, weather, architectural, and sound-ribbon scene painters for paint.ts. */
import { legacyMix as mix } from "../core/engine.js";
import type { Mark } from "./meaning.js";
import { H, TAU, W, clamp, contour, type PaintKit } from "./paint-paper.js";

const pi = Math.PI;
const normalise = (str: string) => str.toLowerCase();

export function paintMountain(kit: PaintKit, m: Mark) {
  const { ctx, rand, paper, ink, dark, counts, fill, line, sweep, flavour } = kit;
  const centre = (m.y ?? (counts.sea ? 510 : 590)) + m.ordinal! * 70;
  const base = flavour(m, dark ? "#52758e" : "#1b4260");
  const number = m.scale < 1 ? 2 : 4;
  for (let k = 0; k < number; k++) {
    const z = k / (number - 1),
      face = m.left ? -1 : m.right ? 1 : k % 2 ? -1 : 1;
    const peak = m.x ?? (face === 1 ? rand(700, 970) : rand(30, 360));
    const h = rand(230, 380) * m.scale;
    const bottom = centre + z * 275 + rand(-30, 30);
    const edge = contour(rand, 10, 0, 1024, h * 0.33, 0.63);
    const colour = mix(paper, mix(base, ink, z * 0.68), 0.34 + 0.65 * z);
    for (let i = 0; i <= 1024; i++) {
      const d = Math.abs(i - peak);
      edge[i] += bottom - h * (0.88 * Math.exp(-d / 360) + 0.085 * Math.cos(d / 99));
    }
    ctx.beginPath();
    ctx.moveTo(-2, H + 3);
    for (let i = 0; i <= 1024; i++) ctx.lineTo(i - 1, edge[i]);
    ctx.lineTo(W + 4, H + 5);
    ctx.closePath();
    fill(colour);
    ctx.save();
    ctx.clip();
    for (let j = 0; j < 85; j++) {
      const x = rand(0, 1000),
        y = edge[x | 0] + rand(0, 155);
      const angle = x > peak ? 0.96 : 2.12;
      sweep(
        x,
        y,
        rand(28, 185),
        rand(4, 55),
        rand() < 0.65 ? base : paper,
        rand(0.02, 0.13),
        angle + rand(-0.34, 0.34),
      );
    }
    for (let j = 0; j < 1150; j++) {
      const x = rand(0, 1000),
        y = edge[x | 0] + rand(0, 290);
      const dir = x > peak ? 1 : -1,
        length = rand(0.8, 20);
      line(
        x,
        y,
        x + dir * length * rand(0.4, 0.9),
        y + length,
        rand() < 0.42 ? paper : ink,
        rand(0.4, 1.6),
        rand(0.05, 0.25),
      );
    }
    ctx.restore();
    if (k > 0) {
      // Bitten dry edge with very small vertical comb marks.
      for (let j = 0; j < 720; j++) {
        const x = rand(0, 1000) | 0;
        line(
          x,
          edge[x] + 3,
          x + rand(-1.8, 1.8),
          edge[x] - rand() ** 4 * (5 + k * 2),
          colour,
          rand(0.3, 1.9),
          rand(0.5, 0.9),
        );
      }
    }
    if (k < number - 1) {
      for (let j = 0; j < 6; j++)
        sweep(
          rand(0, 1000),
          bottom + rand(-56, 16),
          rand(200, 650),
          rand(6, 36),
          paper,
          rand(0.1, 0.29),
          rand(-0.07, 0.07),
        );
    }
  }
}

export function paintSea(kit: PaintKit, m: Mark) {
  const { ctx, rand, paper, ink, accent, stone, dark, marks, counts, fill, line, box, sweep, flavour } = kit;
  const y0 = Math.min(
    995,
    ((m.high ? H - m.y! : m.y) ?? (counts.mountain ? 692 : counts.stairs ? 552 : counts.whale ? 751 : 500)) +
      42 * m.ordinal!,
  );
  const water = flavour(m, dark ? "#304e69" : "#305674");
  const boundary = contour(rand, 0, rand(-8, 8), 256, (m.up || m.down) && !m.depth ? 65 : 8);
  if (m.resonant) for (let i = 0; i < boundary.length; i++) boundary[i] += Math.sin(i / 23) * 15;
  ctx.save();
  if (m.upside || m.high) {
    ctx.translate(0, H);
    ctx.scale(1, -1);
  }
  ctx.beginPath();
  ctx.moveTo(-3, H);
  for (let i = 0; i <= 256; i++) ctx.lineTo(4 * i - 2, y0 + boundary[i]);
  ctx.lineTo(W + 1, H + 1);
  ctx.closePath();
  fill(mix(water, paper, 0.21), 0.99);
  ctx.clip();
  const grad = ctx.createLinearGradient(0, y0, 0, H);
  grad.addColorStop(0, mix(water, paper, 0.38));
  grad.addColorStop(0.53, water);
  grad.addColorStop(1, mix(water, ink, 0.66));
  box(0, y0 - 120, W, H, grad, 0.9);
  const along = dark ? mix(paper, stone, 0.76) : paper;
  for (let i = 0; i < 115; i++) {
    const y = rand(y0 - 20, H),
      x = rand(0, 1000);
    const z = (y - y0) / (H - y0);
    sweep(
      x,
      y,
      rand(20, 235),
      rand(0.8, 9 + Math.max(z, 0) * 8),
      i % 3 === 0 ? along : ink,
      rand(0.034, 0.29),
      rand(-0.052, 0.052),
    );
  }
  const glint = (m.x ?? 625) + rand(-80, 80);
  for (let i = 0; i < 1740; i++) {
    const y = rand(y0 - 12, H),
      z = clamp((y - y0) / (H - y0), 0, 1);
    const lit = i % 5 === 0,
      x = lit ? glint + rand(-200, 200) * rand() : rand(0, W);
    const w = rand(2, 28) * (z + 0.36),
      band = lit ? along : rand() < 0.4 ? ink : paper;
    line(
      x,
      y,
      x + w,
      y + rand(-0.8, 1.8),
      band,
      rand(0.4, 2.4) * (z + 0.42),
      lit ? rand(0.2, 0.88) : rand(0.07, 0.38),
    );
  }
  const reflected = marks.find((q) => ["moon", "sun", "light"].includes(q.kind));
  if (reflected) {
    const glimmer = flavour(reflected, accent);
    for (let j = 0; j < 50; j++) {
      const y = rand(y0 + 4, H),
        x = glint + rand(-87, 87);
      sweep(x, y, rand(3, 27), rand(0.7, 3.8), glimmer, rand(0.18, 0.81), rand(-0.07, 0.07));
    }
  }
  ctx.restore();
}

export function paintForest(kit: PaintKit, m: Mark) {
  const { rand, paper, ink, poly, sweep, flavour } = kit;
  const col = flavour(m, ink);
  const count = /森林|樹林|woods|forest|trees|竹林/.test(normalise(m.raw)) ? 44 : m.count;
  const origin = m.high ? 594 : m.low ? 1020 : 864;
  function branch(x: number, y: number, a: number, len: number, width: number, depth: number, tint: string) {
    const X = x + Math.cos(a) * len,
      Y = y + Math.sin(a) * len,
      mx = (x + X) / 2 + rand(-6, 6),
      my = (y + Y) / 2;
    poly(
      [
        [x - width, y],
        [mx - width * 0.72, my],
        [X - width * 0.38, Y],
        [X + width * 0.45, Y],
        [mx + width * 0.64, my],
        [x + width, y],
      ],
      tint,
      0.95,
    );
    if (depth > 0) {
      branch(X, Y, a + rand(-0.28, 0.28), len * rand(0.57, 0.89), width * 0.61, depth - 1, tint);
      branch(
        mx,
        my,
        a + rand(0.38, 0.98) * (rand() < 0.5 ? -1 : 1),
        len * rand(0.55, 0.9),
        width * 0.58,
        depth - 1,
        tint,
      );
    } else {
      for (let j = 0; j < 6; j++)
        sweep(
          X + rand(-13, 13),
          Y + rand(-12, 12),
          rand(3, 22),
          rand(1, 5),
          tint,
          rand(0.43, 0.9),
          a + rand(-0.7, 0.7),
        );
    }
  }
  for (let j = 0; j < count; j++) {
    const distance = count <= 3 ? 1 : (j + 1) / count;
    const x = (m.x ?? (count === 1 ? 393 : 500)) + (count > 3 ? rand(-540, 540) : j * 180);
    const y = origin + (distance - 1) * 298 + rand(-47, 42);
    const tint = mix(paper, col, 0.22 + distance * 0.78);
    branch(
      x,
      y,
      -pi / 2 + rand(-0.19, 0.19),
      rand(120, 190) * m.scale * (0.7 + distance * 0.62),
      rand(3.6, 9.5) * (distance + 0.2),
      count > 3 ? 3 : 5,
      tint,
    );
    sweep(x, y + 10, rand(55, 216), rand(2, 15), tint, 0.6, -0.1);
    if (j % 6 === 0 && count > 5) sweep(x, y, rand(260, 680), rand(40, 99), paper, 0.55, rand(-0.09, 0.08));
  }
}

export function paintSkyAndWeather(kit: PaintKit, m: Mark) {
  const { ctx, rand, paper, accent, stone, quiet, stroke, line, oval, sweep, pool, flavour } = kit;
  const c = flavour(m, stone),
    x = m.x ?? rand(257, 738),
    y = m.y ?? rand(251, 702);
  if (m.kind === "mist") {
    pool(x, y, 405 * m.scale, 196 * m.scale, c, 0.35, 22);
    for (let j = 0; j < 8; j++) {
      const X = rand(-50, W + 100),
        Y = y + rand(-218, 175);
      pool(X, Y, rand(45, 236), rand(19, 90), rand() < 0.3 ? paper : c, rand(0.13, 0.44));
    }
  }
  if (m.kind === "snow" && m.settled) {
    // The light of lying snow interrupts a darker edge. No falling strokes.
    const bank = m.y ?? 762;
    sweep(x, bank + 34, 894, 53, c, 0.32, -0.075);
    sweep(x + 32, bank, 892, 90, flavour(m, "#fffdf5"), 0.9, -0.075);
    return;
  }
  if (m.kind === "rain" || m.kind === "snow") {
    const snow = m.kind === "snow";
    const slope = m.up ? -0.21 : rand(0.22, 0.63);
    for (let i = 0; i < (quiet ? 280 : 755); i++) {
      const X = rand(-150, 1080),
        Y = rand(-150, 1160),
        len = rand(22, 212);
      if (snow) oval(X, Y, rand(1, 5), rand(1, 6), i % 3 ? paper : c, rand(0.37, 0.95));
      else
        line(X, Y, X + slope * len, Y + len, i % 4 === 0 ? paper : c, rand(0.42, 1.76), rand(0.21, 0.76));
    }
  }
  if (m.kind === "wind" || m.kind === "thread") {
    const thread = m.kind === "thread";
    const col = flavour(m, thread ? accent : stone);
    const y2 = m.up ? 88 : m.down ? 964 : y + rand(-190, 190);
    const a = rand(-120, 1120),
      b = rand(-120, 1010);
    for (let i = 0; i < (thread ? 3 : 36); i++) {
      const d = thread ? i * 2 : i * 6;
      ctx.beginPath();
      ctx.moveTo(-20, y + d);
      ctx.bezierCurveTo(293, a + d * 2, 630, b - d * 2, 1020, y2 - d * 0.7);
      stroke(col, i === 0 ? 3.8 : rand(0.5, 2.8), i === 0 ? 1 : rand(0.16, 0.64));
    }
  }
}

export function paintStairs(kit: PaintKit, m: Mark) {
  const { ctx, rand, paper, ink, dark, line, poly, flavour } = kit;
  const c = flavour(m, dark ? "#cea76d" : "#213241");
  const direction = m.down || m.upside ? -1 : 1;
  ctx.save();
  ctx.translate(m.x ?? 500, m.y ?? 550);
  ctx.scale(m.left ? -1 : 1, direction);
  const N = 13,
    step = 43 * m.scale;
  for (let j = 0; j < N; j++) {
    const x = (j - N / 2) * step,
      y = -(j - N / 2) * step * 0.89 + rand(-1.3, 1.3);
    const a = 0.92 - (direction < 0 ? j : 12 - j) * 0.036;
    poly(
      [
        [x, y],
        [x + step + 2, y],
        [x + step + 2, y + step * 1.22],
        [x, y + step * 2.1],
      ],
      c,
      a,
    );
    poly(
      [
        [x, y],
        [x + step, y],
        [x + step - 75, y - 18],
        [x - 75, y - 18],
      ],
      mix(c, paper, 0.52),
      a * 0.97,
    );
    poly(
      [
        [x - 75, y - 18],
        [x, y],
        [x, y + step * 0.89],
        [x - 75, y + step * 0.89 - 18],
      ],
      mix(c, ink, 0.37),
      a,
    );
    line(x, y, x + step, y, paper, 2.2, 0.92);
    for (let i = 0; i < 23; i++) {
      const yy = y + rand(1, step * 0.87);
      line(x - 71, yy - 17, x - rand(0, 25), yy, c, rand(0.3, 1.8), rand(0.2, 0.85));
    }
  }
  ctx.restore();
}

export function paintBuildings(kit: PaintKit, m: Mark) {
  const { ctx, rand, paper, ink, accent, dense, counts, layer, stroke, line, oval, poly, box, inkLine, sweep, flavour } = kit;
  const rail = m.kind === "train",
    town = m.kind === "city",
    x = m.x ?? (town ? 500 : 403);
  const y = m.y ?? (counts.sea ? 675 : 782),
    col = flavour(m, rail ? accent : ink);
  if (m.kind === "wall") {
    // The joints slip half a brick on each course. The dry edges
    // let the grain show at the boundary of a remembered wall.
    const pigment = flavour(m, "#9b5039");
    const size = 92 * m.scale;
    ctx.save();
    ctx.translate(m.x ?? 412, m.y ?? 680);
    ctx.rotate(-0.078);
    for (let row = 0; row < 7; row++) {
      for (let col = -4; col <= 3; col++) {
        const X = size * (col + (row % 2) * 0.5) + rand(-2, 2);
        const Y = (row - 3) * size * 0.48 + rand(-1.4, 1.4);
        if (Math.abs(col) > 2 && rand() < 0.24) continue;
        const colour = mix(pigment, rand() < 0.5 ? ink : paper, rand(0.03, 0.37));
        box(X, Y, size * 0.95, size * 0.43, colour, rand(0.52, 0.94));
        sweep(
          X + size * 0.46,
          Y + size * 0.24,
          size * 0.51,
          size * 0.21,
          colour,
          0.66,
          rand(-0.05, 0.05),
          true,
        );
        inkLine(X, Y + size * 0.41, X + size * rand(0.36, 0.95), Y + size * 0.42, ink, 1.2, 0.38);
      }
    }
    ctx.restore();
    return;
  }
  if (m.kind === "floor") {
    const Y = m.y ?? 710;
    for (let i = 0; i < 18; i++) {
      const y1 = Y + i * i * 1.8;
      sweep(455, y1, rand(450, 800), rand(3, 15), col, 0.14, 0, true);
      inkLine(0, y1, 1010, y1, col, rand(0.9, 2), rand(0.26, 0.64));
      const split = rand(80, 900);
      line(split, y1, split + (split - 453) * 0.05, y1 + (i * 2 + 1) * 1.8, col, 1, 0.68);
    }
    if (m.sunlit) {
      layer(0.68, () => {
        poly(
          [
            [505, Y + 6],
            [670, Y + 6],
            [437, Y + 231],
            [115, Y + 230],
          ],
          "#fce5a0",
        );
      });
      sweep(433, Y + 118, 210, 34, "#fff9dc", 0.3, -0.52, true);
    }
    return;
  }
  if (m.kind === "path") {
    const a = m.x ?? 630;
    poly(
      [
        [a, y - 330],
        [a + 12, y - 330],
        [380, H],
        [55, H],
      ],
      col,
      0.86,
    );
    for (let i = 0; i < 42; i++) {
      const d = rand(0, 1);
      line(a + d * 12, y - 330, 55 + d * 325, H, paper, rand(0.25, 1.8), rand(0.11, 0.58));
    }
    return;
  }
  if (rail) {
    inkLine(-3, y + 16, 1007, y + 16, ink, 11);
    for (let j = -2; j < 3; j++) {
      const xx = x + j * 178;
      box(xx, y - 64, 172, 68, col);
      box(xx - 1, y - 67, 172, 7, ink);
      box(xx, y - 21, 172, 6, paper, 0.89);
      const panes = dense ? 11 : 7;
      for (let i = 0; i < panes; i++)
        box(xx + (i * 147) / panes + 14, y - 54, dense ? 11 : 16, 22, rand() < 0.72 ? "#edcf8a" : ink);
      oval(xx + 24, y + 7, 11, 10, ink);
      oval(xx + 142, y + 7, 11, 10, ink);
    }
    for (let j = 0; j < 4; j++) {
      const xx = 100 + rand(0, 40) + 270 * j;
      line(xx, y + 14, xx - 1, y - 206, ink, 4);
      ctx.beginPath();
      ctx.moveTo(xx, y - 186);
      ctx.quadraticCurveTo(xx + 120, y - 154, xx + 298, y - 186);
      stroke(ink, 1.8);
    }
    return;
  }
  const n = town ? 24 : 1;
  for (let j = 0; j < n; j++) {
    const X = x + (town ? rand(-530, 530) : 0);
    const Y = y + (town ? rand(-120, 123) : 0),
      w = town ? rand(60, 177) : 270 * m.scale,
      h = town ? rand(90, 292) : 180 * m.scale;
    const c = mix(col, paper, town ? rand(0.02, 0.54) : 0.14);
    box(X - w / 2, Y - h, w, h, c);
    if (!town)
      poly(
        [
          [X - w * 0.66, Y - h],
          [X - w * 0.05, Y - h * 1.6],
          [X + w * 0.65, Y - h],
        ],
        ink,
      );
    for (let a = 0; a < 3; a++) {
      for (let b = 0; b < (town ? 4 : 1); b++) {
        box(
          X - w * 0.41 + a * w * 0.29,
          Y - h * 0.91 + b * h * 0.2,
          w * 0.17,
          h * (town ? 0.1 : 0.38),
          rand() > 0.58 ? "#e7bd70" : paper,
          rand(0.34, 0.98),
        );
      }
    }
    inkLine(X - w, Y, X + w * 1.25, Y, ink, rand(1, 5));
  }
}

export function paintRibbons(kit: PaintKit, x: number, y: number, r: number, c: string) {
  const { ctx, rand, dense, quiet, stroke } = kit;
  const n = dense ? 21 : 9;
  const a = quiet ? 0.45 : 1;
  const t = rand(1.48, 3.6);
  for (let j = 0; j < n; j++) {
    ctx.beginPath();
    for (let k = 0; k <= 300; k++) {
      const u = k / 300,
        e = Math.sin(u * pi) ** 1.16;
      const v = Math.sin((u * t + j * 0.018) * TAU) * e;
      ctx.lineTo(x + (u - 0.5) * r * 3.8, y + v * r * 0.6 + (j - n / 2) * r * 0.047 + rand(-1, 1));
    }
    stroke(c, rand(1.1, 4) * a, rand(0.4, 0.88));
  }
}
