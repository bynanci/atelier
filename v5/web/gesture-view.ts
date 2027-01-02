// Only the generated layer participates. For each stroke, resolve its actual
// footprint *through* the paper and any foreground object, once. A time map
// then opens each bristle from the contact that made it. No cursor or wipe.
import T from "./touch.js";
import AtelierPrint from "./paint.js";
import { keepMoment } from "./moment.js";

type Model = Parameters<typeof AtelierPrint.draw>[1];
type Pass = Extract<ReturnType<typeof T.score>, { duration: number }> & { inverse: DOMMatrix };
interface Item {
  pass: Pass;
  start: number;
  end: number;
  before: ImageData;
  after: ImageData;
  footprint: ReturnType<typeof footprint>;
}
interface Setup { model: Model; edition: number; sheet: HTMLCanvasElement; cancelled?: () => boolean }

const count = (model: Model) => model.media ? 0 : model.marks.reduce((n, m) => n + (m.strokes || 0), 0);
const available = (model: Model) => count(model) > 0 && count(model) <= 3;

function footprint(before: ImageData, after: ImageData, pass: Pass) {
  const { width, height } = before;
  const src = before.data, dst = after.data;
  const { a, b, c, d, e, f } = pass.inverse;
  const pixels: number[] = [], starts: number[] = [];
  let left = width, right = -1, top = height, bottom = -1;
  // Paper grain can move a bit of pigment just outside the unfiltered
  // footprint. Assign it the nearest bristle's time without adding ink.
  const clock = (x: number, y: number) => {
    const at = (u: number, v: number) => u >= 0 && u < T.W && v >= 0 && v < T.H ? pass.when[v * T.W + u] : Infinity;
    let time = at(x, y);
    if (Number.isFinite(time)) return time;
    for (let r = 1; r <= 24; r++) {
      for (let i = -r; i <= r; i++) time = Math.min(time,
        at(x - r, y + i), at(x + r, y + i), at(x + i, y - r), at(x + i, y + r));
      if (Number.isFinite(time)) return time;
    }
    // On an extremely narrow hair a single output pixel may cover many
    // brush texels. Project onto the closest segment of the actual path.
    let best = Infinity, u = 0;
    for (const p of pass.centre) {
      const dist = (p.x - x) ** 2 + (p.y - y) ** 2;
      if (dist < best) {
        best = dist;
        u = Math.min(1, p.distance / pass.cutoff);
      }
    }
    return u * (pass.duration - pass.hold - 46);
  };
  for (let k = 0; k < src.length; k += 4) {
    if (src[k] === dst[k] && src[k + 1] === dst[k + 1] && src[k + 2] === dst[k + 2]) continue;
    const x = (k / 4) % width, y = Math.floor(k / 4 / width);
    pixels.push(k);
    left = Math.min(x, left); top = Math.min(y, top);
    right = Math.max(x, right); bottom = Math.max(y, bottom);
    starts.push(clock(Math.floor(a * (x + 0.5) + c * (y + 0.5) + e),
                      Math.floor(b * (x + 0.5) + d * (y + 0.5) + f)));
  }
  return {
    draw(frame: ImageData, ms: number) {
      const time = T.elapsed(pass, ms);
      for (let i = 0; i < pixels.length; i++) {
        const offset = pixels[i];
        const u = Math.max(0, Math.min(1, (time - starts[i]) / 46));
        const load = u * u * (3 - 2 * u);
        for (let j = offset; j < offset + 3; j++) frame.data[j] = src[j] + (dst[j] - src[j]) * load;
      }
    },
    box: [left, top, right - left + 1, bottom - top + 1] as const,
    size: pixels.length,
  };
}

async function prepare({ model, edition, sheet, cancelled = () => false }: Setup) {
  if (!available(model)) throw Error("No isolated gesture");
  const { width, height } = sheet;
  const passes: Pass[] = [], items: Item[] = [];
  const read = (c: HTMLCanvasElement) => c.getContext("2d")!.getImageData(0, 0, width, height);
  const render = sheet.dataset.renderer === "canvas2d" ? AtelierPrint.draw : AtelierPrint.drawTactile;
  const scratch = document.createElement("canvas");
  let before: ImageData | undefined, end = 0;
  for (let i = 0; i <= count(model); i++) {
    if (cancelled()) return null;
    let after: ImageData;
    if (i === count(model)) after = read(sheet);
    else {
      await render(scratch, model, edition, width, { index: 0, limit: i, capture: i ? null : passes });
      if (cancelled()) return null;
      if (scratch.dataset.renderer !== sheet.dataset.renderer) throw Error("Paper backend changed");
      after = read(scratch);
    }
    if (i && before) {
      const pass = passes[i - 1];
      const start = end + (i > 1 ? 280 : 0);
      end = start + pass.duration;
      items.push({ pass, start, end, before, after, footprint: footprint(before, after, pass) });
    }
    before = after;
  }
  scratch.width = 1;
  const frame = new ImageData(width, height);
  let previous: Item | null = null, priorContext: CanvasRenderingContext2D | undefined;
  function draw(ctx: CanvasRenderingContext2D, time: number) {
    const item = items.find(s => time <= s.end) ?? items.at(-1)!;
    const ms = Math.max(0, time - item.start);
    const reset = previous !== item || priorContext !== ctx;
    if (reset) frame.data.set(item.before.data);
    previous = item;
    priorContext = ctx;
    if (time >= end) {
      ctx.putImageData(item.after, 0, 0);
      previous = null;
    } else {
      item.footprint.draw(frame, ms);
      if (reset) ctx.putImageData(frame, 0, 0);
      else if (item.footprint.size) ctx.putImageData(frame, 0, 0, ...item.footprint.box);
    }
    return items.indexOf(item);
  }
  return { draw, items, duration: end };
}

