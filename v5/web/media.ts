import { analyzePCM, AUDIO_WINDOWS } from "../core/audio.js"
import { analyzeWorkPalette, grammarForWork, PAINTING_GRAMMARS as GRAMMARS } from "../core/grammars.js"
import { clamp } from "../core/math.js"
// Local image, video and PCM analysis for Studio. The browser keeps the
// original 48 × 52 sampling grid independently of the CLI raster exporter.
interface Work {
  id: string
  artist?: string
  title?: string
  year?: string
  palette?: { hex: string }[]
  physical_medium?: { medium_preset?: string }
}
type Material = { ground?: string; preset?: string }
type Metadata = { name?: string; sourceWidth?: number; sourceHeight?: number; duration?: number }
type Frame = { rgba: ArrayLike<number>; width: number; height: number }
type Media = ReturnType<typeof analyzeImage> | ReturnType<typeof analyzeVideoFrames> | ReturnType<typeof analyzeAudioPCM>

const GRID_W = 48;
const GRID_H = 52;

const MAX_IMAGE_BYTES = 24 * 1024 * 1024;
const MAX_VIDEO_BYTES = 64 * 1024 * 1024;
const MAX_AUDIO_BYTES = 24 * 1024 * 1024;

function paletteFromWork(work: Work | null, material: Material | null) {
  return analyzeWorkPalette(work, material?.ground || "#F1E9D7");
}

function styleProfile(work: Work | null, material: Material | null = null) {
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

function sobelField(luma: Float32Array, cols: number, rows: number) {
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

function analyzeImage(rgba: ArrayLike<number>, width: number, height: number, meta: Metadata = {}) {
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
    kind: "image" as const,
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

function analyzeVideoFrames(frames: Frame[], meta: Metadata = {}) {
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
    kind: "video" as const,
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

function analyzeAudioPCM(samples: ArrayLike<number>, sampleRate: number, meta: Metadata = {}) {
  const { bands, ma_ratio: maRatio, centroid, spectral_centroid, spectral_flatness, onset_rate } = analyzePCM(samples, sampleRate)
  const { low, mid, high, rms, onset } = bands
  const W = AUDIO_WINDOWS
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
    kind: "audio" as const,
    duration,
    windows: W,
    bands, ma_ratio: maRatio, spectral_centroid, spectral_flatness, onset_rate,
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

function matchMaster<T extends Work, N>(media: Media | null, canon: T[], notes?: { works?: Record<string, N> }) {
  if (!canon?.length) return null;
  const s = media?.stats ?? { darkRatio: 0, saturation: 0, warmth: 0, verticality: 0, meanLuma: 0, edgeDensity: 0, motionEnergy: 0, maRatio: 0 };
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

async function loadImageFile(file: File) {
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
    if (!ctx) throw Error("Canvas2D unavailable");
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

function waitEvent(target: EventTarget, event: string, timeoutMs = 4000) {
  return new Promise<void>((resolve, reject) => {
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

async function loadVideoFile(file: File) {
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
    if (!ctx) throw Error("Canvas2D unavailable");
    const rawDur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 1;
    const fracs = [0.08, 0.28, 0.5, 0.72, 0.92];
    const frames: Frame[] = [];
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

async function loadAudioFile(file: File) {
  if (!file || file.size > MAX_AUDIO_BYTES) throw new Error("Audio exceeds 24 MiB limit");
  const AudioCtx = window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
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

export default {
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
