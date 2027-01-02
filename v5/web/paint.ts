// Original local print studies. Render at the export resolution, then let CSS
// scale the same surface for display. No remote assets or copied paintings.
import { legacyMix as mix } from "../core/engine.js";
import reading from "./reading.js";
import type { Mark } from "./meaning.js";
import touch from "./touch.js";
import {
  H,
  TAU,
  W,
  clamp,
  contour,
  finish,
  rgb,
  stream,
  type Draft,
  type PaintKit,
  type Random,
  type Recording,
} from "./paint-paper.js";
import { renderMultimodal } from "./paint-media.js";
import {
  paintBuildings,
  paintForest,
  paintMountain,
  paintSea,
  paintSkyAndWeather,
  paintStairs,
} from "./paint-scenes.js";
import { paintShape } from "./paint-shapes.js";

function getMediaEngine() {
  return typeof AtelierMedia !== "undefined" ? AtelierMedia : null;
}

const DEPTH: Record<string, number> = {
  mist: 0,
  moon: 1,
  sun: 1,
  mountain: 2,
  tree: 3,
  city: 4,
  wall: 5,
  house: 5,
  sea: 6,
  floor: 6,
  path: 7,
  train: 8,
  stairs: 9,
  light: 12,
  rain: 13,
  snow: 13,
  thread: 14,
  wind: 14,
};

const order = (m: Mark) =>
  (m.kind === "moon" || m.kind === "sun") && (m.low || m.down || m.upside) ? 8 : (DEPTH[m.kind] ?? 10);

function namedStroke(m: Mark): m is Mark & Required<Pick<Mark, "strokes" | "gestures">> {
  return !!m.strokes && !!m.gestures;
}

