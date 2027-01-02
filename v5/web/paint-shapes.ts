/** Figurative motifs, tactile touches, and symbolic shape painters for paint.ts. */
import { legacyMix as mix } from "../core/engine.js";
import type { Mark } from "./meaning.js";
import touch from "./touch.js";
import { TAU, clamp, stream, type PaintKit } from "./paint-paper.js";
import { paintRibbons } from "./paint-scenes.js";

const pi = Math.PI;
const { touches } = AtelierMaterialData;

// Bend a material's seven loaded hairs onto a short, local path. Keep
// their dry gaps. Never consume the layout stream of another shape.
function bentTouch(
  kit: PaintKit,
  colour: string,
  span: number,
  path: (u: number, offset: number) => [number, number],
  { returning = false, lift = false } = {},
) {
  const { ctx, material, edition, line } = kit;
  const variants = touches[material?.preset ?? "raw_xuan_ink"];
  const hairs = variants[(edition + Number(returning)) % variants.length];
  ctx.save();
  ctx.lineCap = "round";
  for (const hair of hairs) {
    let prev;
    for (let i = 0; i < hair.length; i += 3) {
      const u = clamp(hair[i] / touch.width, 0, 1);
      const load = hair[i + 2] / 255;
      const taper = lift ? clamp((Math.abs(u - 0.52) - 0.06) * 6, 0, 1) : 1;
      const width = span * touch.contact({}, u) * (1 - 0.42 * u) * taper;
      const point = load && width && path(u, width * (hair[i + 1] / touch.height - 0.5));
      if (point && prev)
        line(prev[0], prev[1], point[0], point[1], colour, 0.17 * width, load * (0.6 + 0.4 * taper));
      prev = point;
    }
  }
  ctx.restore();
}

function tryColour(kit: PaintKit, m: Mark) {
  // The existing silhouette clips the trial. Lift before the last
  // light contact. The parent pigment remains visible through the gap.
  bentTouch(kit, kit.palette[m.tentative!][0], 0.21, (u, offset) => {
    if (m.kind === "block" || m.kind === "triangle") {
      const x = 1.88 * u - 0.94;
      const edge = m.kind === "block" ? 0.95 : 0.74 + 0.04 * x;
      return [x, edge - 0.085 + offset - 0.055 * x * x];
    }
    const angle = 3.56 - 2.16 * u;
    return [(0.91 + offset) * Math.cos(angle), (0.91 + offset) * Math.sin(angle)];
  }, { lift: true });
}

function wish(kit: PaintKit, m: Mark, x: number, y: number, r: number, colour: string) {
  const { ctx } = kit;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(m.reverseWish ? -r : r, r);
  // Keep the entire first movement identical in the final state.
  bentTouch(kit, colour, 0.38, (u, offset) =>
    [-1.72 + 3.38 * u, -0.09 - 0.32 * Math.sin(pi * u) + offset]);
  if (m.ambivalence === "back")
    bentTouch(kit, colour, 0.22, (u, offset) =>
      [1.56 - 2.68 * u, 0.09 + 0.39 * u - 0.09 * Math.sin(pi * u) + offset], { returning: true });
  ctx.restore();
}

