// Four original gestures for the paired lessons. Rectified camera scans,
// personal input and marks never enter this small 640 × 320 study surface.
import AtelierBrush from "./brush.js";
import AtelierTouch from "./touch.js";

type Cubic = [number, number, number, number, number, number, number, number];
type Line = [pigment: string, width: number, opacity: number, travel: number, path: Cubic, rest?: number];
interface Sample { x: number; y: number; dx: number; dy: number; pressure: number }

const W = 640,
  H = 320,
  N = W * H;
const night = "#143e48",
  stone = "#325259",
  earth = "#954331",
  red = "#ba4322";
const reed = "#456956",
  gold = "#e2a03c",
  blue = "#3a6379",
  ink = "#182d35";
// Each line gives pigment, spread, opacity, travel time and a cubic through
// the study. An optional last number is a rest after lifting, in ms.
const recipes: Record<string, Line[]> = {
  gather: [
    [blue, 76, 108, 530, [65, 241, 116, 119, 215, 45, 309, 51]],
    [reed, 45, 146, 400, [304, 45, 414, 9, 493, 67, 561, 199]],
    [stone, 42, 188, 395, [148, 245, 218, 275, 312, 290, 424, 259]],
    [night, 59, 224, 570, [97, 248, 149, 158, 201, 108, 298, 143]],
    [ink, 22, 196, 280, [225, 56, 225, 71, 284, 109, 318, 132]],
    [earth, 48, 204, 415, [500, 78, 472, 133, 416, 159, 380, 167]],
    [night, 35, 244, 530, [539, 215, 453, 246, 376, 222, 367, 189]],
    [earth, 43, 174, 410, [221, 246, 294, 198, 322, 236, 332, 191]],
    [gold, 11, 251, 290, [377, 69, 323, 82, 336, 106, 340, 139], 320],
    [red, 17, 249, 440, [296, 184, 313, 173, 313, 168, 324, 165]],
    [red, 7, 238, 180, [361, 128, 369, 147, 353, 132, 352, 153]],
  ],
  layer: [
    [blue, 54, 114, 570, [53, 93, 163, 133, 395, 72, 564, 125]],
    [earth, 43, 151, 460, [46, 113, 157, 129, 222, 114, 359, 126]],
    [stone, 40, 180, 490, [168, 52, 169, 119, 169, 141, 155, 177]],
    [night, 47, 173, 630, [564, 163, 323, 142, 111, 168, 61, 178]],
    [reed, 44, 170, 650, [503, 147, 232, 212, 238, 205, 456, 273]],
    [blue, 23, 162, 450, [324, 177, 166, 204, 205, 219, 329, 258]],
    [ink, 9, 239, 350, [72, 171, 150, 147, 307, 177, 387, 146], 740],
    [red, 24, 222, 395, [120, 129, 154, 141, 214, 132, 277, 143]],
    [gold, 6, 246, 240, [130, 126, 199, 112, 230, 127, 254, 135]],
    [earth, 13, 170, 390, [151, 225, 225, 208, 261, 222, 305, 230]],
    [gold, 6, 228, 240, [202, 232, 228, 232, 231, 235, 280, 232]],
  ],
  brace: [
    [earth, 7, 111, 520, [98, 58, 236, 44, 449, 59, 540, 54], 230],
    [gold, 12, 221, 235, [280, 48, 285, 55, 333, 56, 337, 54], 420],
    [stone, 83, 121, 550, [87, 247, 148, 147, 252, 143, 301, 228]],
    [earth, 72, 118, 440, [565, 188, 400, 170, 422, 188, 341, 243]],
    [night, 60, 233, 810, [65, 252, 125, 182, 283, 130, 314, 250]],
    [ink, 47, 240, 730, [531, 248, 503, 153, 381, 156, 323, 245]],
    [stone, 28, 224, 400, [142, 268, 189, 235, 237, 236, 311, 259]],
    [earth, 19, 208, 390, [464, 224, 437, 258, 366, 282, 337, 254], 410],
    [red, 8, 244, 290, [293, 206, 308, 206, 311, 207, 318, 224]],
  ],
  lift: [
    [earth, 43, 90, 405, [540, 226, 442, 241, 314, 276, 193, 256]],
    [ink, 6, 190, 410, [500, 243, 423, 252, 237, 254, 96, 266]],
    [night, 15, 246, 300, [177, 243, 140, 222, 132, 260, 171, 243], 325],
    [stone, 65, 152, 650, [555, 203, 391, 259, 245, 220, 202, 62]],
    [ink, 47, 255, 930, [544, 202, 315, 256, 267, 148, 221, 45]],
    [ink, 8, 221, 300, [387, 214, 277, 166, 272, 71, 264, 61]],
    [red, 11, 246, 290, [279, 125, 284, 107, 262, 76, 250, 44], 245],
    [earth, 13, 210, 130, [218, 40, 221, 33, 207, 39, 210, 27]],
  ],
};
const unit = (n: number) => Math.min(1, Math.max(0, n));
const pressureLoss = (a: number, grain: number, index: number) =>
  Math.max(0, 0.28 - grain) * (index % 3 ? 1.55 : 0.85) * (1 - 0.002 * a);
