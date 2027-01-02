/** Multimodal image/video/audio painterly transfer passes for paint.ts. */
import { legacyMix as mix } from "../core/engine.js";
import { H, W, clamp, hexRgb01, stream, type Media, type PaintKit, type Style } from "./paint-paper.js";

const pi = Math.PI;

export function mapPigment(lum: number, cr: number, cg: number, cb: number, st: Style) {
  const p = st.palette;
  const t = clamp(1 - lum, 0, 1);
  if (p.isMonochrome) {
    if (t < 0.42) return mix(p.ground, p.mid, t / 0.42);
    return mix(p.mid, p.ink, (t - 0.42) / 0.58);
  }
  const sw = p.swatches;
  const base =
    t < 0.35
      ? mix(p.ground, p.mid, t / 0.35)
      : t < 0.72
        ? mix(p.mid, p.accent, (t - 0.35) / 0.37)
        : mix(p.accent, p.ink, (t - 0.72) / 0.28);
  const sat = Math.max(cr, cg, cb) - Math.min(cr, cg, cb);
  if (sat > 0.14 && sw.length >= 3) {
    let best = base;
    let bestD = 999;
    for (const h of sw) {
      const [sr, sg, sb] = hexRgb01(h);
      const d = (sr - cr) ** 2 + (sg - cg) ** 2 + (sb - cb) ** 2;
      if (d < bestD) {
        bestD = d;
        best = h;
      }
    }
    return mix(base, best, clamp(sat * 0.85, 0.12, 0.62));
  }
  return base;
}