async function open({ model, edition, sheet, overlay, zh }: Setup & { overlay?: HTMLCanvasElement; zh: boolean }) {
  const t = (a: string, b: string) => zh ? a : b;
  const dialog = document.createElement("dialog");
  dialog.id = "gesture-view";
  dialog.setAttribute("aria-labelledby", "gesture-title");
  // Static interface only. Descriptions, dates and names never enter HTML.
  dialog.innerHTML = `
      <header><h2 id="gesture-title">${t("看這一筆", "Follow the brush")}</h2>
      <button type="button" id="gesture-close">${t("關閉", "Close")}</button></header>
      <div class="gesture-page"><canvas id="gesture-paper"></canvas><canvas aria-hidden="true"></canvas></div>
      <p role="status">${t("正在比對紙上的落點…", "Locating the marks…")}</p>
      <fieldset disabled>
        <input id="gesture-seek" type="range" min="0" max="1" value="0" step="1" aria-label="${t("落筆時間", "Time in milliseconds")}">
        <div>
          <button type="button" id="gesture-play">${t("播放", "Play")}</button>
          <button type="button" id="gesture-single">${t("只看這筆", "This stroke")}</button>
          <select id="gesture-which" aria-label="${t("選一筆", "Choose a stroke")}"></select>
          <select id="gesture-rate" aria-label="${t("播放速度", "Playback rate")}">
            <option value=".25">¼×</option><option value=".5">½×</option><option value="1" selected>1×</option>
          </select>
          <output for="gesture-seek"></output>
          <button type="button" class="keep-moment" aria-haspopup="dialog">${t("到這裡就好", "Keep this moment")}</button>
        </div>
      </fieldset>`;
  const el = <T extends HTMLElement = HTMLElement>(sel: string) => dialog.querySelector<T>(sel)!;
  const paper = el<HTMLCanvasElement>("canvas"), shadow = el<HTMLCanvasElement>("canvas + canvas");
  for (const c of [paper, shadow]) { c.width = sheet.width; c.height = sheet.height; }
  const ctx = paper.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(sheet, 0, 0);
  // An unmodified copy on its own plane. No gesture filters see the hand.
  if (overlay) shadow.getContext("2d")!.drawImage(overlay, 0, 0);
  const play = el("#gesture-play"), seek = el<HTMLInputElement>("input"), which = el<HTMLSelectElement>("#gesture-which");
  let raf = 0, start: number, time = 0;
  const pause = () => {
    cancelAnimationFrame(raf);
    raf = 0;
    play.textContent = t("播放", "Play");
  };
  const hidden = () => { if (document.hidden) pause(); };
  el(".keep-moment").onclick = () => {
    pause();
    void keepMoment([paper, shadow], zh);
  };
  el("#gesture-close").onclick = () => dialog.close();
  document.addEventListener("visibilitychange", hidden);
  dialog.onclose = () => {
    pause();
    document.removeEventListener("visibilitychange", hidden);
    dialog.remove();
  };
  document.body.append(dialog);
  dialog.showModal();
  try {
    await new Promise(resolve => requestAnimationFrame(resolve));
    const score = await prepare({ model, edition, sheet, cancelled: () => !dialog.open });
    if (!score || !dialog.open) return;
    const { duration, items, draw } = score;
    seek.max = String(duration);
    items.forEach((_, i) => which.add(new Option(t(`第 ${i + 1} 筆`, `Stroke ${i + 1}`), String(i))));
    function show(ms: number) {
      time = Math.max(0, Math.min(duration, ms));
      which.value = String(draw(ctx, time));
      seek.value = String(Math.round(time));
      el<HTMLOutputElement>("output").value = (time / 1000).toFixed(2) + " / " + (duration / 1000).toFixed(2) + " s";
    }
    function run(end: number) {
      start = performance.now();
      play.textContent = t("暫停", "Pause");
      const tick = (now: number) => {
        if (!dialog.open) return pause();
        const next = time + Math.max(0, now - start) * Number(el<HTMLSelectElement>("#gesture-rate").value);
        start = now;
        show(Math.min(next, end));
        if (time >= end) pause();
        else raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    }
    play.onclick = () => {
      if (raf) return pause();
      if (time === duration) show(0);
      run(duration);
    };
    which.onchange = () => { pause(); show(items[Number(which.value)].start); };
    el("#gesture-single").onclick = () => {
      pause();
      const item = items[Number(which.value)];
      show(item.start);
      run(item.end);
    };
    seek.oninput = () => { pause(); show(Number(seek.value)); };
    el<HTMLFieldSetElement>("fieldset").disabled = false;
    el("p").textContent = t("依原話推演這張草稿。手繪留在原位。可拖動時間軸或用方向鍵慢看。",
      "Inferred from your words. Hand marks stay still. Drag the timeline or use the arrow keys.");
    show(0);
  } catch {
    el("p").textContent = t("紙面暫時無法重播。原畫仍在，可關閉後逐句看。", "Replay unavailable. The original draft is intact.");
  }
}
export default { available, prepare, open };
