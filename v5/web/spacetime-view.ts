// DOM controls and an independent CSS fallback for the WebGL time view.
import S, { type Camera, type DisplayLog, type Geometry } from "./spacetime.js";
import AtelierBrush from "./brush.js";
import * as AtelierMotion from "./motion.js";
import AtelierChronicle from "../core/chronicle.js";
import AtelierReplay from "./replay.js";
import type { Stroke } from "./motion.js";

type Time = ReturnType<ReturnType<typeof AtelierChronicle.timeline<Stroke>>["at"]>;
type Context = CanvasRenderingContext2D;
type Labels = (index: number) => string[];
type Translate = (tw: string, en: string) => string;
type Renderer = ReturnType<typeof AtelierReplay.renderer>;
type Mode = "flat" | "strata" | "orbit";
interface Controls {
  page: HTMLElement;
  title: HTMLElement;
  viewport: HTMLElement;
  canvas: HTMLCanvasElement;
  base: CanvasImageSource | null;
  zh: boolean;
  labels: Labels;
  redraw: ((moment: Time, log: DisplayLog, renderer: Renderer) => void)[];
  flatten(): void;
  drawFloor(floor: Context): void;
  pause(): void;
}
interface Layer {
  sheet: HTMLDivElement;
  ctx: Context;
  stage: number;
  start: number;
  end: number;
  last?: string;
  full?: HTMLCanvasElement;
}

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
const sec = (t: number) => (t / 1000).toFixed(2) + " s";
function add<T extends keyof HTMLElementTagNameMap>(parent: HTMLElement, tag: T, cls: string, text?: string) {
  const node = document.createElement(tag);
  node.className = cls;
  if (text !== undefined) node.textContent = text;
  parent.append(node);
  return node;
}
function button(parent: HTMLElement, cls: string, label: string, action: () => void) {
  const b = add(parent, "button", cls, label);
  b.type = "button";
  b.onclick = action;
  return b;
}
function slider(parent: HTMLElement, label: string, min: number, max: number, step: number,
  value: number, format: (value: number) => string, change: () => void) {
  const wrap = add(parent, "label", "st-range", label);
  const input = add(wrap, "input", "");
  const text = add(wrap, "span", "");
  input.type = "range";
  input.min = String(min);
  input.max = String(max);
  input.step = String(step);
  input.setAttribute("aria-label", label);
  input.oninput = () => {
    text.textContent = format(Number(input.value));
    input.setAttribute("aria-valuetext", text.textContent);
    change();
  };
  input.value = String(value);
  text.textContent = format(value);
  input.setAttribute("aria-valuetext", text.textContent);
  return input;
}