// A fragment with no noun keeps its own meter. Repetition repeats the shape.
function gesture(kit: PaintKit, m: Mark, x: number, y: number, r: number, col: string) {
  if (m.ambivalence) return wish(kit, m, x, y, r, col);
  const { ctx, edition, marks, ink, paper, inkLine, sweep, pool, specks } = kit;
  const letters = Array.from(m.raw.trim());
  const n = Math.min(letters.length, 36),
    g = stream(m.raw + edition);
  const dry = m.kind === "dry" || m.dry;
  const width = r * (dry ? 2.5 : 2.08);
  if (m.wet) pool(x, y, r * 1.55, r * 0.82, col, 0.46);
  if (m.kind === "pause") {
    if (m.order! < 0 && marks.some((x) => x.kind !== "pause")) return;
    sweep(x, y, r * 1.24, r * 0.27, col, 0.2, -0.056);
    inkLine(x - r * 0.6, y + 20, x + r * 0.1, y + 20, col, 1.8, 0.68);
    return;
  }
  if (m.hesitant) {
    // One unfinished stroke. The brush lifts before it can change direction.
    for (let i = 0; i < 13; i++) {
      const t = i / 12;
      const X = x + (t - 0.52) * width;
      const Y = y + r * (0.21 * Math.sin(t * pi) - 0.24 * t);
      sweep(
        X,
        Y + g(-4, 4),
        width * g(0.055, 0.12),
        r * (0.12 - 0.1 * t),
        col,
        0.92 - t * 0.66,
        0.36 - t * 0.82,
        true,
      );
    }
    return;
  }
  if (m.weighted) {
    // Carry the weight in the ink, leaving the specified position intact.
    for (let i = 0; i < 3; i++)
      sweep(x, y + r * (0.3 + i * 0.04), r * (0.82 - 0.12 * i), r * 0.21, col, 0.67, -0.045, true);
  }
  const angle = m.weighted ? -0.045 : dry ? g(-1.4, -0.33) : g(-0.6, 0.26);
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  for (let i = 0; i < n; i++) {
    const point = letters[i].codePointAt(0)!;
    if (/\s/.test(letters[i])) continue;
    const h = (0.12 + (point % 67) / 100) * r;
    const X = (i / n - 0.5) * width;
    const on = dry ? g(0.63, 1) : g(0.28, 0.82);
    const lean = dry ? g(-0.28, 0.42) : g(-0.2, 0.2);
    sweep(
      X,
      g(-0.17, 0.18) * r,
      h,
      ((dry ? 0.32 : 0.73) * width) / Math.max(3, n),
      col,
      on,
      pi / 2 + lean,
      true,
    );
    if (point % 2) inkLine(X - 9, -h * 0.66, X + 18, h * 0.71, ink, g(0.35, 2), on);
  }
  if (dry) {
    specks(0, 0, r * 1.82, r * 1.27, col, 235, 0.86);
    for (let i = 0; i < 11; i++) {
      const Y = g(-r * 0.4, r * 0.4);
      inkLine(
        -r * g(0.5, 1.7),
        Y,
        r * g(0.6, 1.6),
        Y - g(-30, 65),
        i % 3 ? ink : paper,
        g(1, 6),
        g(0.6, 0.97),
        2.1,
      );
    }
  }
  ctx.restore();
}