const rgb = (hex: string) =>
  hex
    .slice(1)
    .match(/../g)!
    .map((s) => parseInt(s, 16));

function prepare(canvas: HTMLCanvasElement, name: string) {
  const recipe = recipes[name];
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!,
    paper = ctx.createImageData(W, H);
  let seed = 8119;
  const random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
  const dust = new Float32Array(N);
  const tint = name === "lift" ? [240, 215, 194] : [242, 233, 211];
  for (let i = 0; i < N; i++) {
    dust[i] = random();
    const grain = 9 * (dust[i] + random() - 1) + ((i % W) / W - 0.5) * 6;
    for (let c = 0; c < 3; c++) paper.data[4 * i + c] = tint[c] + grain;
    paper.data[4 * i + 3] = 255;
  }
  const time = new Float32Array(N);
  let cursor = 0;
  const contacts = recipe.map(([pigment, width, opacity, travel, path, rest = 78], index) => {
    const steps = 68;
    const samples: Sample[] = [],
      clock = [0];
    let length = 0;
    for (let j = 0; j <= steps; j++) {
      const t = j / steps,
        s = 1 - t;
      const value = (c: number) =>
        s * s * s * path[c] +
        3 * s * s * t * path[c + 2] +
        3 * s * t * t * path[c + 4] +
        t * t * t * path[c + 6];
      const x = value(0),
        y = value(1),
        last = samples.at(-1);
      const dx = x - (last?.x ?? x),
        dy = y - (last?.y ?? y);
      const speed = Math.hypot(dx, dy);
      const pressure =
        AtelierTouch.contact({ weight: index % 3 === 0 ? "heavy" : undefined }, t) *
        (index % 2 ? 0.74 + 0.24 * Math.sin(3 * t) : 1);
      samples.push({ x, y, dx: dx / (speed || 1), dy: dy / (speed || 1), pressure });
      if (j) {
        length += speed * (1 + pressure * 0.55 + 1.3 * Math.exp(-(((t - 0.78) / 0.08) ** 2)));
        clock.push(length);
      }
    }
    samples[0].dx = samples[1].dx;
    samples[0].dy = samples[1].dy;
    const lines = Array.from({ length: 13 }, (_, i) => {
      const straggle = (random() - 0.5) * width * 0.31,
        strand = ((i - 6 + random() * 0.7) * width) / 13;
      const load = opacity * (0.72 + random() * 0.41);
      const liftAt = steps - Math.floor(Math.abs(i - 6) * random() * 1.9);
      return samples.flatMap(({ x, y, dx, dy, pressure }, j) => {
        const spread = strand * pressure + 0.8 * Math.sin(i * 5 + j / 3) + (random() - 0.5);
        return [
          Math.round(x - dy * spread + dx * straggle),
          Math.round(y + dx * spread + dy * straggle),
          j > liftAt
            ? 0
            : Math.min(255, Math.round(load * (0.15 + pressure * 0.89) * (0.89 + 0.2 * random()))),
        ];
      });
    });
    const start = cursor;
    const pivot = name === "brace" && (index === 4 || index === 5) ? 280 : 0;
    time.fill(Infinity);
    const mask = AtelierBrush.maxInkMask(lines, W, H, 0.62 + width / 14, (k, _v, j, t, edge) => {
      const at = (clock[j - 1] * (1 - t) + clock[j] * t) / length;
      time[k] = Math.min(time[k], travel * at + (at > 0.88 ? pivot : 0) + edge * 2);
    });
    // Retain only touched pixels. A rest changes time, never the shape.
    const pixels = [],
      ms = [],
      ink = [];
    for (let k = 0; k < N; k++)
      if (mask[k]) {
        pixels.push(k);
        ms.push(time[k]);
        const grain = dust[k] * 0.7 + dust[k - (k % 3)] * 0.3;
        const broken = pressureLoss(mask[k], grain, index);
        ink.push(unit((mask[k] / 255) * (0.88 + grain * 0.29) - broken));
      }
    cursor += travel + pivot + rest;
    return {
      rgb: rgb(pigment),
      start,
      pixels: Int32Array.from(pixels),
      ms: Float32Array.from(ms),
      ink: Float32Array.from(ink),
    };
  });
  const frame = ctx.createImageData(W, H);
  function draw(t: number) {
    frame.data.set(paper.data);
    for (const mark of contacts) {
      const local = t - mark.start;
      if (local <= 0) break;
      for (let j = 0; j < mark.pixels.length; j++) {
        const i = mark.pixels[j] * 4,
          a = unit((local - mark.ms[j]) / 36) * mark.ink[j];
        if (a) for (let c = 0; c < 3; c++) frame.data[i + c] += (mark.rgb[c] - frame.data[i + c]) * a;
      }
    }
    ctx.putImageData(frame, 0, 0);
  }
  return { duration: cursor, draw };
}
export default { prepare };