// True isolated layers, never a stack of repeated cumulative screenshots.
function strata(host: HTMLElement, log: DisplayLog, base: CanvasImageSource | null, labels: Labels,
  t: Translate, paint: Renderer) {
  const { header: h, strokes } = log;
  const studio = h.track === "studio",
    entries: Layer[] = [];
  const scale = Math.min(1, 720 / Math.max(h.width, h.height));
  const append = (title: string, stage: number, start: number, end: number) => {
    const sheet = add(host, "div", "st-sheet");
    sheet.style.setProperty("--tint", S.COLORS[stage]);
    add(sheet, "span", "", title);
    const paper = add(sheet, "canvas", "");
    paper.width = Math.round(h.width * scale) || 1;
    paper.height = Math.round(h.height * scale) || 1;
    const ctx = paper.getContext("2d")!;
    ctx.scale(scale, scale);
    entries.push({ sheet, ctx, stage, start, end });
    return ctx;
  };
  if (studio) {
    const ctx = append(t("原稿", "Base"), 0, -1, -1);
    if (base) ctx.drawImage(base, 0, 0);
    else {
      ctx.fillStyle = h.paper;
      ctx.fillRect(0, 0, h.width, h.height);
    }
    const n = Math.min(5, strokes.length);
    for (let group = 0; group < n; group++) {
      const start = Math.floor((group * strokes.length) / n),
        end = Math.floor(((group + 1) * strokes.length) / n);
      const label = start === end - 1 ? String(end) : `${start + 1}–${end}`;
      append(t("手繪 ", "Pen ") + label, 5, start, end - 1);
    }
  } else {
    const p = AtelierReplay.packet(log);
    const [paper, wash, , fine] = AtelierBrush.layers(p);
    const shape = (ghost: number[][], broad: number[][]) =>
      AtelierBrush.layer(AtelierBrush.studyMask({ ...p, ghost, broad }, "broad"), p.colors[2]);
    const sources = [paper, shape(p.ghost, []), shape([], p.broad), wash, fine];
    const bounds = log.source ? [0, 1, 2, 3, 4, 5, strokes.length] : [0, 1, 4, 13, 14, 19, strokes.length];
    for (let i = 0; i < 6; i++) {
      if (bounds[i] === bounds[i + 1]) continue;
      const ctx = append(labels(i)[0], i, bounds[i], bounds[i + 1] - 1);
      if (i < 5) {
        if (i) {
          ctx.beginPath();
          ctx.rect(0, 0, h.width * 0.9, h.height);
          ctx.clip();
        }
        entries.at(-1)!.full = sources[i];
      }
    }
  }
  entries.forEach(({ sheet }, i) => sheet.style.setProperty("--level", String((entries.length - 1) / 2 - i)));
  return (m: Time) => {
    for (const entry of entries) {
      const { sheet, ctx, start, end, stage, full } = entry;
      const active = start <= m.index && m.index <= end;
      sheet.classList.toggle("st-focus", active);
      if (start < 0) continue;
      const drying = log.source && stage === 1 && m.stage === 2 && m.fraction < 0.68;
      const key =
        !log.source || (end < m.index && !drying)
          ? "full"
          : start > m.index
            ? "empty"
            : m.index + "-" + m.elapsed;
      if (entry.last === key) continue;
      entry.last = key;
      ctx.clearRect(0, 0, h.width, h.height);
      if (key === "empty") continue;
      if (stage < 5) {
        ctx.drawImage(key === "full" ? full! : paint.layer!(m, true, stage), 0, 0);
      } else {
        for (let j = start; j <= end && (key === "full" || j <= m.index); j++) {
          const current = key !== "full" && j === m.index;
          AtelierReplay.drawHand(
            ctx,
            strokes[j],
            current ? m.visible : strokes[j].samples.length,
            studio,
            current && m.blend ? AtelierMotion.tip(m) : null,
          );
        }
      }
    }
  };
}