function whale(kit: PaintKit, m: Mark, x: number, y: number, r: number, col: string) {
  const { ctx, rand, paper, fill, stroke, line, oval, sweep, pool, specks } = kit;
  // A carved silhouette. Tail, pleats and flippers share the same lifted spine.
  const darkInk = mix(col, "#142534", 0.62),
    lightInk = mix(col, paper, 0.72);
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate((m.upside ? pi : 0) + (m.up ? 0.51 : m.down ? -0.37 : 0.115));
  ctx.scale((m.right ? -r : r) / 240, r / 240);
  ctx.beginPath();
  ctx.moveTo(-348, 0);
  ctx.bezierCurveTo(-326, -38, -195, -101, -87, -92);
  ctx.bezierCurveTo(-43, -91, 71, -71, 125, -66);
  ctx.bezierCurveTo(147, -64, 159, -79, 169, -71);
  ctx.bezierCurveTo(167, -60, 173, -54, 188, -51);
  ctx.bezierCurveTo(253, -38, 308, -51, 330, -119);
  ctx.bezierCurveTo(341, -170, 287, -150, 242, -219);
  ctx.bezierCurveTo(288, -194, 347, -241, 357, -168);
  ctx.bezierCurveTo(384, -230, 450, -214, 475, -241);
  ctx.bezierCurveTo(458, -181, 403, -176, 369, -145);
  ctx.bezierCurveTo(349, -129, 357, -87, 324, -45);
  ctx.bezierCurveTo(274, 23, 141, 56, 37, 83);
  ctx.bezierCurveTo(-97, 121, -206, 130, -295, 80);
  ctx.bezierCurveTo(-339, 55, -367, 11, -348, 0);
  ctx.closePath();
  fill(col);
  ctx.save();
  ctx.clip();
  pool(-132, -26, 276, 76, mix(col, "#417da2", 0.5), 0.56, 11);
  for (let j = 0; j < 42; j++) {
    sweep(
      rand(-380, 443),
      rand(-165, 100),
      rand(55, 189),
      rand(4, 20),
      rand() < 0.52 ? darkInk : lightInk,
      rand(0.04, 0.23),
      rand(-0.13, 0.18),
    );
  }
  for (let i = 0; i < 3800; i++) {
    const X = rand(-350, 391),
      Y = rand(-119, 139);
    line(
      X,
      Y,
      X + rand(1, 6.5),
      Y + rand(-1.9, 0.24),
      rand() > 0.41 ? darkInk : lightInk,
      rand(0.36, 1.45),
      rand(0.14, 0.66),
    );
  }
  for (let j = 0; j < 28; j++) {
    specks(rand(-336, 290), rand(-77, 54), rand(4, 60), rand(6, 30), paper, rand(3, 15), 0.6);
  }
  ctx.beginPath();
  ctx.moveTo(-360, 4);
  ctx.bezierCurveTo(-312, -14, -222, 51, -144, 27);
  ctx.bezierCurveTo(-90, 12, 0, 106, 228, 28);
  ctx.lineTo(86, 178);
  ctx.lineTo(-373, 196);
  ctx.closePath();
  fill(lightInk, 0.89);
  for (let i = 0; i < 29; i++) {
    ctx.beginPath();
    ctx.moveTo(-355, 5 + i * 0.69);
    ctx.bezierCurveTo(
      -275 + i * 0.55,
      3 + i * 6,
      -190 + i * 1.8,
      42 + i * 4.2,
      22 + i * 1.52,
      83 + i * 1.42,
    );
    stroke(i % 4 === 0 ? col : darkInk, rand(0.8, 2.5), rand(0.52, 0.9));
  }
  ctx.restore();
  for (let j = 0; j < 29; j++) {
    const xx = rand(-316, -216);
    const yy = 13 + (xx + 316) * 0.16;
    oval(xx, yy, rand(1, 3), rand(0.6, 1.8), darkInk, 0.92);
  }
  oval(-139, 18, 7, 4, lightInk);
  oval(-138, 18, 4.7, 3, darkInk);
  oval(-140, 17, 1.1, 1.1, paper);
  ctx.beginPath();
  ctx.moveTo(-49, 19);
  ctx.bezierCurveTo(6, 24, 48, 82, 151, 185);
  ctx.bezierCurveTo(109, 181, 20, 144, -25, 96);
  ctx.bezierCurveTo(-41, 76, -69, 45, -49, 19);
  fill(darkInk);
  for (let i = 0; i < 34; i++) {
    const d = rand(-12, 11);
    ctx.beginPath();
    ctx.moveTo(-41 + d, 35);
    ctx.quadraticCurveTo(-20 + d, 92, 128 + rand(-41, 18), 171 + rand(-20, 7));
    stroke(rand() > 0.4 ? col : lightInk, rand(0.32, 1.7), rand(0.21, 0.48));
  }
  specks(103, 158, 43, 19, lightInk, 22, 0.7);
  ctx.restore();
}

// A few things that can stand in for a person. Keep the view oblique,
// with the wear on an object carrying more weight than a drawn face.
function chair(kit: PaintKit, col: string) {
  const { rand, paper, line, poly } = kit;
  const warm = mix(col, paper, 0.27);
  for (const [x, y] of [
    [-0.69, -0.13],
    [0.19, -0.22],
    [-0.21, 0.2],
    [0.79, 0.11],
  ]) {
    poly(
      [
        [x, y],
        [x + 0.105, y],
        [x + 0.09, y + 1],
        [x + 0.018, y + 1],
      ],
      col,
    );
    line(x + 0.05, y + 0.14, x + 0.04, y + 0.79, warm, 0.011);
  }
  for (const x of [-0.69, 0.19]) {
    line(x, -0.11, x - 0.13, -1.46, col, 0.106);
    line(x - 0.034, -0.38, x - 0.132, -1.41, warm, 0.01);
  }
  for (let j = 0; j < 4; j++) line(-0.73 + 0.18 * j, -1.24, -0.605 + 0.18 * j, -0.12, col, 0.034);
  poly(
    [
      [-0.91, -1.53],
      [0.13, -1.58],
      [0.15, -1.29],
      [-0.87, -1.21],
    ],
    col,
  );
  poly(
    [
      [-0.86, -0.14],
      [0.22, -0.28],
      [0.95, 0.082],
      [-0.22, 0.26],
    ],
    warm,
  );
  poly(
    [
      [-0.22, 0.25],
      [0.95, 0.08],
      [0.92, 0.2],
      [-0.22, 0.38],
      [-0.84, -0.02],
      [-0.86, -0.14],
    ],
    col,
  );
  for (let i = 0; i < 55; i++) {
    const u = rand(0, 1),
      x = -0.77 + u * 0.55,
      y = -0.116 + u * 0.35;
    line(x, y, x + rand(0.43, 1.08), y - 0.131, paper, rand(0.002, 0.009), rand(0.12, 0.3));
  }
}