function composeLayer(canvas: HTMLCanvasElement, model: Draft, edition: number, width: number, record: Recording) {
  canvas.width = width;
  canvas.height = Math.round((width * H) / W);
  const ctx = canvas.getContext("2d", { willReadFrequently: true, alpha: false })!;
  ctx.scale(width / W, width / W);
  // Before any washes, style transfer or voice strip, honour a sheet
  // reserved for the artist. The normal paper finish still supplies grain.
  const material = model.material;
  if (model.bare) {
    const paper = material?.ground ?? "#f1e9d7";
    ctx.fillStyle = paper;
    ctx.fillRect(0, 0, W, H);
    canvas.dataset.medium = material?.preset ?? "";
    delete canvas.dataset.artist;
    delete canvas.dataset.grammar;
    return { ctx, paper, material, seed: "atelier|" + edition + "|paper" };
  }
  // The reader resolves order, ordinal and groupSize on every active motif
  // before drawing. Nested motifs remain available to their parent shape.
  const { dark, quiet, dense, marks, counts } = model;
  const mediaApi = getMediaEngine();
  const style =
    (model.media || model.explicitArtist) && mediaApi && model.link?.work
      ? mediaApi.styleProfile(model.link.work, material)
      : null;
  const ground = style ? style.palette.ground : (material?.ground ?? "#f1e9d7");
  const sculpted = material?.preset === "plaster_bas_relief";
  const paper = dark ? "#182738" : ground;
  const ink = style
    ? dark
      ? style.palette.light
      : style.palette.ink
    : dark
      ? "#dfd9c5"
      : sculpted
        ? "#827668"
        : "#142a39";
  const tooth = material?.tooth ?? 1;
  const pressure = material?.pressure ?? 1;
  const smudge = material?.smudge ?? 0.25;
  const roughness = material?.roughness ?? 0.55;
  const [entryTaper, exitTaper] = material?.taper ?? [0.14, 0.16];
  const cornerOvershoot = material?.overshoot ?? 0.02;
  const glaze = material?.glaze ?? 0.5;
  canvas.dataset.medium = material?.preset ?? "";
  if (style) {
    canvas.dataset.artist = style.id;
    canvas.dataset.grammar = style.grammar;
  } else {
    delete canvas.dataset.artist;
    delete canvas.dataset.grammar;
  }
  const source = (model.link?.work.palette || []).map((p) => p.hex);
  const byLightness = source
    .slice()
    .sort((a, b) => rgb(a).reduce((x, y) => x + y) - rgb(b).reduce((x, y) => x + y));
  const accent = style ? style.palette.accent : dark ? "#e9a954" : "#c3452d";
  const stone = style ? style.palette.mid : dark ? "#52718a" : "#486982";
  const palette: Record<string, string[]> = reading.pigments;
  const printSeed = "atelier|" + edition;
  let rand: Random = stream(printSeed);
  const pi = Math.PI;
  const setAlpha = (a: number) => {
    ctx.globalAlpha = clamp(a, 0, 1);
  };
  const layer = (a: number, fn: () => void) => {
    ctx.save();
    setAlpha(ctx.globalAlpha * a);
    fn();
    ctx.restore();
  };
  const fill = (c: string, a = 1) =>
    layer(a, () => {
      ctx.fillStyle = c;
      ctx.fill();
    });
  function stroke(c: string, w = 1, a = 1) {
    layer(a, () => {
      ctx.lineWidth = w * pressure;
      ctx.strokeStyle = c;
      ctx.stroke();
    });
  }
  function line(x1: number, y1: number, x2: number, y2: number, c: string, w = 1, a = 1) {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    stroke(c, w, a);
  }
  function oval(x: number, y: number, rx: number, ry: number, c: string, a = 1, angle = 0) {
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, angle, 0, TAU);
    fill(c, a);
  }
  function poly(points: number[][], c: string, a = 1) {
    ctx.beginPath();
    points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    fill(c, a);
  }
  function box(x: number, y: number, w: number, h: number, c: string | CanvasGradient, a = 1) {
    layer(a, () => {
      ctx.fillStyle = c;
      ctx.fillRect(x, y, w, h);
    });
  }
  function inkLine(x: number, y: number, X: number, Y: number, c: string, w = 2, a = 1, jitter = 0.8) {
    jitter *= tooth * (0.75 + 0.55 * roughness);
    const dx = X - x,
      dy = Y - y;
    const length = Math.hypot(dx, dy);
    if (length < 0.5) return;
    const nx = -dy / length,
      ny = dx / length;
    const n = Math.max(5, Math.ceil(length / 6));
    // Slight natural exit overshoot proportional to cornerOvershoot.
    const over = Math.min(8, length * cornerOvershoot * 0.45);
    const pts = [];
    for (let i = 0; i <= n; i++) {
      const s = i / n;
      const slowTremor = 0.65 + 0.85 * Math.sin(s * pi) ** 2;
      const sway = i === 0 || i === n ? 0 : rand(-jitter, jitter) * slowTremor;
      const reach = s + (i === n ? over / length : 0);
      pts.push([x + dx * reach + nx * sway, y + dy * reach + ny * sway, s]);
    }
    // Subtle pentimento revision ghost on longer hand lines.
    if (length > 55 && a > 0.35 && rand() < 0.42) {
      const gx = nx * rand(-2.4, 2.4),
        gy = ny * rand(-2.4, 2.4);
      ctx.beginPath();
      ctx.moveTo(pts[0][0] + gx, pts[0][1] + gy);
      for (let i = 1; i < Math.max(2, Math.floor(n * 0.45)); i++)
        ctx.lineTo(pts[i][0] + gx, pts[i][1] + gy);
      stroke(c, Math.max(0.5, w * 0.55), a * 0.22);
    }
    // Tapered entry & exit cone width modulation.
    for (let i = 1; i <= n; i++) {
      const s = (i - 0.5) / n;
      const entry = clamp(s / Math.max(0.05, entryTaper), 0, 1);
      const exit = clamp((1 - s) / Math.max(0.05, exitTaper), 0, 1);
      const cone = (0.32 + 0.68 * entry * entry * (3 - 2 * entry)) * exit ** 0.72;
      ctx.beginPath();
      ctx.moveTo(pts[i - 1][0], pts[i - 1][1]);
      ctx.lineTo(pts[i][0], pts[i][1]);
      stroke(c, Math.max(0.35, w * cone), a * (0.45 + 0.55 * cone));
    }
    if (smudge > 0.38 && w >= 1.2) {
      const dustCount = Math.min(28, Math.floor(length * 0.08 * smudge));
      for (let i = 0; i < dustCount; i++) {
        const p = pts[Math.floor(rand(0, pts.length))];
        const spread = (w * 0.7 + 2.4) * smudge;
        oval(p[0] + rand(-spread, spread), p[1] + rand(-spread, spread), rand(0.4, 1.5), rand(0.3, 1.3), c, a * rand(0.06, 0.24) * smudge);
      }
    }
  }
  function sweep(x: number, y: number, rx: number, ry: number, c: string, alpha = 1, angle = 0, dry = false) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    const steps = 32,
      feel = contour(rand, 0, 0, steps, ry * (0.28 + 0.24 * roughness) * tooth);
    const eT = Math.max(0.06, entryTaper),
      xT = Math.max(0.08, exitTaper);
    const coneAt = (t: number) => {
      const en = clamp(t / eT, 0, 1);
      const ex = clamp((1 - t) / xT, 0, 1);
      return (0.22 + 0.78 * en * en * (3 - 2 * en)) * ex ** 0.85;
    };
    // Soft powdery charcoal smudge halo underneath high-smudge strokes.
    if (smudge > 0.34 && ry > 3 && c !== paper) {
      ctx.beginPath();
      const halo = 1 + 0.28 * smudge;
      for (let k = 0; k <= steps; k++) {
        const t = k / steps;
        ctx.lineTo(-rx + 2 * rx * t, feel[k] - ry * halo * coneAt(t) * rand(0.55, 1.08));
      }
      for (let k = steps; k >= 0; k--) {
        const t = k / steps;
        ctx.lineTo(-rx + 2 * rx * t, feel[k] + ry * halo * coneAt(t) * rand(0.52, 1.12));
      }
      ctx.closePath();
      fill(c, alpha * 0.16 * smudge);
    }
    ctx.beginPath();
    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      const grit = rand(0.56 - 0.12 * roughness, 1.04 + 0.08 * roughness);
      ctx.lineTo(-rx + 2 * rx * t, feel[k] - ry * coneAt(t) * Math.sin(t * pi) ** 0.38 * grit);
    }
    for (let k = steps; k >= 0; k--) {
      const t = k / steps;
      const grit = rand(0.5 - 0.12 * roughness, 1.08 + 0.08 * roughness);
      ctx.lineTo(-rx + 2 * rx * t, feel[k] + ry * coneAt(t) * Math.sin(t * pi) ** 0.52 * grit);
    }
    ctx.closePath();
    if (!dark && c !== paper && glaze > 0.5 && alpha < 0.72) {
      ctx.save();
      ctx.globalCompositeOperation = "multiply";
      fill(c, alpha * (dry ? 0.68 : 0.86));
      ctx.restore();
    } else {
      fill(c, alpha * (dry ? 0.77 : 1));
    }
    // A loaded oil brush leaves a raised lip on one side. Keep the other side open.
    if (material?.glint && ry > 4) {
      const glint = material.glint * alpha;
      for (let k = 3; k < 16; k++) {
        const t = k / steps,
          y = feel[k] - ry * coneAt(t) * Math.sin(t * pi) ** 0.38 * 0.77;
        line(-rx + 2 * rx * t, y, -rx + 2 * rx * (t + 1 / steps), y - 0.4, paper, 1.3, glint);
      }
    }
    if (dry || ry > 8 || roughness > 0.65) {
      for (let s = 0; s < Math.min(65, ry * 1.2 + 6); s++) {
        const j = rand(-0.98, 0.98),
          f = rand(0, 0.35),
          top = rand(0.65, 1);
        ctx.beginPath();
        for (let k = Math.floor(steps * f); k <= Math.ceil(steps * top); k++) {
          const t = k / steps;
          ctx.lineTo(
            (2 * t - 1) * rx,
            feel[k] + j * ry * coneAt(t) * Math.sin(t * pi) ** 0.36 + rand(-0.55, 0.55) * (0.7 + roughness),
          );
        }
        stroke(s % 5 === 0 && dry ? paper : c, rand(0.25, 1.6), alpha * rand(0.15, 0.76) * tooth);
      }
    }
    ctx.restore();
  }
  function pool(x: number, y: number, rx: number, ry: number, c: string, a = 0.25, n = 13) {
    const phases = [rand(0, 6), rand(0, 6), rand(0, 6)];
    for (let i = 0; i < n; i++) {
      const edges = contour(rand, 0, 0, 128, 0.26);
      const size = rand(0.68, 1.22);
      ctx.beginPath();
      for (let j = 0; j <= 128; j++) {
        const t = (j / 128) * TAU;
        const r =
          size *
          (1 +
            edges[j] +
            0.12 * Math.sin(3 * t + phases[0]) +
            0.1 * Math.sin(5 * t + phases[1]) +
            0.06 * Math.cos(7 * t + phases[2]));
        ctx.lineTo(x + Math.cos(t) * r * rx, y + Math.sin(t) * r * ry);
      }
      ctx.closePath();
      fill(c, (a * 1.6) / n);
      if (i % 4 === 0) stroke(c, rand(0.4, 1.5), a * (material?.pattern === 3 ? 0.94 : 0.32));
    }
  }
  function specks(x: number, y: number, rx: number, ry: number, c: string, n = 70, a = 1) {
    for (let i = 0; i < n; i++) {
      const t = rand(0, TAU),
        r = rand() ** 1.6;
      const size = rand(0.24, 2.4) ** 1.3;
      oval(
        x + rx * r * Math.cos(t),
        y + ry * r * Math.sin(t),
        size,
        size * rand(0.4, 1.6),
        c,
        a * rand(0.2, 0.96),
      );
    }
  }
  function flavour(m: Mark, fallback: string) {
    if (m.colour) return palette[m.colour][0];
    if (sculpted) return m.kind === "light" ? "#fffaf0" : mix(ink, paper, 0.28);
    if (m.kind === "trace" && byLightness.length)
      return byLightness[(m.ordinal! + (dark ? 2 : 0)) % byLightness.length];
    return fallback;
  }

  const kit: PaintKit = {
    ctx,
    rand: (lo = 0, hi = 1) => rand(lo, hi),
    setRand: (next) => {
      rand = next;
    },
    edition,
    material,
    paper,
    ink,
    accent,
    stone,
    dark,
    quiet,
    dense,
    marks,
    counts,
    palette,
    layer,
    fill,
    stroke,
    line,
    oval,
    poly,
    box,
    inkLine,
    sweep,
    pool,
    specks,
    flavour,
  };

  function strokes(m: Parameters<typeof touch.paint>[1] & Mark) {
    touch.paint(ctx, m, { material, edition, colour: flavour(m, ink), rand, pressure, record });
  }

  box(0, 0, W, H, paper);
  // Reserve the last finger-width before laying down the wash. No part of
  // the original composition or the separate hand layer is painted over.
  if (model.voice && !model.boundary) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, W, H - 83);
    ctx.clip();
    ctx.translate(W * 0.04, 0);
    ctx.scale(0.92, 0.92);
  }
  // Very thin first pass, lightly streaked and mostly left bare at the top.
  const washColour = dark ? "#416076" : byLightness[1] || "#9c9887";
  // Wording affects the faint underpainting even when two passages mention
  // identical objects. Hold the layout steady across small local edits.
  rand = stream(printSeed + "|ground|" + (model.groundKey ?? model.raw));
  for (let i = 0; i < 12; i++) {
    sweep(
      rand(10, W),
      rand(0, H),
      rand(180, 650),
      rand(15, 150),
      washColour,
      rand(0.018, 0.059) * (material?.wash ?? 1),
      rand(-0.15, 0.15),
    );
  }

  if (model.media && style) {
    renderMultimodal(kit, model.media, style);
    // A two-way wish is an explicit gesture. Suppress incidental text traces
    // and auto-labels when the attachment is the only subject.
    if (!model.autoCaption && marks.some((m) => m.ambivalence || (m.kind !== "trace" && m.kind !== "pause"))) {
      for (const m of marks.slice().sort((a, b) => order(a) - order(b))) {
        rand = stream(printSeed + "|" + m.kind + "|" + m.ordinal);
        layer(0.72, () => {
          if (namedStroke(m)) return strokes(m);
          switch (m.kind) {
            case "mist":
            case "rain":
            case "snow":
            case "wind":
            case "thread":
              return paintSkyAndWeather(kit, m);
            case "mountain":
            case "tree":
            case "sea":
            case "stairs":
            case "wall":
            case "city":
            case "train":
            case "path":
            case "floor":
            case "house":
              return;
          }
          paintShape(kit, m, m.x ?? 500, m.y ?? 520, 128 * m.scale);
        });
      }
    }
  } else {
    if (style) {
      // Explicit artist selection without attached media: add a subtle grammar wash behind text marks.
      rand = stream(printSeed + "|style-wash|" + style.id);
      if (style.grammar === "rinpa_tarashikomi") {
        const gridInk = mix(style.palette.ground, style.palette.ink, 0.2);
        for (let x = 250; x < W; x += 250) inkLine(x, 0, x, H, gridInk, 1, 0.22, 0.35);
      } else if (style.grammar === "ukiyoe_bokashi") {
        for (let band = 0; band < 4; band++) {
          sweep(W * 0.5, 48 + band * 40, W * 0.54, 30, style.palette.accent, 0.14 - band * 0.025, 0);
        }
      } else if (style.grammar === "charcoal_lithograph") {
        specks(W * 0.5, H * 0.5, W * 0.48, H * 0.48, style.palette.ink, 220, 0.22);
      }
    }
    for (const m of marks.slice().sort((a, b) => order(a) - order(b))) {
      // Local streams keep a changed adjective from moving unrelated marks.
      rand = stream(printSeed + "|" + m.kind + "|" + m.ordinal);
      layer(m.transparent ? 0.46 : 1, () => {
        if (namedStroke(m)) return strokes(m);
        switch (m.kind) {
          case "mist":
          case "rain":
          case "snow":
          case "wind":
          case "thread":
            return paintSkyAndWeather(kit, m);
          case "mountain":
            return paintMountain(kit, m);
          case "tree":
            return paintForest(kit, m);
          case "sea":
            return paintSea(kit, m);
          case "stairs":
            return paintStairs(kit, m);
          case "wall":
          case "city":
          case "train":
          case "path":
          case "floor":
          case "house":
            return paintBuildings(kit, m);
        }
        const sky = m.kind === "moon" || m.kind === "sun";
        const bird = m.kind === "bird",
          light = m.kind === "light",
          rhythm = m.kind === "trace";
        const space = m.groupSize!;
        let x =
          (space <= 1 ? 552 : space === 2 ? (m.order === 0 ? 641 : 338) : 206 + ((350 * m.order! + 37) % 640)) +
          rand(-47, 47);
        let y = space <= 1 ? rand(386, 572) : 257 + ((m.order! * 317) % 517) + rand(-56, 56);
        let r = (space <= 1 ? 206 : space < 4 ? 142 : 105) * m.scale;
        if (sky) {
          x = m.ordinal! % 2 ? 286 : 636;
          y = counts.mountain || counts.sea ? 245 : 343;
          r = 129 * m.scale;
        } else if (rhythm) {
          x = space === 1 ? 482 : (m.rhythmX ?? ((m.order! + 1) * 1000) / (space + 1));
          y = 514 + rand(-92, 92);
        } else if (m.kind === "whale") {
          x = 462;
          y = 483;
          r = 231 * m.scale;
        } else if (m.kind === "boat") {
          y = 763;
          r *= 0.58;
        } else if (m.kind === "fish" && counts.sea) {
          y = 783;
        } else if (m.kind === "shoe") {
          x = counts.chair ? 737 : 517;
          y = counts.floor ? 781 : 545;
          r *= 1.06;
        } else if (m.kind === "chair") {
          x = counts.shoe ? 330 : 492;
          y = counts.floor ? 592 : 538;
          r *= 1.24;
        } else if (bird) {
          x = 260;
          y = counts.whale ? 189 : 239;
          r = 41 * m.scale;
        } else if (light) {
          x = 604;
          y = 333;
          r = 23 * m.scale;
        }
        x = m.x ?? x;
        y = m.y ?? (m.up ? 271 : m.down ? 810 : y);
        if (m.kind === "whale" && m.high) y = 299;
        if (edition && !m.x && !m.y && !m.left && !m.right && !m.up && !m.down) {
          const variation = stream("layout|" + edition + "|" + m.kind);
          const shiftX = m.kind === "whale" ? 42 : 105;
          x = clamp(x + variation(-shiftX, shiftX), 120, 880);
          y = clamp(y + variation(-83, 83), 122, 930);
        }
        if (m.upside && sky) y = H - y;
        const copies =
          m.kind === "shoe"
            ? 1
            : m.count === 1 &&
                /幾|成群|群|很多|birds|stars|lights|一片|一堆/.test(m.raw) &&
                (bird || light || m.kind === "fish")
              ? light
                ? 17
                : bird
                  ? 5
                  : 3
              : m.count;
        if (copies > 1) r *= 0.72;
        for (let j = 0; j < copies; j++) {
          const xx = clamp(
            x + (copies > 1 ? (j - (copies - 1) / 2) * Math.min(148, r * 2.82) + rand(-31, 31) : 0),
            43,
            957,
          );
          const yy = y + (copies > 1 ? (j - (copies - 1) / 2) * 26 + rand(-63, 62) : 0);
          const size = r * (copies > 1 ? rand(0.42, 1.12) : 1);
          paintShape(kit, m, xx, yy, size);
          if (m.veil) {
            const wash = palette[m.veil][0];
            pool(xx + size * 0.16, yy, size * 0.86, size * 1.14, wash, 0.8, 14);
          }
        }
      });
    }
  }
  if (model.voice && !model.boundary) {
    ctx.restore();
    // Native 50 ms time bins. A butt cap keeps silent intervals open even
    // beside a loud syllable. The irregular baseline belongs to this draft.
    const beats = model.voice;
    const step = (W - 160) / beats.length;
    const y = (x: number) => H - 43 + 4 * Math.sin(x * 0.015 + edition) + 1.5 * Math.sin(x * 0.04);
    ctx.lineCap = "butt";
    for (let i = 0; i < beats.length; i++) {
      const weight = beats[i];
      if (!weight) continue;
      const x = 80 + i * step;
      line(x, y(x), x + step, y(x + step), ink, 1 + weight * 1.55, 0.45 + 0.05 * weight);
    }
  }
  return { ctx, paper, material, seed: printSeed + "|paper" };
}

function onPaper(canvas: HTMLCanvasElement, { ctx, paper, material, seed }: ReturnType<typeof composeLayer>) {
  finish(ctx, canvas.width, canvas.height, seed, paper, material);
  canvas.dataset.renderer = "canvas2d";
  return canvas;
}
function draw(canvas: HTMLCanvasElement, model: Draft, edition = 0, width = 1500, record: Recording = null) {
  return onPaper(canvas, composeLayer(canvas, model, edition, width, record));
}
// Render only the generated underpainting. The separate hand layer is
// composited at export, and is never passed to a shader or texture filter.
async function drawTactile(canvas: HTMLCanvasElement, model: Draft, edition = 0, width = 1500, record: Recording = null) {
  const layer = composeLayer(canvas, model, edition, width, record);
  const renderer = await AtelierPaper.apply(layer.ctx, rgb(layer.paper), edition, layer.material);
  if (!renderer) return onPaper(canvas, layer);
  canvas.dataset.renderer = renderer;
  return canvas;
}
export default { draw, drawTactile, kubelkaMunkMix: mix };