function guides(ctx: Context, view: Camera, slice: number, m: Time, point: { x: number; y: number; z: number },
  dpr: number, w: number, h: number) {
  const project = view.project;
  ctx.clearRect(0, 0, w, h);
  ctx.lineWidth = dpr;
  function line(a: number[], b: number[], color: string, dash = false) {
    ctx.beginPath();
    ctx.setLineDash(dash ? [3 * dpr, 5 * dpr] : []);
    ctx.strokeStyle = color;
    ctx.moveTo(a[0], a[1]);
    ctx.lineTo(b[0], b[1]);
    ctx.stroke();
  }
  const corners: [number, number][] = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ];
  for (let i = 0; i < 4; i++) {
    const a = corners[i],
      b = corners[(i + 1) % 4];
    line(project(...a, 0), project(...a, 1), "#ccdfda66", true);
    line(project(...a, 1), project(...b, 1), "#ccdfda45");
    line(project(...a, slice), project(...b, slice), "#ace7dfb8");
  }
  if (point) {
    const high = project(point.x, point.y, point.z),
      low = project(point.x, point.y, 0);
    ctx.lineWidth = 1.6 * dpr;
    line(high, low, "#fdb086");
    for (const [x, y] of [low, high]) {
      ctx.fillStyle = "#faf2df";
      ctx.strokeStyle = "#843a22";
      ctx.lineWidth = 1.7 * dpr;
      ctx.beginPath();
      ctx.arc(x, y, 4 * dpr, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }
  // Screen-space ruler remains still while orbiting. Its live tick follows
  // the physical Z mapping, including the optional expansion of each gap.
  const pad = 18 * dpr,
    span = h - 2 * pad,
    x = pad;
  line([x, pad], [x, h - pad], "#93afa9");
  for (let i = 0; i <= 10; i++) {
    const y = h - pad - (span * i) / 10;
    line([x, y], [x + (i % 5 ? 4 : 9) * dpr, y], "#93afa9");
  }
  const y = h - pad - span * slice;
  ctx.fillStyle = "#ffbf91";
  ctx.fillRect(x - 3 * dpr, y - 2 * dpr, 15 * dpr, 4 * dpr);
  ctx.font = `${12 * dpr}px system-ui,sans-serif`;
  ctx.textBaseline = "middle";
  ctx.fillText(sec(m.time), x + 16 * dpr, y);
}

function mount({ page, title, viewport, canvas, base, zh, labels, redraw, flatten, drawFloor, pause }: Controls) {
  const t: Translate = (tw, en) => (zh ? tw : en);
  page.querySelectorAll<HTMLButtonElement>(".ar-layer").forEach((b) => {
    b.style.setProperty("--tint", S.COLORS[AtelierChronicle.STAGES.findIndex(s => s === b.dataset.layer)]);
  });
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const modes = add(title, "div", "st-modes");
  modes.setAttribute("role", "group");
  modes.setAttribute("aria-label", t("畫面視角", "View"));
  const toolbar = document.createElement("div");
  toolbar.className = "st-tools";
  page.querySelector(".ar-space")!.after(toolbar);
  const section = add(viewport, "div", "st-section");
  section.setAttribute("aria-hidden", "true");
  const scene = add(viewport, "div", "st-scene");
  const ribbons = add(scene, "canvas", "st-ribbons");
  const hud = add(scene, "canvas", "st-hud");
  hud.setAttribute("aria-hidden", "true");
  ribbons.tabIndex = 0;
  ribbons.setAttribute("role", "img");
  ribbons.setAttribute("aria-keyshortcuts", "ArrowLeft ArrowRight ArrowUp ArrowDown Home");
  const hint = add(
    toolbar,
    "span",
    "st-hint",
    t("拖曳或用方向鍵轉動，輕點筆觸看落點。", "Drag or use arrows to orbit. Tap a stroke to locate it."),
  );
  const info = add(scene, "span", "st-info");
  const notice = add(toolbar, "span", "st-notice");
  notice.setAttribute("role", "status");
  const shift = button(toolbar, "st-shift", t("分層並排", "Side by side"), () => {
    shift.setAttribute("aria-pressed", String(section.classList.toggle("st-spread")));
  });
  shift.setAttribute("aria-pressed", "false");
  const nav = add(toolbar, "div", "st-nav");
  const ma = slider(
    nav,
    t("間距", "Ma spacing"),
    0,
    4,
    0.25,
    1,
    (n) => n + "×",
    () => {
      hover = null;
      render();
    },
  );
  const windowT = slider(
    nav,
    t("時間窗", "Time window"),
    5,
    100,
    5,
    100,
    (n) => n + "%",
    () => render(),
  );
  const pigments = button(nav, "st-pigments", t("顏料色", "Pigment"), () => {
    pigments.setAttribute("aria-pressed", String(pigments.getAttribute("aria-pressed") !== "true"));
    render();
  });
  pigments.setAttribute("aria-pressed", "false");
  button(nav, "st-reset", t("重設視角", "Reset view"), () => {
    resetCamera();
    render();
  });
  const names: [Mode, string][] = [
    ["flat", t("2D 畫布", "2D canvas")],
    ["strata", t("2.5D 地層", "2.5D layers")],
    ["orbit", t("3D 時空", "3D time")],
  ];
  const buttons = names.map(([key, label]) => {
    const b = button(modes, "", label, () => choose(key));
    b.dataset.mode = key;
    return b;
  });
  let log: DisplayLog, renderer: Renderer;
  let mode: Mode = "flat",
    drawing: ReturnType<typeof S.graphics> = null,
    geometry: Geometry | null = null,
    flatLayers: ReturnType<typeof strata> | null = null,
    m: Time | null = null,
    hover: ReturnType<typeof S.hitTest> = null,
    pointer: { id: number; x: number; y: number; drag: boolean } | null = null;
  let azimuth = -0.48,
    elevation = 0.55,
    dpr = 1,
    frame: number | null = null,
    closed = false,
    pendingPick: [number, number] | null = null;
  function resetCamera() {
    azimuth = -0.48;
    elevation = 0.55;
    hover = pointer = pendingPick = null;
  }
  function layout() {
    if (mode !== "orbit") return;
    const w = scene.clientWidth,
      h = scene.clientHeight;
    dpr = clamp(devicePixelRatio || 1, 1, w < 540 ? 1.35 : 1.75);
    const width = Math.round(w * dpr),
      height = Math.round(h * dpr);
    for (const c of [hud, ribbons]) {
      if (c.width !== width) c.width = width;
      if (c.height !== height) c.height = height;
    }
    render();
  }
  function paint() {
    frame = null;
    if (closed || !m || mode !== "orbit" || !drawing || !geometry || !ribbons.width || !ribbons.height) return;
    const scale = Number(ma.value),
      slice = geometry.axis.time(m, scale);
    const w = ribbons.width,
      h = ribbons.height;
    const view = S.camera(w, h, log.header.width / log.header.height, azimuth, elevation);
    if (pendingPick) {
      hover = S.hitTest(geometry, view, scale, pendingPick[0], pendingPick[1], 10 * dpr);
      pendingPick = null;
    }
    const pigment = pigments.getAttribute("aria-pressed") === "true";
    drawing.draw(view, { scale, slice, window: Number(windowT.value) / 100, pigments: pigment, dpr });
    const rows = m.stroke.samples;
    let last = Math.max(0, m.visible - 1);
    if (m.stage !== 5) while (last > 0 && !rows[last][3]) last--;
    const s = AtelierMotion.tip(m) || rows[last],
      entry = geometry.axis.starts[m.index];
    const height = (entry.move + s[2] + entry.wait * scale) / geometry.axis.length(scale);
    const index = hover?.index ?? m.index;
    const stage = AtelierChronicle.STAGES.indexOf(log.strokes[index].stage);
    const selected = hover ?? {
      x: clamp(s[0] / log.header.width, 0, m.stage === 5 ? 1 : 0.9),
      y: clamp(s[1] / log.header.height, 0, 1),
      z: height,
    };
    guides(hud.getContext("2d")!, view, slice, m, selected, dpr, w, h);
    const label =
      log.source && log.header.track !== "studio"
        ? t(`第 ${index + 1} 段`, `Pass ${index + 1}`)
        : t(`第 ${index + 1} 筆`, `Stroke ${index + 1}`);
    info.textContent = labels(stage)[0] + " · " + label;
    info.dataset.stroke = String(index + 1);
    info.dataset.hover = String(!!hover);
    info.style.borderColor = pigment ? AtelierReplay.palette(log.strokes[index]) : S.COLORS[stage];
    ribbons.setAttribute(
      "aria-label",
      t("3D 時空雕塑", "3D time sculpture") + " · " + info.textContent + " · " + hint.textContent,
    );
  }
  function render() {
    if (!closed && mode === "orbit" && frame === null) frame = requestAnimationFrame(paint);
  }
  function choose(next: Mode, message = ""): void {
    if (closed) return;
    hover = pointer = pendingPick = null;
    if (next === "orbit" && !drawing) {
      const compact =
        matchMedia("(pointer: coarse)").matches || innerWidth <= 640 || ((navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? Infinity) <= 4;
      geometry ??= S.mesh(log, compact ? S.LIMITS.mobile : S.LIMITS.desktop, AtelierReplay.palette);
      if (!geometry)
        return choose(
          "strata",
          t("超過本機頂點預算，改用地層剖面。", "Vertex budget exceeded. Showing layers."),
        );
      try {
        const floor = canvas.cloneNode() as HTMLCanvasElement;
        drawFloor(floor.getContext("2d")!);
        drawing = S.graphics(ribbons, geometry, floor);
      } catch {
        drawing = null;
      }
      if (!drawing)
        return choose(
          "strata",
          t("無法使用 WebGL 2，已切換至地層剖面。", "WebGL 2 unavailable. Showing layers."),
        );
      ribbons.dataset.vertices = String(geometry.vertices);
      if (geometry.count < geometry.full) ribbons.dataset.lod = "true";
    }
    mode = next;
    const flat = mode === "flat",
      orbit = mode === "orbit";
    canvas.hidden = !flat;
    section.hidden = mode !== "strata";
    scene.hidden = !orbit;
    buttons.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.mode === mode)));
    page.dataset.view = mode;
    toolbar.hidden = flat;
    nav.hidden = hint.hidden = !orbit;
    shift.hidden = orbit;
    notice.textContent =
      message ||
      (orbit && geometry && geometry.count < geometry.full
        ? t("僅簡化顯示，原始筆跡保留。", "Reduced display detail. Original log intact.")
        : "");
    notice.hidden = !notice.textContent;
    if (flat && m) flatten();
    if (mode === "strata") {
      flatLayers ??= strata(section, log, base, labels, t, renderer);
      if (m) flatLayers(m);
    }
    if (orbit) layout();
  }
  ribbons.addEventListener("webglcontextlost", (e) => {
    e.preventDefault();
    drawing?.destroy();
    drawing = null;
    if (mode === "orbit")
      choose(
        "strata",
        t("繪圖環境已中斷，保留地層剖面。", "Graphics context lost. Layers remain available."),
      );
  });
  function pick(e: PointerEvent) {
    const box = ribbons.getBoundingClientRect();
    pendingPick = [(e.clientX - box.left) * dpr, (e.clientY - box.top) * dpr];
    render();
  }
  ribbons.onpointerdown = (e) => {
    if (e.button !== 0 || pointer) return;
    pause();
    ribbons.setPointerCapture(e.pointerId);
    pointer = { id: e.pointerId, x: e.clientX, y: e.clientY, drag: false };
    hover = pendingPick = null;
  };
  ribbons.onpointermove = (e) => {
    if (pointer) {
      if (pointer.id !== e.pointerId) return;
      if (!pointer.drag && Math.hypot(e.clientX - pointer.x, e.clientY - pointer.y) < 4) return;
      pointer.drag = true;
      azimuth += (e.clientX - pointer.x) * 0.01;
      elevation = clamp(elevation + (e.clientY - pointer.y) * 0.008, 0.14, 1.36);
      pointer.x = e.clientX;
      pointer.y = e.clientY;
      render();
    } else if (e.pointerType !== "touch") pick(e);
  };
  ribbons.onpointerleave = (e) => {
    // Touch dispatches pointerleave immediately after a tap. Keep the
    // projection until the next tap, rotation or change of stroke.
    if (e.pointerType !== "touch") {
      hover = pendingPick = null;
      render();
    }
  };
  ribbons.onpointerup = (e) => {
    if (pointer?.id !== e.pointerId) return;
    if (!pointer.drag) pick(e);
    pointer = null;
  };
  ribbons.onpointercancel = ribbons.onlostpointercapture = (e) => {
    if (pointer?.id === e.pointerId) pointer = null;
  };
  ribbons.onkeydown = (e) => {
    if (e.key === "ArrowLeft") azimuth -= 0.12;
    else if (e.key === "ArrowRight") azimuth += 0.12;
    else if (e.key === "ArrowUp") elevation = clamp(elevation + 0.08, 0.14, 1.36);
    else if (e.key === "ArrowDown") elevation = clamp(elevation - 0.08, 0.14, 1.36);
    else if (e.key === "Home") resetCamera();
    else return;
    e.preventDefault();
    hover = pendingPick = null;
    render();
  };
  // All camera changes are manual. No animation loop on an idle canvas.
  const motion = () => {
    page.dataset.reduced = String(reduced.matches);
  };
  motion();
  reduced.addEventListener?.("change", motion);
  const observer = typeof ResizeObserver === "function" ? new ResizeObserver(layout) : null;
  if (observer) observer.observe(scene);
  else window.addEventListener("resize", layout);
  redraw.push((moment, current, currentPaint) => {
    if (m?.index !== moment.index) hover = pendingPick = null;
    m = moment;
    if (log !== current) {
      const switching = !!log;
      log = current;
      renderer = currentPaint;
      if (switching) {
        drawing?.destroy();
        drawing = geometry = flatLayers = null;
        section.replaceChildren();
        delete ribbons.dataset.lod;
        choose(mode);
        return;
      }
    }
    if (mode === "strata") flatLayers?.(m);
    else if (mode === "orbit") render();
  });
  choose("flat");
  return () => {
    closed = true;
    if (frame !== null) cancelAnimationFrame(frame);
    reduced.removeEventListener?.("change", motion);
    observer?.disconnect();
    window.removeEventListener("resize", layout);
    drawing?.destroy(true);
  };
}
export default { mount };