function shoe(kit: PaintKit, m: Mark, col: string) {
  const { ctx, rand, paper, fill, stroke, line, oval, box } = kit;
  const pair = !/一隻(?:空|拖)?鞋|(?:single|one) (?:empty )?shoe/i.test(m.raw);
  const outward = /屋外|門外|朝外|向外|outside|outward|toward the door/i.test(m.raw);
  const inward = /屋裡|屋內|朝內|向內|inside|inward/i.test(m.raw);
  ctx.rotate(outward && !inward ? pi + 0.18 : m.right ? pi * 0.45 : -0.14);
  for (let side = 0; side < (pair ? 2 : 1); side++) {
    ctx.save();
    ctx.translate(pair ? (side ? 0.43 : -0.43) : 0, side ? 0.072 : 0);
    ctx.rotate(side ? 0.11 : -0.13);
    if (side) ctx.scale(-1, 1);
    ctx.beginPath();
    ctx.moveTo(-0.29, -0.07);
    ctx.bezierCurveTo(-0.61, -1.47, 0.5, -1.42, 0.38, -0.47);
    ctx.bezierCurveTo(0.36, -0.25, 0.14, 0.068, 0.23, 0.49);
    ctx.bezierCurveTo(0.34, 1.17, -0.38, 1.25, -0.33, 0.57);
    ctx.closePath();
    fill(mix(col, paper, 0.67));
    stroke(col, 0.032);
    ctx.clip();
    box(-0.67, -1.08, 1.25, 1.1, col);
    oval(-0.05, 0.59, 0.24, 0.32, mix(col, paper, 0.5), 0.52, -0.15);
    for (let i = 0; i < 140; i++) {
      const x = rand(-0.36, 0.37),
        y = rand(-1, 1);
      line(
        x,
        y,
        x + rand(-0.02, 0.02),
        y + rand(0.067, 0.26),
        i % 3 ? paper : col,
        rand(0.002, 0.014),
        rand(0.16, 0.51),
      );
    }
    for (let i = 0; i < 4; i++) {
      const y = -0.33 + i * 0.056;
      line(-0.4, y, 0.43, y + 0.064, paper, i % 2 ? 0.033 : 0.015, 0.73);
    }
    ctx.restore();
  }
}

function key(kit: PaintKit, col: string, inside: Mark | undefined) {
  const { ctx, paper, accent, line, oval, poly, box, flavour } = kit;
  ctx.rotate(-0.61);
  poly(
    [
      [-0.57, -0.064],
      [1, -0.064],
      [0.95, 0.36],
      [0.83, 0.36],
      [0.8, 0.19],
      [0.68, 0.18],
      [0.64, 0.3],
      [0.51, 0.3],
      [0.46, 0.07],
      [-0.57, 0.069],
    ],
    col,
  );
  oval(-0.7, 0, 0.41, 0.32, col);
  oval(-0.76, 0, 0.23, 0.19, paper);
  if (inside?.kind === "train") {
    const carriage = flavour(inside, paper);
    box(-0.46, -0.046, 1.38, 0.087, carriage, 0.94);
    for (let i = 0; i < 10; i++) box(-0.41 + i * 0.13, -0.032, 0.082, 0.048, i === 7 ? accent : col);
  } else line(-0.32, -0.03, 0.95, -0.02, paper, 0.022, 0.67);
}

