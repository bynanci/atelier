// Original local print studies. Render at the export resolution, then let CSS
// scale the same surface for display. No remote assets or copied paintings.
"use strict";
const AtelierPrint = (() => {
  const TAU = Math.PI * 2,
    W = 1000,
    H = 1080;
  const clamp = (n, low, high) => Math.max(low, Math.min(n, high));
  const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const { kubelkaMunkMix: mix } = typeof module !== "undefined" && module.exports
    ? require("./pigment.js") : AtelierPigment;
  const touch = typeof module !== "undefined" ? require("./touch.js") : AtelierTouch;
  const { touches } = typeof module !== "undefined" ? require("./material-data.js") : AtelierMaterialData;
  let _cachedMediaEngine = null;
  function getMediaEngine() {
    if (typeof module !== "undefined" && module.exports) {
      if (!_cachedMediaEngine) _cachedMediaEngine = require("./media.js");
      return _cachedMediaEngine;
    }
    return typeof AtelierMedia !== "undefined" ? AtelierMedia : null;
  }
  function seedOf(label) {
    let state = 382565;
    for (const ch of label) state = Math.imul(state ^ ch.codePointAt(0), 16777619);
    return state;
  }
  function advance(state) {
    return (Math.imul(state, 1664525) + 1013904223) | 0;
  }
  function stream(label) {
    let state = seedOf(label);
    return function rand(lo = 0, hi = 1) {
      state = advance(state);
      return lo + ((hi - lo) * (state >>> 0)) / 4294967296;
    };
  }
  // A multi-scale profile shared by the hill ridges and the edge of a brush.
  function contour(rand, start, end, n, height, decay = 0.57) {
    const a = new Float32Array(n + 1);
    a[0] = start;
    a[n] = end;
    function split(i, j, h) {
      if (j - i < 2) return;
      const mid = (i + j) >> 1;
      a[mid] = (a[i] + a[j]) * 0.5 + rand(-h, h);
      split(i, mid, h * decay);
      split(mid, j, h * decay);
    }
    split(0, n, height);
    return a;
  }

  // Sparse pinholes, changes in pressure and a very small registration drift.
  // Value noise is sampled on the paper, not on the current silhouette.
  function finish(ctx, w, h, seed, paper, material) {
    // Same sequence as stream(seed)(-1, 1), keeping the state in signed i32.
    let state = seedOf(seed);
    function noise() {
      state = advance(state);
      return -1 + (state >>> 0) / 2147483648;
    }
    const [bleed, pigment, skip, softness] = material?.flow ?? [0.62, 1, 0.5, 0.54];
    const [pitch, bias, relief, kind] = material?.support ?? [2.4, 0.6, 0, 0];
    const drying = material?.drying ?? 0.5;
    const seepage = material?.seepage ?? 0.5;
    const smudge = material?.smudge ?? 0.25;
    const roughness = material?.roughness ?? 0.55;
    const drift = 0.22 + bleed * 1.18 + seepage * 0.22,
      lateral = 0.25 + 0.14 * bias;
    const weave = kind === 2 || kind === 6 || kind === 7;
    const thread = weave ? Float32Array.from({ length: Math.max(w, h) }, (_, i) => Math.sin(i * 2.4)) : null;
    const image = ctx.getImageData(0, 0, w, h);
    const src = image.data, base = rgb(paper);
    // Compare whole RGBA pixels in host order. Skip pigment math only when
    // diffusion of this exact ground colour would leave every channel intact.
    const pixels = new Uint32Array(src.buffer, src.byteOffset, w * h);
    const ground = base.every(v => v * 2 * lateral + v * 2 * (0.5 - lateral) === v)
      ? new Uint32Array(Uint8Array.of(...base, 255).buffer)[0] : -1;
    const scale = w / W;
    const fibreX = 1.85 + 0.55 * roughness, fibreY = 1.5 + 0.45 * roughness;
    // The four noise fields and grit are in [-1, 1]. Delay writing a row until
    // even the furthest displaced sample and its north neighbour can't read it.
    const rows = Math.min(h, 2 + Math.ceil((2.1 + fibreY + 0.74) * scale * drift));
    const stride = 4 * w, out = new Uint8ClampedArray(rows * stride);
    function flush(y) {
      const start = (y % rows) * stride;
      src.set(out.subarray(start, start + stride), y * stride);
    }
    function grain(cell) {
      const pitch = Math.max(2, Math.round(cell * scale)),
        cols = Math.ceil(w / pitch) + 1;
      const row = new Float32Array(w);
      const grid = new Float32Array(cols * (Math.ceil(h / pitch) + 1));
      for (let i = 0; i < grid.length; i++) grid[i] = noise();
      return function sample(y) {
        const i = Math.floor(y / pitch) * cols,
          fy = (y % pitch) / pitch;
        for (let a = i, x = 0; x < w; a++, x += pitch) {
          const l = grid[a] + fy * (grid[a + cols] - grid[a]);
          const r = grid[a + 1] + fy * (grid[a + cols + 1] - grid[a + 1]);
          const step = (r - l) / pitch,
            end = Math.min(w, x + pitch);
          for (let j = x; j < end; j++) row[j] = l + (j - x) * step;
        }
        return row;
      };
    }
    const stain = grain(83),
      wash = grain(22),
      salt = grain(5),
      fibre = grain(pitch);
    for (let y = 0; y < h; y++) {
      if (y >= rows) flush(y - rows);
      const a = stain(y),
        b = wash(y),
        c = salt(y),
        d = fibre(y);
      let tuft = 0;
      const marginY = (y / h - 0.5) ** 2;
      for (let x = 0, i = (y % rows) * stride; x < w; x++, i += 4) {
        const grit = noise(),
          fleck = noise();
        tuft = tuft * bias + grit * (1 - bias);
        const dx = (b[x] * 2.3 + c[x] * fibreX + fleck * 0.72) * scale;
        const dy = (a[x] * 2.1 + d[x] * fibreY + grit * 0.74) * scale;
        const sx = clamp(Math.round(x + dx * drift), 0, w - 1),
          sy = clamp(Math.round(y + dy * drift), 0, h - 1);
        const j = (sy * w + sx) * 4;
        const west = sx ? j - 4 : j,
          east = sx + 1 < w ? j + 4 : j;
        const north = sy ? j - 4 * w : j,
          south = sy + 1 < h ? j + 4 * w : j;
        let tooth = grit * (11 + 3.5 * roughness) + fleck * 4 + tuft * 6 + d[x] * 8 + c[x] * 5;
        if (weave) tooth += 3.6 * thread[x] * thread[y];
        else if (kind === 3) tooth = tooth * 0.32 + (x % 136 === 135 || y % 136 === 135 ? 7 : 0);
        else if (kind === 4 || kind === 8) tooth += 5.6 * Math.sin(y * 0.89 + b[x] * 1.1);
        else if (kind === 5 || kind === 9) tooth = tooth * 0.64 + 4.6 * b[x];
        out[i + 3] = src[y * stride + x * 4 + 3];
        if (pixels[j >>> 2] === ground && pixels[west >>> 2] === ground && pixels[east >>> 2] === ground &&
            pixels[north >>> 2] === ground && pixels[south >>> 2] === ground) {
          const shade = (a[x] * 4.6 + b[x] * 5 + tooth) * 0.46 * pigment;
          out[i] = base[0] + shade;
          out[i + 1] = base[1] + shade;
          out[i + 2] = base[2] + shade;
          continue;
        }
        const load =
          (Math.abs(src[j] - base[0]) + Math.abs(src[j + 1] - base[1]) + Math.abs(src[j + 2] - base[2])) /
          765;
        const lift = grit + d[x] * 0.47 + c[x] * 0.22 + b[x] * 0.14 + fleck * 0.23;
        const voids = clamp((lift - 1.68 + skip + 0.14 * roughness) * 1.42, 0, 0.9);
        const margin = Math.sqrt((x / w - 0.5) ** 2 + marginY);
        const diffuse =
          (bleed * (0.18 + 0.14 * seepage + 0.12 * d[x]) + smudge * 0.22 * Math.max(0, c[x] + 0.45)) *
            (1.12 - 0.28 * drying) +
          softness * margin * 0.36;
        const spread = clamp(diffuse, 0, 0.88);
        let slope = 0;
        if (relief)
          for (let k = 0; k < 3; k++)
            slope += src[west + k] + src[north + k] - src[east + k] - src[south + k];
        const charcoalDust = smudge * load * (grit * 5.2 + c[x] * 4.4);
        const shade =
          (a[x] * 4.6 + b[x] * 5 + tooth) * (0.46 + load) * pigment + slope * 0.12 * relief + charcoalDust;
        for (let k = 0; k < 3; k++) {
          const seep =
            (src[east + k] + src[west + k]) * lateral + (src[north + k] + src[south + k]) * (0.5 - lateral);
          const wet = src[j + k] + (seep - src[j + k]) * spread;
          out[i + k] = wet + (base[k] - wet) * voids + shade;
        }
      }
    }
    for (let y = h - rows; y < h; y++) flush(y);
    ctx.putImageData(image, 0, 0);
  }

  function composeLayer(canvas, model, edition, width, record) {
    canvas.width = width;
    canvas.height = Math.round((width * H) / W);
    const ctx = canvas.getContext("2d", { willReadFrequently: true, alpha: false });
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
    const palette = AtelierReading.pigments;
    const printSeed = "atelier|" + edition;
    let rand;
    const pi = Math.PI;
    const setAlpha = (a) => {
      ctx.globalAlpha = clamp(a, 0, 1);
    };
    const layer = (a, fn) => {
      ctx.save();
      setAlpha(ctx.globalAlpha * a);
      fn();
      ctx.restore();
    };
    const fill = (c, a = 1) =>
      layer(a, () => {
        ctx.fillStyle = c;
        ctx.fill();
      });
    function stroke(c, w = 1, a = 1) {
      layer(a, () => {
        ctx.lineWidth = w * pressure;
        ctx.strokeStyle = c;
        ctx.stroke();
      });
    }
    function line(x1, y1, x2, y2, c, w = 1, a = 1) {
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      stroke(c, w, a);
    }
    function oval(x, y, rx, ry, c, a = 1, angle = 0) {
      ctx.beginPath();
      ctx.ellipse(x, y, rx, ry, angle, 0, TAU);
      fill(c, a);
    }
    function poly(points, c, a = 1) {
      ctx.beginPath();
      points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.closePath();
      fill(c, a);
    }
    function box(x, y, w, h, c, a = 1) {
      layer(a, () => {
        ctx.fillStyle = c;
        ctx.fillRect(x, y, w, h);
      });
    }
    function inkLine(x, y, X, Y, c, w = 2, a = 1, jitter = 0.8) {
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
        const sway = (i === 0 || i === n ? 0 : rand(-jitter, jitter) * slowTremor);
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
    function sweep(x, y, rx, ry, c, alpha = 1, angle = 0, dry = false) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(angle);
      const steps = 32,
        feel = contour(rand, 0, 0, steps, ry * (0.28 + 0.24 * roughness) * tooth);
      const eT = Math.max(0.06, entryTaper),
        xT = Math.max(0.08, exitTaper);
      const coneAt = (t) => {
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
    function pool(x, y, rx, ry, c, a = 0.25, n = 13) {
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
    function specks(x, y, rx, ry, c, n = 70, a = 1) {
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
    function flavour(m, fallback) {
      if (m.colour) return palette[m.colour][0];
      if (sculpted) return m.kind === "light" ? "#fffaf0" : mix(ink, paper, 0.28);
      if (m.kind === "trace" && byLightness.length)
        return byLightness[(m.ordinal + (dark ? 2 : 0)) % byLightness.length];
      return fallback;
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
    function mountain(m) {
      const centre = (m.y ?? (counts.sea ? 510 : 590)) + m.ordinal * 70;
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
    function sea(m) {
      const y0 = Math.min(
        995,
        ((m.high ? H - m.y : m.y) ?? (counts.mountain ? 692 : counts.stairs ? 552 : counts.whale ? 751 : 500)) +
          42 * m.ordinal,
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
    function forest(m) {
      const col = flavour(m, ink);
      const count = /森林|樹林|woods|forest|trees|竹林/.test(normalise(m.raw)) ? 44 : m.count;
      const origin = m.high ? 594 : m.low ? 1020 : 864;
      function branch(x, y, a, len, width, depth, tint) {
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
        let distance = count <= 3 ? 1 : (j + 1) / count;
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
    function skyAndWeather(m) {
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
        let a = rand(-120, 1120),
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
    const normalise = (str) => str.toLowerCase();
    function stairs(m) {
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
    function buildings(m) {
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
    function ribbons(m, x, y, r, c) {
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
    // Bend a material's seven loaded hairs onto a short, local path. Keep
    // their dry gaps. Never consume the layout stream of another shape.
    function bentTouch(colour, span, path, { returning = false, lift = false } = {}) {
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
    function tryColour(m) {
      // The existing silhouette clips the trial. Lift before the last
      // light contact. The parent pigment remains visible through the gap.
      bentTouch(palette[m.tentative][0], 0.21, (u, offset) => {
        if (m.kind === "block" || m.kind === "triangle") {
          const x = 1.88 * u - 0.94;
          const edge = m.kind === "block" ? 0.95 : 0.74 + 0.04 * x;
          return [x, edge - 0.085 + offset - 0.055 * x * x];
        }
        const angle = 3.56 - 2.16 * u;
        return [(0.91 + offset) * Math.cos(angle), (0.91 + offset) * Math.sin(angle)];
      }, { lift: true });
    }
    function wish(m, x, y, r, colour) {
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(m.reverseWish ? -r : r, r);
      // Keep the entire first movement identical in the final state.
      bentTouch(colour, 0.38, (u, offset) =>
        [-1.72 + 3.38 * u, -0.09 - 0.32 * Math.sin(pi * u) + offset]);
      if (m.ambivalence === "back")
        bentTouch(colour, 0.22, (u, offset) =>
          [1.56 - 2.68 * u, 0.09 + 0.39 * u - 0.09 * Math.sin(pi * u) + offset], { returning: true });
      ctx.restore();
    }
    // A fragment with no noun keeps its own meter. Repetition repeats the shape.
    function gesture(m, x, y, r, col) {
      if (m.ambivalence) return wish(m, x, y, r, col);
      const letters = Array.from(m.raw.trim());
      const n = Math.min(letters.length, 36),
        g = stream(m.raw + edition);
      const dry = m.kind === "dry" || m.dry;
      const width = r * (dry ? 2.5 : 2.08);
      if (m.wet) pool(x, y, r * 1.55, r * 0.82, col, 0.46);
      if (m.kind === "pause") {
        if (m.order < 0 && marks.some((x) => x.kind !== "pause")) return;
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
        const point = letters[i].codePointAt(0);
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
    function whale(m, x, y, r, col) {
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
    function chair(col) {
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
    function shoe(m, col) {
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
    function key(col, inside) {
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

    function shape(m, x, y, r) {
      const fallbacks = {
        sun: accent,
        moon: dark ? "#f3deae" : "#d45733",
        circle: accent,
        block: accent,
        light: "#ecae44",
        flower: accent,
      };
      const col = flavour(m, m.kind === "window" && m.lit ? "#ebb964" : fallbacks[m.kind] || ink);
      if (m.kind === "whale") return whale(m, x, y, r, col);
      const second = m.second ? palette[m.second][0] : mix(col, paper, 0.42);
      const n = m.kind;
      if (n === "sound") return ribbons(m, x, y, r, col);
      if (["dry", "trace", "pause"].includes(n)) return gesture(m, x, y, r, col);
      if (m.resonant) ribbons(m, x, y, r * 1.08, col);
      if (m.wet) pool(x, y, r * 1.14, r * 0.94, col, 0.26, 16);
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(r, r);
      if (m.upside) ctx.rotate(pi);
      if (m.left) ctx.scale(-1, 1);
      if (n === "chair" || n === "shoe" || n === "key") {
        if (n === "chair") chair(col);
        if (n === "shoe") shoe(m, col);
        if (n === "key") key(col, m.inside);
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
      if (m.tentative) tryColour(m);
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
    function strokes(m) {
      touch.paint(ctx, m, { material, edition, colour: flavour(m, ink), rand, pressure, record });
    }
    const depth = {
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
    const order = (m) =>
      (m.kind === "moon" || m.kind === "sun") && (m.low || m.down || m.upside) ? 8 : (depth[m.kind] ?? 10);
    function hexRgb01(hex) {
      const c = rgb(hex);
      return [c[0] / 255, c[1] / 255, c[2] / 255];
    }
    function mapPigment(lum, cr, cg, cb, st) {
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
    function renderMultimodal(media, st) {
      const g = st.strokeStyle;
      const gr = st.grammar;
      const p = st.palette;
      const { cols, rows, luma, r, g: gv, b: bv, mag, theta } = media;
      const cw = W / cols;
      const ch = H / rows;
      rand = stream("media|" + edition + "|" + st.id + "|" + media.kind);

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

    if (model.media && style) {
      renderMultimodal(model.media, style);
      // A two-way wish is an explicit gesture. Suppress incidental text traces
      // and auto-labels when the attachment is the only subject.
      if (!model.autoCaption && marks.some(m => m.ambivalence || (m.kind !== "trace" && m.kind !== "pause"))) {
        for (const m of marks.slice().sort((a, b) => order(a) - order(b))) {
          rand = stream(printSeed + "|" + m.kind + "|" + m.ordinal);
          layer(0.72, () => {
            if (m.strokes) return strokes(m);
            switch (m.kind) {
              case "mist":
              case "rain":
              case "snow":
              case "wind":
              case "thread":
                return skyAndWeather(m);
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
            shape(m, m.x ?? 500, m.y ?? 520, 128 * m.scale);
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
          if (m.strokes) return strokes(m);
          switch (m.kind) {
            case "mist":
            case "rain":
            case "snow":
            case "wind":
            case "thread":
              return skyAndWeather(m);
            case "mountain":
              return mountain(m);
            case "tree":
              return forest(m);
            case "sea":
              return sea(m);
            case "stairs":
              return stairs(m);
            case "wall":
            case "city":
            case "train":
            case "path":
            case "floor":
            case "house":
              return buildings(m);
          }
          const sky = m.kind === "moon" || m.kind === "sun";
          const bird = m.kind === "bird",
            light = m.kind === "light",
            rhythm = m.kind === "trace";
          const space = m.groupSize;
          let x =
            (space <= 1 ? 552 : space === 2 ? (m.order === 0 ? 641 : 338) : 206 + ((350 * m.order + 37) % 640)) +
            rand(-47, 47);
          let y = space <= 1 ? rand(386, 572) : 257 + ((m.order * 317) % 517) + rand(-56, 56);
          let r = (space <= 1 ? 206 : space < 4 ? 142 : 105) * m.scale;
          if (sky) {
            x = m.ordinal % 2 ? 286 : 636;
            y = counts.mountain || counts.sea ? 245 : 343;
            r = 129 * m.scale;
          } else if (rhythm) {
            x = space === 1 ? 482 : (m.rhythmX ?? ((m.order + 1) * 1000) / (space + 1));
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
            shape(m, xx, yy, size);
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
      const y = x => H - 43 + 4 * Math.sin(x * 0.015 + edition) + 1.5 * Math.sin(x * 0.04);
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

  function onPaper(canvas, { ctx, paper, material, seed }) {
    finish(ctx, canvas.width, canvas.height, seed, paper, material);
    canvas.dataset.renderer = "canvas2d";
    return canvas;
  }
  function draw(canvas, model, edition = 0, width = 1500, record = null) {
    return onPaper(canvas, composeLayer(canvas, model, edition, width, record));
  }
  // Render only the generated underpainting. The separate hand layer is
  // composited at export, and is never passed to a shader or texture filter.
  async function drawTactile(canvas, model, edition = 0, width = 1500, record = null) {
    const layer = composeLayer(canvas, model, edition, width, record);
    const renderer = await AtelierPaper.apply(layer.ctx, rgb(layer.paper), edition, layer.material);
    if (!renderer) return onPaper(canvas, layer);
    canvas.dataset.renderer = renderer;
    return canvas;
  }
  return { draw, drawTactile, kubelkaMunkMix: mix };
})();
if (typeof module !== "undefined" && module.exports) module.exports = AtelierPrint;
