// Offline multimodal analyzers (image, video frames, PCM audio) and 48-master style profiles.
// Zero network access, zero persistent storage, zero external libraries.
"use strict";
const AtelierMedia = (() => {
  const GRID_W = 48;
  const GRID_H = 52;
  const AUDIO_WINDOWS = 32;
  const MAX_IMAGE_BYTES = 24 * 1024 * 1024;
  const MAX_VIDEO_BYTES = 64 * 1024 * 1024;
  const MAX_AUDIO_BYTES = 24 * 1024 * 1024;

  const GRAMMARS = {
    monumental_raindrop: {
      density: 0.92,
      strokeLen: 0.65,
      strokeWidth: 0.72,
      swirl: 0.08,
      contour: 0.45,
      glaze: 0.56,
      maReserve: 0.28,
      hatch: 0.58,
      relief: 0.14,
      labelZh: "巨碑雨點皴",
      labelEn: "Monumental raindrop strokes",
    },
    splash_calligraphic: {
      density: 0.52,
      strokeLen: 1.38,
      strokeWidth: 1.05,
      swirl: 0.22,
      contour: 0.34,
      glaze: 0.48,
      maReserve: 0.56,
      hatch: 0.18,
      relief: 0.05,
      labelZh: "潑墨飛白寫意",
      labelEn: "Splashed calligraphic ink & feibai",
    },
    rinpa_tarashikomi: {
      density: 0.58,
      strokeLen: 0.95,
      strokeWidth: 1.35,
      swirl: 0.18,
      contour: 0.26,
      glaze: 0.72,
      maReserve: 0.46,
      hatch: 0.05,
      relief: 0.12,
      labelZh: "銀箔垂込滴色",
      labelEn: "Silver-foil tarashikomi pooling",
    },
    ukiyoe_bokashi: {
      density: 0.76,
      strokeLen: 1.24,
      strokeWidth: 0.92,
      swirl: 0.12,
      contour: 0.96,
      glaze: 0.38,
      maReserve: 0.3,
      hatch: 0.12,
      relief: 0.08,
      labelZh: "木版暈染與刻線",
      labelEn: "Woodblock bokashi & carved keylines",
    },
    fresco_geometry: {
      density: 0.68,
      strokeLen: 0.88,
      strokeWidth: 1.15,
      swirl: 0.04,
      contour: 0.62,
      glaze: 0.32,
      maReserve: 0.34,
      hatch: 0.1,
      relief: 0.16,
      labelZh: "濕壁粉質色面",
      labelEn: "Matte fresco mineral planes",
    },
    chiaroscuro_impasto: {
      density: 0.82,
      strokeLen: 0.92,
      strokeWidth: 1.22,
      swirl: 0.16,
      contour: 0.42,
      glaze: 0.84,
      maReserve: 0.18,
      hatch: 0.24,
      relief: 0.78,
      labelZh: "明暗罩染厚塗",
      labelEn: "Chiaroscuro glaze & lit impasto",
    },
    swirling_impasto: {
      density: 0.95,
      strokeLen: 1.48,
      strokeWidth: 1.12,
      swirl: 0.92,
      contour: 0.52,
      glaze: 0.66,
      maReserve: 0.14,
      hatch: 0.15,
      relief: 0.88,
      labelZh: "流向旋動厚塗",
      labelEn: "Directional swirling impasto",
    },
    broken_taches: {
      density: 0.88,
      strokeLen: 0.78,
      strokeWidth: 1.06,
      swirl: 0.38,
      contour: 0.28,
      glaze: 0.74,
      maReserve: 0.24,
      hatch: 0.22,
      relief: 0.62,
      labelZh: "碎色並置筆塊",
      labelEn: "Broken chromatic taches",
    },
    north_window_matte: {
      density: 0.66,
      strokeLen: 0.84,
      strokeWidth: 0.95,
      swirl: 0.06,
      contour: 0.32,
      glaze: 0.52,
      maReserve: 0.38,
      hatch: 0.16,
      relief: 0.24,
      labelZh: "北窗柔光啞面",
      labelEn: "Hushed north-window matte",
    },
    charcoal_lithograph: {
      density: 0.84,
      strokeLen: 1.05,
      strokeWidth: 0.85,
      swirl: 0.14,
      contour: 0.82,
      glaze: 0.28,
      maReserve: 0.36,
      hatch: 0.95,
      relief: 0.22,
      labelZh: "石版炭筆排線",
      labelEn: "Lithograph charcoal & hatching",
    },
    raking_bas_relief: {
      density: 0.78,
      strokeLen: 0.72,
      strokeWidth: 1.08,
      swirl: 0.05,
      contour: 0.72,
      glaze: 0.16,
      maReserve: 0.22,
      hatch: 0.38,
      relief: 0.98,
      labelZh: "斜光淺浮雕",
      labelEn: "Raking-light bas-relief",
    },
  };

  function clamp(v, lo = 0, hi = 1) {
    return Math.max(lo, Math.min(hi, v));
  }

  function hexToRgb(hex) {
    const clean = (hex || "#808080").replace("#", "");
    return [
      parseInt(clean.slice(0, 2), 16) || 0,
      parseInt(clean.slice(2, 4), 16) || 0,
      parseInt(clean.slice(4, 6), 16) || 0,
    ];
  }

  function lumaOfHex(hex) {
    const [r, g, b] = hexToRgb(hex);
    return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  }

  function chromaOfHex(hex) {
    const [r, g, b] = hexToRgb(hex);
    return (Math.max(r, g, b) - Math.min(r, g, b)) / 255;
  }

  function grammarForWork(work) {
    if (!work) return "splash_calligraphic";
    const id = work.id || "";
    const preset = work.physical_medium?.medium_preset || "";
    if (preset === "plaster_bas_relief" || id.startsWith("huang-tu-shui-")) return "raking_bas_relief";
    if (preset === "lithograph_laid_paper" || id.startsWith("kathe-kollwitz-")) return "charcoal_lithograph";
    if (preset === "silver_foil_tarashikomi" || id.startsWith("sakai-hoitsu-")) return "rinpa_tarashikomi";
    if (preset === "woodblock_bokashi" || id.startsWith("hokusai-") || id.startsWith("hiroshige-"))
      return "ukiyoe_bokashi";
    if (preset === "buon_fresco_plaster" || id.startsWith("fra-angelico-")) return "fresco_geometry";
    if (
      id.startsWith("fan-kuan-") ||
      id.startsWith("guo-xi-") ||
      id.startsWith("li-tang-") ||
      id.startsWith("jeong-seon-")
    )
      return "monumental_raindrop";
    if (
      id.startsWith("rembrandt-") ||
      id.startsWith("caravaggio-") ||
      id.startsWith("georges-de-la-tour-") ||
      id.startsWith("chardin-") ||
      id.startsWith("millet-")
    )
      return "chiaroscuro_impasto";
    if (
      id.startsWith("van-gogh-") ||
      id.startsWith("munch-") ||
      id.startsWith("chen-cheng-po-") ||
      id.startsWith("turner-")
    )
      return "swirling_impasto";
    if (
      id.startsWith("monet-") ||
      id.startsWith("berthe-morisot-") ||
      id.startsWith("mary-cassatt-") ||
      id.startsWith("cezanne-") ||
      id.startsWith("corot-") ||
      id.startsWith("bruegel-") ||
      id.startsWith("friedrich-")
    )
      return "broken_taches";
    if (
      id.startsWith("vermeer-") ||
      preset === "chalk_matte_oil" ||
      id.startsWith("uemura-shoen-") ||
      id.startsWith("hishida-shunso-")
    )
      return "north_window_matte";
    return "splash_calligraphic";
  }

  function paletteFromWork(work, material) {
    const raw = (work?.palette || []).map((sw) => sw.hex.toUpperCase());
    if (!raw.length) {
      const g = (material?.ground || "#F1E9D7").toUpperCase();
      return {
        ground: g,
        light: g,
        mid: "#8B8170",
        accent: "#B8472F",
        ink: "#1E2B36",
        swatches: ["#1E2B36", "#8B8170", "#B8472F", g],
        isMonochrome: false,
        meanLuma: 0.55,
        colorSpan: 0.5,
      };
    }
    const sorted = raw.slice().sort((a, b) => lumaOfHex(a) - lumaOfHex(b));
    const ink = sorted[0];
    const light = sorted[sorted.length - 1];
    const mids = sorted.slice(1, -1);
    const mid = mids[0] || ink;
    const accent = sorted.slice().sort((a, b) => chromaOfHex(b) - chromaOfHex(a))[0];
    const preset = work?.physical_medium?.medium_preset || "";
    const maxChroma = Math.max(...sorted.map(chromaOfHex));
    const isMonochrome =
      preset === "lithograph_laid_paper" ||
      preset === "plaster_bas_relief" ||
      (maxChroma < 0.22 && (preset === "raw_xuan_ink" || preset === "sized_silk_ink"));
    const darkPalette = lumaOfHex(light) < 0.45;
    const ground =
      preset === "plaster_bas_relief"
        ? "#E6DDC9"
        : preset === "lithograph_laid_paper"
          ? "#EDE6D9"
          : darkPalette
            ? ink
            : light;
    const meanLuma = sorted.reduce((acc, h) => acc + lumaOfHex(h), 0) / sorted.length;
    return {
      ground,
      light,
      mid,
      accent,
      ink,
      swatches: sorted,
      isMonochrome,
      meanLuma,
      colorSpan: lumaOfHex(light) - lumaOfHex(ink),
    };
  }

  function styleProfile(work, material = null) {
    const grammar = grammarForWork(work);
    const spec = GRAMMARS[grammar];
    const palette = paletteFromWork(work, material);
    const seedStr = work?.id || "atelier-default";
    let seed = 2166136261;
    for (let i = 0; i < seedStr.length; i++) {
      seed = Math.imul(seed ^ seedStr.charCodeAt(i), 16777619) >>> 0;
    }
    return {
      id: work?.id || "",
      artist: work?.artist || "",
      title: work?.title || "",
      year: work?.year || "",
      preset: work?.physical_medium?.medium_preset || material?.preset || "raw_xuan_ink",
      grammar,
      strokeStyle: spec,
      palette,
      seed,
    };
  }

  function sobelField(luma, cols, rows) {
    const mag = new Float32Array(cols * rows);
    const theta = new Float32Array(cols * rows);
    let edgeSum = 0;
    let vertSum = 0;
    let horizSum = 0;
    let fx = 0;
    let fy = 0;
    let fWeight = 0;
    for (let y = 0; y < rows; y++) {
      const ym = Math.max(0, y - 1);
      const yp = Math.min(rows - 1, y + 1);
      for (let x = 0; x < cols; x++) {
        const xm = Math.max(0, x - 1);
        const xp = Math.min(cols - 1, x + 1);
        const gx =
          -luma[ym * cols + xm] +
          luma[ym * cols + xp] -
          2 * luma[y * cols + xm] +
          2 * luma[y * cols + xp] -
          luma[yp * cols + xm] +
          luma[yp * cols + xp];
        const gy =
          -luma[ym * cols + xm] -
          2 * luma[ym * cols + x] -
          luma[ym * cols + xp] +
          luma[yp * cols + xm] +
          2 * luma[yp * cols + x] +
          luma[yp * cols + xp];
        const m = Math.min(1, Math.hypot(gx, gy) * 0.5);
        const idx = y * cols + x;
        mag[idx] = m;
        // Contour tangent is perpendicular to the luminance gradient.
        theta[idx] = Math.atan2(gx, -gy);
        edgeSum += m;
        vertSum += Math.abs(gx);
        horizSum += Math.abs(gy);
        const w = m + 0.08 * (1 - luma[idx]);
        fx += (x / Math.max(1, cols - 1)) * w;
        fy += (y / Math.max(1, rows - 1)) * w;
        fWeight += w;
      }
    }
    return {
      mag,
      theta,
      edgeDensity: edgeSum / (cols * rows),
      verticality: vertSum / Math.max(1e-6, vertSum + horizSum),
      focus: fWeight > 1e-6 ? [fx / fWeight, fy / fWeight] : [0.5, 0.5],
    };
  }

  function analyzeImage(rgba, width, height, meta = {}) {
    if (
      !Number.isInteger(width) ||
      !Number.isInteger(height) ||
      width < 1 ||
      height < 1 ||
      !rgba ||
      rgba.length < width * height * 4
    ) {
      throw new RangeError("Invalid image dimensions or RGBA buffer");
    }
    const cols = GRID_W;
    const rows = GRID_H;
    const n = cols * rows;
    const luma = new Float32Array(n);
    const r = new Float32Array(n);
    const g = new Float32Array(n);
    const b = new Float32Array(n);
    let meanLuma = 0;
    let darkCount = 0;
    let warmSum = 0;
    let satSum = 0;
    for (let gy = 0; gy < rows; gy++) {
      const y0 = Math.floor((gy * height) / rows);
      const y1 = Math.max(y0 + 1, Math.floor(((gy + 1) * height) / rows));
      for (let gx = 0; gx < cols; gx++) {
        const x0 = Math.floor((gx * width) / cols);
        const x1 = Math.max(x0 + 1, Math.floor(((gx + 1) * width) / cols));
        let sr = 0,
          sg = 0,
          sb = 0,
          count = 0;
        for (let y = y0; y < Math.min(height, y1); y++) {
          for (let x = x0; x < Math.min(width, x1); x++) {
            const p = (y * width + x) * 4;
            const a = rgba[p + 3] / 255;
            sr += rgba[p] * a + 246 * (1 - a);
            sg += rgba[p + 1] * a + 244 * (1 - a);
            sb += rgba[p + 2] * a + 236 * (1 - a);
            count++;
          }
        }
        const idx = gy * cols + gx;
        const rn = sr / (count * 255);
        const gn = sg / (count * 255);
        const bn = sb / (count * 255);
        const lum = 0.299 * rn + 0.587 * gn + 0.114 * bn;
        r[idx] = rn;
        g[idx] = gn;
        b[idx] = bn;
        luma[idx] = lum;
        meanLuma += lum;
        if (lum < 0.34) darkCount++;
        warmSum += rn - bn;
        satSum += Math.max(rn, gn, bn) - Math.min(rn, gn, bn);
      }
    }
    const edges = sobelField(luma, cols, rows);
    return {
      kind: "image",
      cols,
      rows,
      luma,
      r,
      g,
      b,
      mag: edges.mag,
      theta: edges.theta,
      motion: null,
      focus: edges.focus,
      stats: {
        meanLuma: meanLuma / n,
        darkRatio: darkCount / n,
        warmth: warmSum / n,
        saturation: satSum / n,
        edgeDensity: edges.edgeDensity,
        verticality: edges.verticality,
        motionEnergy: 0,
        maRatio: 0,
      },
      meta: { width, height, ...meta },
    };
  }

  function analyzeVideoFrames(frames, meta = {}) {
    if (!Array.isArray(frames) || frames.length < 2 || frames.length > 12) {
      throw new RangeError("Provide 2 to 12 video frames");
    }
    const parsed = frames.map((f) => analyzeImage(f.rgba, f.width, f.height));
    const cols = GRID_W;
    const rows = GRID_H;
    const n = cols * rows;
    const luma = new Float32Array(n);
    const r = new Float32Array(n);
    const g = new Float32Array(n);
    const b = new Float32Array(n);
    const motion = new Float32Array(n);
    const vx = new Float32Array(n);
    const vy = new Float32Array(n);
    const arc = [];
    for (let i = 0; i < parsed.length; i++) {
      const f = parsed[i];
      let diffEnergy = 0;
      for (let k = 0; k < n; k++) {
        luma[k] += f.luma[k] / parsed.length;
        r[k] += f.r[k] / parsed.length;
        g[k] += f.g[k] / parsed.length;
        b[k] += f.b[k] / parsed.length;
      }
      if (i > 0) {
        const prev = parsed[i - 1];
        for (let y = 0; y < rows; y++) {
          for (let x = 0; x < cols; x++) {
            const k = y * cols + x;
            const d = Math.abs(f.luma[k] - prev.luma[k]);
            motion[k] += d / (parsed.length - 1);
            diffEnergy += d;
            if (x > 0 && x < cols - 1 && y > 0 && y < rows - 1) {
              const dt = f.luma[k] - prev.luma[k];
              const dx = (prev.luma[k + 1] - prev.luma[k - 1]) * 0.5;
              const dy = (prev.luma[k + cols] - prev.luma[k - cols]) * 0.5;
              const den = dx * dx + dy * dy + 0.015;
              vx[k] += clamp((-dt * dx) / den, -1, 1) / (parsed.length - 1);
              vy[k] += clamp((-dt * dy) / den, -1, 1) / (parsed.length - 1);
            }
          }
        }
        arc.push(diffEnergy / n);
      } else {
        arc.push(0);
      }
    }
    const edges = sobelField(luma, cols, rows);
    const candidates = [];
    let meanLuma = 0,
      darkCount = 0,
      warmSum = 0,
      satSum = 0,
      motionSum = 0,
      maxMotion = 0;
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const k = y * cols + x;
        meanLuma += luma[k];
        if (luma[k] < 0.34) darkCount++;
        warmSum += r[k] - b[k];
        satSum += Math.max(r[k], g[k], b[k]) - Math.min(r[k], g[k], b[k]);
        motionSum += motion[k];
        if (motion[k] > maxMotion) maxMotion = motion[k];
      }
    }
    const normM = maxMotion > 1e-4 ? maxMotion : 1;
    for (let y = 1; y < rows - 1; y += 2) {
      for (let x = 1; x < cols - 1; x += 2) {
        const k = y * cols + x;
        const m = motion[k] / normM;
        if (m < 0.16) continue;
        const angle =
          Math.hypot(vx[k], vy[k]) > 0.03 ? Math.atan2(vy[k], vx[k]) : edges.theta[k];
        candidates.push({
          x: x / (cols - 1),
          y: y / (rows - 1),
          dx: Math.cos(angle) * (0.04 + 0.11 * m),
          dy: Math.sin(angle) * (0.04 + 0.11 * m),
          energy: m,
        });
      }
    }
    candidates.sort((a, b) => b.energy - a.energy);
    const motionTrails = candidates.slice(0, 24);
    for (let k = 0; k < n; k++) motion[k] = clamp(motion[k] / normM);
    return {
      kind: "video",
      cols,
      rows,
      luma,
      r,
      g,
      b,
      mag: edges.mag,
      theta: edges.theta,
      motion,
      vx,
      vy,
      arc,
      motionTrails,
      frameCount: frames.length,
      focus: edges.focus,
      stats: {
        meanLuma: meanLuma / n,
        darkRatio: darkCount / n,
        warmth: warmSum / n,
        saturation: satSum / n,
        edgeDensity: edges.edgeDensity,
        verticality: edges.verticality,
        motionEnergy: clamp((motionSum / n) * 5),
        maRatio: 0,
      },
      meta: { frameCount: frames.length, ...meta },
    };
  }

  function goertzelBand(samples, start, len, sampleRate, freqs) {
    let total = 0;
    for (const freq of freqs) {
      if (freq >= sampleRate * 0.48) continue;
      const w = (2 * Math.PI * freq) / sampleRate;
      const coeff = 2 * Math.cos(w);
      let s1 = 0,
        s2 = 0;
      const step = len > 512 ? 2 : 1;
      let count = 0;
      for (let i = 0; i < len; i += step) {
        const s0 = samples[start + i] + coeff * s1 - s2;
        s2 = s1;
        s1 = s0;
        count++;
      }
      const power = Math.max(0, s1 * s1 + s2 * s2 - coeff * s1 * s2) / Math.max(1, count * count);
      total += Math.sqrt(power);
    }
    return total / freqs.length;
  }

  function analyzeAudioPCM(samples, sampleRate, meta = {}) {
    if (!samples || samples.length < 32 || !Number.isFinite(sampleRate) || sampleRate <= 0) {
      throw new RangeError("Invalid audio PCM samples or sampleRate");
    }
    const W = AUDIO_WINDOWS;
    const winLen = Math.max(1, Math.floor(samples.length / W));
    const low = new Float32Array(W);
    const mid = new Float32Array(W);
    const high = new Float32Array(W);
    const rms = new Float32Array(W);
    const zcr = new Float32Array(W);
    const onset = new Float32Array(W);
    let maxBand = 1e-6;
    let maxRms = 1e-6;
    let silentCount = 0;
    let centroidNum = 0;
    let centroidDen = 0;

    for (let i = 0; i < W; i++) {
      const start = i * winLen;
      const len = i === W - 1 ? samples.length - start : winLen;
      let power = 0;
      let crosses = 0;
      for (let j = 0; j < len; j++) {
        const v = samples[start + j];
        if (!Number.isFinite(v)) throw new RangeError("Non-finite audio sample");
        power += v * v;
        if (j > 0 && (samples[start + j - 1] >= 0) !== (v >= 0)) crosses++;
      }
      const rVal = Math.sqrt(power / len);
      rms[i] = rVal;
      zcr[i] = crosses / Math.max(1, len - 1);
      if (rVal < 0.015) silentCount++;
      if (rVal > maxRms) maxRms = rVal;

      const lo = goertzelBand(samples, start, len, sampleRate, [80, 130, 200]);
      const mi = goertzelBand(samples, start, len, sampleRate, [360, 620, 1050]);
      const hi = goertzelBand(samples, start, len, sampleRate, [1900, 2900, 4200]);
      low[i] = lo;
      mid[i] = mi;
      high[i] = hi;
      maxBand = Math.max(maxBand, lo, mi, hi);
      centroidNum += lo * 140 + mi * 680 + hi * 3000;
      centroidDen += lo + mi + hi + 1e-9;
    }
    let maxOnset = 1e-6;
    for (let i = 0; i < W; i++) {
      low[i] = clamp(low[i] / maxBand);
      mid[i] = clamp(mid[i] / maxBand);
      high[i] = clamp(high[i] / maxBand);
      rms[i] = clamp(rms[i] / maxRms);
      const flux = i === 0 ? rms[i] * 0.5 : Math.max(0, rms[i] - rms[i - 1]);
      onset[i] = flux;
      if (flux > maxOnset) maxOnset = flux;
    }
    for (let i = 0; i < W; i++) onset[i] = clamp(onset[i] / maxOnset);

    const maRatio = silentCount / W;
    const centroid = clamp((centroidNum / centroidDen - 140) / 2860);
    const cols = GRID_W;
    const rows = GRID_H;
    const n = cols * rows;
    const luma = new Float32Array(n);
    const r = new Float32Array(n);
    const g = new Float32Array(n);
    const b = new Float32Array(n);
    const motion = new Float32Array(n);
    for (let y = 0; y < rows; y++) {
      const yn = y / (rows - 1);
      for (let x = 0; x < cols; x++) {
        const xn = x / (cols - 1);
        const wi = Math.min(W - 1, Math.floor(xn * W));
        const loE = low[wi] * Math.exp(-(((yn - 0.78) / 0.24) ** 2));
        const miE = mid[wi] * Math.exp(-(((yn - 0.48) / 0.26) ** 2));
        const hiE = high[wi] * Math.exp(-(((yn - 0.2) / 0.2) ** 2));
        const inkLoad = clamp(loE * 0.95 + miE * 0.85 + hiE * 0.72 + onset[wi] * 0.25);
        const idx = y * cols + x;
        luma[idx] = clamp(0.95 - inkLoad * 0.85);
        r[idx] = clamp(0.88 - loE * 0.65 - miE * 0.35 + hiE * 0.08);
        g[idx] = clamp(0.85 - loE * 0.58 - hiE * 0.22);
        b[idx] = clamp(0.8 - miE * 0.42 + loE * 0.08 - hiE * 0.55);
        motion[idx] = clamp(onset[wi] * 0.7 + miE * 0.55);
      }
    }
    const edges = sobelField(luma, cols, rows);
    const duration = samples.length / sampleRate;
    const meanRms = rms.reduce((s, v) => s + v, 0) / W;
    return {
      kind: "audio",
      duration,
      windows: W,
      bands: { low, mid, high, rms, onset, zcr },
      maRatio,
      centroid,
      cols,
      rows,
      luma,
      r,
      g,
      b,
      mag: edges.mag,
      theta: edges.theta,
      motion,
      focus: edges.focus,
      stats: {
        meanLuma: clamp(1 - meanRms * 0.55),
        darkRatio: clamp(meanRms * 0.65),
        warmth: clamp(0.3 - centroid * 0.6, -1, 1),
        saturation: clamp(0.25 + centroid * 0.5),
        edgeDensity: edges.edgeDensity,
        verticality: edges.verticality,
        motionEnergy: meanRms,
        maRatio,
      },
      meta: { duration, sampleRate, ...meta },
    };
  }

  function matchMaster(media, canon, notes) {
    if (!canon?.length) return null;
    const s = media?.stats || {};
    let targetId = "xu-wei-miscellaneous-flowers-1575";
    if (media?.kind === "audio") {
      if (s.maRatio > 0.35) targetId = "ma-yuan-angler-1195";
      else if (media.centroid > 0.58) targetId = "monet-water-lilies-1906";
      else if (media.centroid < 0.28) targetId = "kathe-kollwitz-self-portrait-1915";
      else targetId = "van-gogh-almond-blossom-1890";
    } else if (media?.kind === "video") {
      if (s.motionEnergy > 0.48) targetId = "turner-rain-steam-speed-1844";
      else if (s.darkRatio > 0.45) targetId = "rembrandt-jewish-bride-1667";
      else targetId = "hokusai-great-wave-1831";
    } else {
      if (s.darkRatio > 0.55) targetId = "rembrandt-jewish-bride-1667";
      else if (s.saturation > 0.36 && s.warmth < 0.05) targetId = "hokusai-great-wave-1831";
      else if (s.saturation > 0.32 && s.warmth >= 0.05) targetId = "van-gogh-almond-blossom-1890";
      else if (s.verticality > 0.62 && s.meanLuma < 0.58) targetId = "fan-kuan-travelers-1000";
      else if (s.edgeDensity > 0.32 && s.saturation < 0.14) targetId = "kathe-kollwitz-self-portrait-1915";
      else if (s.meanLuma > 0.72) targetId = "ni-zan-rongxi-studio-1372";
      else targetId = "vermeer-milkmaid-1658";
    }
    const work = canon.find((w) => w.id === targetId) || canon[0];
    return { work, note: notes?.works?.[work.id] || null };
  }

  async function loadImageFile(file) {
    if (!file || file.size > MAX_IMAGE_BYTES) throw new Error("Image exceeds 24 MiB limit");
    const bitmap = await createImageBitmap(file);
    try {
      const longEdge = 256;
      const scale = Math.min(1, longEdge / Math.max(bitmap.width, bitmap.height));
      const w = Math.max(1, Math.round(bitmap.width * scale));
      const h = Math.max(1, Math.round(bitmap.height * scale));
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      ctx.fillStyle = "#f6f4f0";
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(bitmap, 0, 0, w, h);
      const data = ctx.getImageData(0, 0, w, h).data;
      return analyzeImage(data, bitmap.width > 0 ? w : 1, h, {
        name: file.name || "",
        sourceWidth: bitmap.width,
        sourceHeight: bitmap.height,
      });
    } finally {
      bitmap.close();
    }
  }

  function waitEvent(target, event, timeoutMs = 4000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        cleanup();
        reject(new Error("Media timeout: " + event));
      }, timeoutMs);
      const ok = () => {
        cleanup();
        resolve();
      };
      const fail = () => {
        cleanup();
        reject(new Error("Media error"));
      };
      function cleanup() {
        clearTimeout(timer);
        target.removeEventListener(event, ok);
        target.removeEventListener("error", fail);
      }
      target.addEventListener(event, ok, { once: true });
      target.addEventListener("error", fail, { once: true });
    });
  }

  async function loadVideoFile(file) {
    if (!file || file.size > MAX_VIDEO_BYTES) throw new Error("Video exceeds 64 MiB limit");
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    video.src = url;
    try {
      await waitEvent(video, "loadeddata", 8000);
      if (!Number.isFinite(video.duration)) {
        try {
          video.currentTime = 1e6;
          await waitEvent(video, "seeked", 1500);
          video.currentTime = 0;
          await waitEvent(video, "seeked", 1500);
        } catch {
          // Fall back to default 1s sampling window.
        }
      }
      const vw = video.videoWidth || 160;
      const vh = video.videoHeight || 120;
      const scale = Math.min(1, 160 / Math.max(vw, vh));
      const w = Math.max(1, Math.round(vw * scale));
      const h = Math.max(1, Math.round(vh * scale));
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      const rawDur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 1;
      const fracs = [0.08, 0.28, 0.5, 0.72, 0.92];
      const frames = [];
      for (const f of fracs) {
        const t = Math.min(Math.max(0, rawDur * f), Math.max(0, rawDur - 0.02));
        try {
          video.currentTime = t;
          await waitEvent(video, "seeked", 2500);
        } catch {
          // Single-keyframe or non-seekable streams keep the current frame.
        }
        ctx.drawImage(video, 0, 0, w, h);
        frames.push({ rgba: new Uint8ClampedArray(ctx.getImageData(0, 0, w, h).data), width: w, height: h });
      }
      if (frames.length < 2) frames.push(frames[0]);
      return analyzeVideoFrames(frames, {
        name: file.name || "",
        duration: Number.isFinite(video.duration) ? video.duration : 0,
        sourceWidth: vw,
        sourceHeight: vh,
      });
    } finally {
      video.removeAttribute("src");
      video.load();
      URL.revokeObjectURL(url);
    }
  }

  async function loadAudioFile(file) {
    if (!file || file.size > MAX_AUDIO_BYTES) throw new Error("Audio exceeds 24 MiB limit");
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) throw new Error("Web Audio unavailable");
    const ctx = new AudioCtx();
    try {
      const buf = await file.arrayBuffer();
      const decoded = await ctx.decodeAudioData(buf);
      const len = decoded.length;
      const mono = new Float32Array(len);
      const chCount = decoded.numberOfChannels || 1;
      for (let c = 0; c < chCount; c++) {
        const ch = decoded.getChannelData(c);
        for (let i = 0; i < len; i++) mono[i] += ch[i] / chCount;
      }
      return analyzeAudioPCM(mono, decoded.sampleRate, { name: file.name || "" });
    } finally {
      ctx.close().catch(() => {});
    }
  }

  return {
    GRID_W,
    GRID_H,
    AUDIO_WINDOWS,
    GRAMMARS,
    grammarForWork,
    styleProfile,
    analyzeImage,
    analyzeVideoFrames,
    analyzeAudioPCM,
    matchMaster,
    loadImageFile,
    loadVideoFile,
    loadAudioFile,
  };
})();
if (typeof module !== "undefined" && module.exports) module.exports = AtelierMedia;