export function paintShape(kit: PaintKit, m: Mark, x: number, y: number, r: number) {
  const { ctx, rand, paper, ink, accent, dark, palette, fill, stroke, line, oval, poly, box, pool, specks, flavour } = kit;
  const fallbacks: Record<string, string> = {
    sun: accent,
    moon: dark ? "#f3deae" : "#d45733",
    circle: accent,
    block: accent,
    light: "#ecae44",
    flower: accent,
  };
  const col = flavour(m, m.kind === "window" && m.lit ? "#ebb964" : fallbacks[m.kind] || ink);
  if (m.kind === "whale") return whale(kit, m, x, y, r, col);
  const second = m.second ? palette[m.second][0] : mix(col, paper, 0.42);
  const n = m.kind;
  if (n === "sound") return paintRibbons(kit, x, y, r, col);
  if (["dry", "trace", "pause"].includes(n)) return gesture(kit, m, x, y, r, col);
  if (m.resonant) paintRibbons(kit, x, y, r * 1.08, col);
  if (m.wet) pool(x, y, r * 1.14, r * 0.94, col, 0.26, 16);
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(r, r);
  if (m.upside) ctx.rotate(pi);
  if (m.left) ctx.scale(-1, 1);
  if (n === "chair" || n === "shoe" || n === "key") {
    if (n === "chair") chair(kit, col);
    if (n === "shoe") shoe(kit, m, col);
    if (n === "key") key(kit, col, m.inside);
    ctx.restore();
    return;
  }
  if (n === "bird") {
    ctx.rotate(rand(-0.28, 0.14));
    ctx.beginPath();
    ctx.moveTo(-1, -0.39);
    ctx.quadraticCurveTo(-0.24, -0.42, 0.03, -0.015);
    ctx.quadraticCurveTo(0.24, -0.42, 0.91, -0.24);
    ctx.quadraticCurveTo(0.35, -0.31, 0.07, 0.12);
    ctx.lineTo(-0.065, 0.14);
    ctx.quadraticCurveTo(-0.45, -0.3, -1, -0.39);
    fill(col);
    ctx.restore();
    return;
  }
  if (n === "flower") {
    ctx.beginPath();
    ctx.moveTo(-0.43, 1.91);
    ctx.quadraticCurveTo(-0.02, 0.4, 0, 0);
    stroke(ink, 0.019);
    for (let i = 0; i < 14; i++) {
      const a = (i * TAU) / 14;
      oval(
        0.46 * Math.cos(a),
        0.46 * Math.sin(a),
        rand(0.28, 0.58),
        rand(0.13, 0.26),
        i % 4 ? col : second,
        rand(0.67, 0.9),
        a,
      );
    }
    oval(0, 0, 0.22, 0.22, ink);
    ctx.restore();
    specks(x, y, 0.26 * r, 0.22 * r, paper, 49);
    return;
  }
  if (n === "boat") {
    poly(
      [
        [-1, 0],
        [0.9, 0],
        [0.65, 0.27],
        [-0.72, 0.26],
      ],
      col,
    );
    poly(
      [
        [-0.06, -1],
        [-0.06, -0.04],
        [-0.88, -0.04],
      ],
      second,
    );
    line(0, 0, 0, -1.18, col, 0.034);
    ctx.restore();
    return;
  }
  ctx.beginPath();
  if (n === "block" || n === "window") {
    const w = n === "window" ? 0.79 : 0.91;
    ctx.rect(-w, -0.95, w * 2, 1.9);
  } else if (n === "triangle") {
    ctx.moveTo(-1, 0.7);
    ctx.lineTo(0.16, -1.05);
    ctx.lineTo(1.04, 0.78);
    ctx.closePath();
  } else if (n === "eye") {
    ctx.moveTo(-1, 0);
    ctx.quadraticCurveTo(-0.09, -0.9, 1, 0);
    ctx.quadraticCurveTo(0.1, 0.94, -1, 0);
    ctx.closePath();
  } else if (n === "fish") {
    ctx.rotate(m.up ? -0.86 : m.down ? 0.89 : rand(-0.21, 0.16));
    ctx.moveTo(-0.87, 0);
    ctx.lineTo(-1.5, 0.4);
    ctx.quadraticCurveTo(-1.32, 0, -1.49, -0.38);
    ctx.lineTo(-0.87, 0);
    ctx.bezierCurveTo(-0.34, -0.36, 0.47, -0.63, 1.19, -0.03);
    ctx.bezierCurveTo(0.6, 0.59, -0.27, 0.53, -0.87, 0);
  } else if (n === "cup") {
    const spoon = /匙|spoon/i.test(m.raw);
    if (spoon) {
      ctx.moveTo(-0.025, -0.8);
      ctx.lineTo(1.1, -1.66);
      ctx.lineTo(1.2, -1.51);
      ctx.lineTo(0.21, -0.63);
      ctx.ellipse(-0.33, -0.04, 0.55, 0.83, 0.6, 0, TAU);
    } else {
      ctx.moveTo(-1, -0.58);
      if (m.chipped) {
        ctx.lineTo(-0.5, -0.58);
        ctx.lineTo(-0.39, -0.41);
        ctx.lineTo(-0.34, -0.47);
        ctx.lineTo(-0.22, -0.58);
      }
      ctx.lineTo(1, -0.58);
      ctx.quadraticCurveTo(0.86, 0.85, 0, 0.82);
      ctx.quadraticCurveTo(-0.9, 0.82, -1, -0.58);
    }
  } else ctx.arc(0, 0, 1, 0, TAU);
  fill(n === "window" ? second : col);
  ctx.save();
  ctx.clip();
  const wash = m.second ? second : mix(col, ink, 0.37);
  for (let j = 0; j < 145; j++) {
    const Y = rand(-1, 1);
    const a = m.second ? (Y > 0 ? 0.81 : 0.025) : rand(0.008, 0.096);
    box(rand(-2, -0.3), Y, rand(1, 3), rand(0.003, 0.108), j % 7 ? wash : paper, a);
  }
  for (let j = 0; j < 630; j++) {
    const xx = rand(-1, 1),
      yy = rand(-1, 1);
    line(
      xx,
      yy,
      xx + rand(0.001, 0.089),
      yy + rand(-0.004, 0.004),
      j % 4 ? wash : paper,
      rand(0.001, 0.004),
      rand(0.11, 0.42),
    );
  }
  if (m.tentative) tryColour(kit, m);
  if (m.inside) {
    const sub = m.inside;
    if (sub.kind === "sea") {
      const water = flavour(sub, "#25537c");
      box(-1.5, -0.15, 3, 1.5, water);
      for (let j = 0; j < 128; j++)
        box(
          rand(-1.2, 1.17),
          rand(-0.16, 0.76),
          rand(0.012, 0.46),
          rand(0.003, 0.025),
          j % 3 ? paper : ink,
          rand(0.12, 0.8),
        );
    } else {
      const c = flavour(sub, ink);
      if (sub.kind === "block") box(-0.31, -0.32, 0.65, 0.65, c);
      else if (sub.kind === "triangle")
        poly(
          [
            [-0.33, 0.25],
            [0, -0.45],
            [0.3, 0.25],
          ],
          c,
        );
      else oval(0, -0.04, 0.38, 0.38, c);
    }
  }
  ctx.restore();
  if (n === "window") {
    for (const xx of [-0.79, 0, 0.79]) line(xx, -0.98, xx, 0.97, ink, 0.053);
    for (const yy of [-0.95, -0.21, 0.95]) line(-0.82, yy, 0.82, yy, ink, 0.054);
    line(-1, 1, 1, 1, ink, 0.057);
  } else if (n === "eye" && !m.inside) {
    oval(0.03, 0, 0.36, 0.36, paper);
    oval(0.03, 0, 0.2, 0.2, ink);
    oval(0.11, -0.07, 0.05, 0.05, paper);
  } else if (n === "time") {
    for (let j = 0; j < 12; j++) {
      ctx.rotate(TAU / 12);
      line(0, 0.79, 0, 0.95, paper, 0.02);
    }
    line(0, 0, 0.44, -0.56, paper, 0.025);
    line(0, 0, -0.34, -0.27, paper, 0.043);
  } else if (n === "moon" && /月牙|彎月|新月|crescent/i.test(m.raw) && !m.inside) {
    oval(0.32, -0.16, 0.87, 0.87, paper);
  } else if (n === "fish") {
    oval(0.74, -0.055, 0.055, 0.055, paper);
    for (let j = 0; j < 17; j++) line(-0.9, 0, -1.42, rand(-0.3, 0.31), paper, 0.006, 0.59);
  }
  ctx.restore();
  if (m.dry) specks(x, y, r * 1.35, r * 1.35, paper, 220, 0.92);
}