export function renderMultimodal(kit: PaintKit, media: Media, st: Style) {
  const { rand, setRand, edition, inkLine, sweep, pool, specks, box } = kit;
  const g = st.strokeStyle;
  const gr = st.grammar;
  const p = st.palette;
  const { cols, rows, luma, r, g: gv, b: bv, mag, theta } = media;
  const cw = W / cols;
  const ch = H / rows;
  setRand(stream("media|" + edition + "|" + st.id + "|" + media.kind));

  // Pass 1 — Broad atmospheric wash aligned to the master's tonal ground & Ma reserve.
  const cellStep = gr === "fresco_geometry" || gr === "ukiyoe_bokashi" ? 3 : 4;
  for (let gy = 0; gy < rows; gy += cellStep) {
    for (let gx = 0; gx < cols; gx += cellStep) {
      const idx = gy * cols + gx;
      const lum = luma[idx];
      if (lum > 0.92 - g.maReserve * 0.25 && mag[idx] < 0.14) continue;
      const col = mapPigment(lum, r[idx], gv[idx], bv[idx], st);
      const x = (gx + cellStep * 0.5) * cw;
      const y = (gy + cellStep * 0.5) * ch;
      const a = (0.14 + (1 - lum) * 0.28) * (1 - g.maReserve * 0.35);
      if (gr === "rinpa_tarashikomi") {
        pool(x, y, cw * cellStep * 0.85, ch * cellStep * 0.72, col, a * 1.15, 7);
      } else {
        sweep(x, y, cw * cellStep * 0.9, ch * cellStep * 0.62, col, a, theta[idx] * 0.35);
      }
    }
  }

  // Pass 2 — Grammar-specific structural brushwork.
  if (gr === "rinpa_tarashikomi") {
    // Subtle oxidized silver-leaf square seam grid.
    const gridInk = mix(p.ground, p.ink, 0.24);
    for (let x = 200; x < W; x += 200) inkLine(x, 0, x, H, gridInk, 1.1, 0.28, 0.45);
    for (let y = 216; y < H; y += 216) inkLine(0, y, W, y, gridInk, 1.1, 0.28, 0.45);
  }
  if (gr === "ukiyoe_bokashi") {
    // Hand-wiped horizontal bokashi sky & lower horizon bands.
    for (let band = 0; band < 7; band++) {
      const y = 38 + band * 34;
      const alpha = (0.34 - band * 0.042) * 0.85;
      sweep(W * 0.5, y, W * 0.56, 28, p.accent, Math.max(0.04, alpha), rand(-0.02, 0.02));
    }
  }
  if (gr === "fresco_geometry") {
    // Subtle giornata plaster trowel seams.
    inkLine(W * 0.37, 0, W * 0.365, H, mix(p.ground, p.ink, 0.22), 1.4, 0.28, 0.6);
    inkLine(0, H * 0.61, W, H * 0.62, mix(p.ground, p.ink, 0.22), 1.2, 0.22, 0.6);
  }
  if (gr === "raking_bas_relief") {
    // Monochrome elevation heightfield lit by oblique raking angle (26 deg, 22 deg).
    const lx = Math.cos((22 * pi) / 180) * Math.cos((26 * pi) / 180);
    const ly = Math.cos((22 * pi) / 180) * Math.sin((26 * pi) / 180);
    const lz = Math.sin((22 * pi) / 180);
    const hiStone = "#F4EEE0";
    const loStone = "#5B5146";
    for (let gy = 1; gy < rows - 1; gy++) {
      for (let gx = 1; gx < cols - 1; gx++) {
        const idx = gy * cols + gx;
        const hx = (luma[idx + 1] - luma[idx - 1]) * 4.5;
        const hy = (luma[idx + cols] - luma[idx - cols]) * 4.5;
        const norm = 1 / Math.sqrt(hx * hx + hy * hy + 1);
        const dot = clamp((-hx * norm * lx - hy * norm * ly + norm * lz), 0, 1);
        const shade = clamp(dot * 1.15 - 0.15, 0, 1);
        const col = shade > 0.55 ? mix(p.ground, hiStone, (shade - 0.55) / 0.45) : mix(loStone, p.ground, shade / 0.55);
        const x = (gx + 0.5) * cw;
        const y = (gy + 0.5) * ch;
        sweep(x, y, cw * 0.92, ch * 0.72, col, 0.62, theta[idx], false);
      }
    }
    // Subtle clay-knife diagonal modeling marks.
    for (let i = 0; i < 180; i++) {
      const x = rand(20, W - 20);
      const y = rand(20, H - 20);
      const len = rand(18, 52);
      inkLine(x, y, x + len * 0.85, y - len * 0.42, i % 2 ? hiStone : loStone, rand(0.6, 1.5), rand(0.14, 0.34));
    }
  } else {
    const stride = gr === "monumental_raindrop" ? 2 : gr === "splash_calligraphic" ? 3 : 2;
    for (let gy = 1; gy < rows - 1; gy += stride) {
      for (let gx = 1; gx < cols - 1; gx += stride) {
        const idx = gy * cols + gx;
        const lum = luma[idx];
        const m = mag[idx];
        const th = theta[idx];
        const tone = 1 - lum;
        if (gr === "monumental_raindrop" && gy > Math.floor(rows * 0.62) && gy < Math.floor(rows * 0.73)) {
          // Reserved valley mist band between dark foothills and monumental peak.
          if (rand() < 0.72) continue;
        }
        if (tone < g.maReserve * 0.52 && m < 0.16) continue;
        if (rand() > clamp(g.density * (0.42 + tone * 0.7 + m * 0.65), 0.12, 1)) continue;
        const x = (gx + 0.5) * cw + rand(-cw * 0.35, cw * 0.35);
        const y = (gy + 0.5) * ch + rand(-ch * 0.35, ch * 0.35);
        const col = mapPigment(lum, r[idx], gv[idx], bv[idx], st);
        const baseR = cw * g.strokeLen * (0.85 + tone * 0.55);
        const baseW = ch * g.strokeWidth * (0.34 + tone * 0.32);

        if (gr === "monumental_raindrop") {
          inkLine(x, y - baseR * 0.5, x + rand(-2.5, 2.5), y + baseR * 0.5, col, rand(1.4, 3.8), 0.32 + tone * 0.58);
        } else if (gr === "charcoal_lithograph") {
          const dryC = mix(p.ink, p.mid, lum * 0.55);
          sweep(x, y, baseR * 0.95, baseW * 0.72, dryC, 0.25 + tone * 0.62, -0.58 + rand(-0.22, 0.22), true);
          if (tone > 0.32 || m > 0.18) {
            const len = baseR * (1.2 + tone * 0.8);
            inkLine(x - len * 0.5, y - len * 0.35, x + len * 0.5, y + len * 0.35, p.ink, rand(0.9, 2.8), 0.28 + tone * 0.55);
            if (tone > 0.62) {
              inkLine(x - len * 0.4, y + len * 0.35, x + len * 0.4, y - len * 0.35, p.ink, rand(0.7, 2.1), 0.26 + tone * 0.42);
            }
          }
        } else if (gr === "swirling_impasto") {
          const swirlAngle = th + g.swirl * 0.45 * Math.sin(x * 0.013 + y * 0.011);
          sweep(x, y, baseR * 1.45, baseW * 0.78, col, 0.56 + tone * 0.36, swirlAngle, false);
          if (lum > 0.56 && rand() < 0.42) {
            const hi = mix(col, p.light, 0.55);
            sweep(x + rand(-4, 4), y + rand(-4, 4), baseR * 0.95, baseW * 0.34, hi, 0.58, swirlAngle + 0.08, false);
          }
        } else if (gr === "chiaroscuro_impasto") {
          if (lum < 0.42) {
            sweep(x, y, baseR * 1.25, baseW * 1.08, mix(p.ink, col, 0.42), 0.44 + tone * 0.38, th * 0.5);
          } else {
            const warmHi = mix(col, p.light, clamp((lum - 0.42) * 1.25, 0, 0.75));
            sweep(x, y, baseR * 0.88, baseW * 0.82, warmHi, 0.64 + (lum - 0.42) * 0.35, th, false);
          }
        } else if (gr === "broken_taches") {
          const jitterCol = rand() < 0.32 ? mix(col, p.accent, 0.34) : rand() < 0.65 ? col : mix(col, p.light, 0.28);
          sweep(x, y, baseR * 0.86, baseW * 0.68, jitterCol, 0.42 + tone * 0.4, th + rand(-0.4, 0.4), false);
        } else if (gr === "splash_calligraphic") {
          sweep(x, y, baseR * 1.4, baseW * 0.95, col, 0.26 + tone * 0.6, th + rand(-0.32, 0.32), tone < 0.62 || m > 0.24);
        } else if (gr === "ukiyoe_bokashi") {
          const qLum = Math.round(lum * 4) / 4;
          const flatCol = mapPigment(qLum, r[idx], gv[idx], bv[idx], st);
          sweep(x, y, baseR * 1.2, baseW * 0.92, flatCol, 0.72, rand(-0.08, 0.08), false);
        } else if (gr === "rinpa_tarashikomi") {
          pool(x, y, baseR * 0.82, baseW * 1.05, col, 0.22 + tone * 0.42, 6);
        } else if (gr === "fresco_geometry") {
          box(x - cw * 1.1, y - ch * 0.95, cw * 2.2, ch * 1.9, col, 0.48 + tone * 0.32);
        } else {
          // north_window_matte
          sweep(x, y, baseR * 0.92, baseW * 0.88, col, 0.26 + tone * 0.42, th * 0.4 + rand(-0.2, 0.2), rand() < 0.35);
        }
      }
    }
  }

  // Pass 3 — Edge keylines for carving/lithograph/relief grammars.
  if (g.contour > 0.55) {
    const threshold = gr === "ukiyoe_bokashi" ? 0.16 : 0.2;
    for (let gy = 1; gy < rows - 1; gy++) {
      for (let gx = 1; gx < cols - 1; gx++) {
        const idx = gy * cols + gx;
        if (mag[idx] < threshold) continue;
        if (gr !== "ukiyoe_bokashi" && rand() > 0.62) continue;
        const x = (gx + 0.5) * cw;
        const y = (gy + 0.5) * ch;
        const len = cw * (gr === "ukiyoe_bokashi" ? 1.15 : 0.95);
        const th = theta[idx];
        inkLine(
          x - Math.cos(th) * len * 0.5,
          y - Math.sin(th) * len * 0.5,
          x + Math.cos(th) * len * 0.5,
          y + Math.sin(th) * len * 0.5,
          p.ink,
          gr === "ukiyoe_bokashi" ? 2.2 : 1.4,
          clamp(mag[idx] * 1.45, 0.25, 0.88),
        );
      }
    }
  }

  if (gr === "charcoal_lithograph") {
    specks(W * 0.5, H * 0.5, W * 0.48, H * 0.48, p.ink, 360, 0.32);
  }

  // Pass 4 — Modality-specific kinetic video trails & synesthetic audio layers.
  if (media.kind === "video" && media.motionTrails?.length) {
    for (const tr of media.motionTrails) {
      const sx = tr.x * W;
      const sy = tr.y * H;
      const ex = sx + tr.dx * W * 1.45;
      const ey = sy + tr.dy * H * 1.45;
      const col = mix(p.accent, p.ink, 0.35);
      const ang = Math.atan2(ey - sy, ex - sx);
      const dist = Math.hypot(ex - sx, ey - sy);
      sweep((sx + ex) * 0.5, (sy + ey) * 0.5, dist * 0.58, 5 + tr.energy * 14, col, 0.34 + tr.energy * 0.42, ang, true);
      inkLine(sx, sy, ex, ey, p.light, 1.4, 0.35 + tr.energy * 0.45);
    }
  }
  if (media.kind === "audio" && media.bands) {
    const { low, mid, high, onset, rms } = media.bands;
    const winN = media.windows || low.length;
    for (let i = 0; i < winN; i++) {
      const x = 64 + ((W - 128) * i) / Math.max(1, winN - 1);
      if (rms[i] < 0.08) continue; // Keep silent intervals bare (Ma).
      // Bass pools at the lower register.
      if (low[i] > 0.14) {
        pool(x, H * 0.78 + rand(-18, 18), 18 + low[i] * 42, 16 + low[i] * 36, mix(p.ink, p.mid, 0.4), 0.18 + low[i] * 0.34, 6);
      }
      // Mid frequencies drive sweeping horizontal/diagonal brushstrokes.
      if (mid[i] > 0.12) {
        const y = H * 0.48 + Math.sin(i * 0.42 + edition) * 76;
        sweep(x, y, 22 + mid[i] * 56, 4 + mid[i] * 18, mapPigment(1 - mid[i], mid[i], 0.4, 0.3, st), 0.28 + mid[i] * 0.48, rand(-0.45, 0.45), mid[i] < 0.42);
      }
      // High frequencies place fine treble marks in the upper sky.
      if (high[i] > 0.15) {
        const y = H * 0.2 + rand(-36, 42);
        inkLine(x - 10, y + rand(-14, 14), x + 18 + high[i] * 26, y - rand(6, 22), p.accent, 1.2 + high[i] * 2.4, 0.42 + high[i] * 0.46);
      }
      // Percussive transients leave decisive vertical accent touches.
      if (onset[i] > 0.42) {
        inkLine(x, H * 0.32 - onset[i] * 52, x + rand(-8, 8), H * 0.68 + onset[i] * 40, p.ink, 1.4 + onset[i] * 2.2, 0.38 + onset[i] * 0.42);
      }
    }
  }
}
