// On-request paper controls for the simulated plate, never the studio pen.
import AtelierChronicle, { type Log } from '../core/chronicle.js'
import type { Stroke } from './motion.js'
import F from './wetfield.js'
import AtelierWetGPU from './wet-gpu.js'
import AtelierFoley from './foley.js'
import AtelierReplay from './replay.js'

type Moment = ReturnType<ReturnType<typeof AtelierChronicle.timeline<Stroke>>['at']>
type PaperEvents = ReturnType<typeof F.validate>
type Material = NonNullable<Parameters<typeof F.source>[1]>
declare const AtelierMaterialData: { physical: Record<string, Material> }
interface Options {
  page: HTMLElement
  viewport: HTMLElement
  canvas: HTMLCanvasElement
  zh: boolean
  raw: Log
  natural: Parameters<typeof F.source>[0]
  packet?: { preset: string }
  pause(): void
  seek(stage: number, position: number): void
  playing(): boolean
  initial?: { duration: number; events: PaperEvents } | null
}

function mount({ page, viewport, canvas, zh, raw, natural, packet, pause, seek, playing, initial }: Options) {
  const t = (tw: string, en: string) => zh ? tw : en;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const clock = AtelierChronicle.timeline(natural);
  if (raw.header.track === "studio" || !packet || clock.items[4].end > 60000) return null;
  const duration = clock.items[4].end;
  const surface = raw.header.surface;
  const material = AtelierMaterialData.physical[packet.preset];
  const details = document.createElement("details");
  details.className = "ar-material";
  details.innerHTML = `
      <summary>${t("濕中濕與紙面聲", "Wet paper & friction")}</summary>
      <p>${t("僅供平面研習。手繪、原紀錄及影片維持原樣。",
        "Flat study only. Hand marks, the v1 record and exports stay unchanged.")}</p>
      <div>
        <label>${t("濕度", "Water")}
          <select class="wf-mode">
            <option value="off">${t("關閉", "Off")}</option>
            <option value="webgl2">${t("紙面 · 半尺寸", "Paper · half size")}</option>
            <option value="webgpu">${t("精細 · 試用 WebGPU", "Full · try WebGPU")}</option>
            <option value="rgba8unorm">WebGPU · RGBA8</option>
            <option value="canvas2d">${t("純畫布", "Canvas only")}</option>
          </select>
        </label>
        <label>${t("精細網格", "GPU grid")}
          <select class="wf-grid" disabled>
            <option value="1">640 × 288</option>
            <option value="2">1280 × 576</option>
            <option value="3">1920 × 864</option>
          </select>
        </label>
        <button class="wf-look" type="button">${t("看主筆", "Main stroke")}</button>
        <button class="wf-sound" type="button" aria-pressed="false">${t("紙面聲", "Friction")}</button>
      </div>
      <div class="wf-events" hidden>
        <button class="wf-dry" type="button">${t("晾乾", "Dry")}</button>
        <button class="wf-blot" type="button">${t("吸水", "Blot")}</button>
        <button class="wf-save" type="button">${t("另存紙面事件", "Save paper events")}</button>
        <button class="wf-load" type="button">${t("讀入紙面事件", "Load paper events")}</button>
        <input hidden type="file" accept=".json">
        <ol></ol>
      </div>
      <small class="wf-backend"></small>
      <small class="wf-status" role="status"></small>`;
  page.append(details);
  const get = <T extends HTMLElement = HTMLButtonElement>(name: string) => details.querySelector<T>(".wf-" + name)!;
  const mode = get<HTMLSelectElement>("mode"), sound = get("sound"), status = get<HTMLElement>("status");
  const grid = get<HTMLSelectElement>("grid");
  const overlay = document.createElement("canvas");
  overlay.className = "wf-plane";
  overlay.hidden = true;
  overlay.setAttribute("aria-hidden", "true");
  viewport.append(overlay);
  const ctx = overlay.getContext("2d")!;
  let events = initial?.duration === duration ? initial.events : [];
  if (initial && initial.duration !== duration)
    status.textContent = t("事件時鐘與本機研習不同，僅顯示原始筆跡。", "Different study clock. Showing strokes only.");
  let field: ReturnType<typeof F.solver> | null = null;
  let src: ReturnType<typeof F.source> | null = null;
  let image: ImageData | null = null;
  let moment: Moment | undefined, log: { source?: Log } | undefined;
  let audio: Awaited<ReturnType<typeof AtelierFoley.create>> | null = null;
  let lastTime: number | null = null;
  let disposed = false, generation = 0, audioJob = 0, busy = false, desired: number | null = null;
  let sourceRoot: Promise<string> | undefined;
  const root = () => sourceRoot ??= AtelierChronicle.serialize(raw)
    .then(data => JSON.parse(data.trimEnd().split("\n").at(-1)!).sha256 as string);
  const inspect = () => !canvas.hidden && log?.source && moment && moment.stage < 5;
  const info = () => {
    const at = inspect() && moment && moment.pause?.stage !== 5 ? F.timeOf(clock, moment) : null;
    const valid = at !== null && at >= 0 && at < duration;
    get("dry").disabled = get("blot").disabled = !valid;
    return valid ? at : null;
  };
  function list() {
    get("save").disabled = !events.length;
    const items = details.querySelector("ol")!;
    items.replaceChildren();
    for (const e of events) {
      const li = document.createElement("li");
      const remove = document.createElement("button");
      remove.type = "button";
      const action = e.kind === "dry" ? t("晾乾", "Dry") : t("吸水", "Blot");
      li.textContent = `${action} · ${(e.at_ms/1000).toFixed(3)} s `;
      remove.textContent = t("移除", "Remove");
      remove.onclick = () => change(null, e.at_ms);
      li.append(remove);
      items.append(li);
    }
  }
  function change(kind: Parameters<typeof F.edit>[1], time = info()) {
    if (time === null) return;
    pause();
    try {
      events = F.edit(events, kind, time, duration);
      status.textContent = "";
      list();
      render(true);
    } catch { status.textContent = t("請先移除一個事件。", "Remove an event first."); }
  }
  function free() {
    desired = null;
    lastTime = null;
    generation++;
    overlay.hidden = true;
    field?.close();
    field = src = image = null;
  }
  function render(force = false) {
    if (!field) return;
    const at = info();
    if (at === null) {
      desired = lastTime = null;
      overlay.hidden = true;
      return;
    }
    if (!force && lastTime !== null && F.steps(at) === F.steps(lastTime)) return;
    lastTime = desired = at;
    pump();
  }
  async function pump() {
    if (busy) return;
    busy = true;
    try {
      while (desired !== null && field) {
        const at = desired, job = generation;
        desired = null;
        try {
          const data = await field.read(at, events);
          if (job !== generation || lastTime === null || !inspect() || !src || !image) continue;
          F.shade(src, data, image.data, F.steps(at)*F.DT);
          ctx.putImageData(image, 0, 0);
          overlay.hidden = false;
          overlay.dataset.tick = String(F.steps(at));
        } catch {
          if (job !== generation || disposed) continue;
          if (field?.name === "canvas2d") {
            free();
            status.textContent = t("回到乾紙。", "Restored dry paper.");
          } else await enable("canvas2d");
        }
      }
    } finally { busy = false; }
  }

  async function enable(preference: string) {
    free();
    const job = generation;
    status.textContent = "";
    get<HTMLDivElement>("events").hidden = preference === "off";
    get<HTMLElement>("backend").textContent = "";
    delete overlay.dataset.tick;
    delete overlay.dataset.backend;
    delete overlay.dataset.float32Filterable;
    const useGPU = preference === 'webgpu' || preference === 'rgba8unorm';
    grid.disabled = !useGPU;
    if (preference === "off") return;
    pause();
    const attempts = useGPU ? ["webgpu", "webgl2", "canvas2d"]
      : preference === "webgl2" ? ["webgl2", "canvas2d"] : ["canvas2d"];
    for (const name of attempts) {
      if (job !== generation) return;
      try {
        if (name === 'webgpu' && !(navigator as Navigator & { gpu?: unknown }).gpu) continue;
        const candidate = F.source(natural, material, name === 'webgpu' ? Number(grid.value) as 1|2|3 : false);
        let engine;
        if (name === "webgpu") {
          // An unavailable or stalled adapter cannot block the local fallback.
          let timer: ReturnType<typeof setTimeout> | undefined, expired = false;
          const request = AtelierWetGPU.gpuField(candidate, preference === "rgba8unorm" ? "rgba8unorm" : "auto", true).then(value => {
            if (expired || job !== generation) { value.close(); return null; }
            return value;
          });
          try {
            engine = await Promise.race([request, new Promise<null>(resolve => {
              timer = setTimeout(() => { expired = true; resolve(null); }, 3200);
            })]);
          } finally { clearTimeout(timer); }
          if (!engine) continue;
          overlay.dataset.float32Filterable = String(engine.float32Filterable);
        } else engine = name === "webgl2" ? AtelierWetGPU.glField(candidate) : F.canvasField(candidate);
        if (job !== generation) { engine.close(); return; }
        src = candidate;
        field = F.solver(src, engine);
        overlay.width = src.w;
        overlay.height = src.h;
        image = ctx.createImageData(src.w, src.h);
        overlay.dataset.backend = field.name;
        if (useGPU && name !== 'webgpu') {
          grid.disabled = true;
          status.textContent = t("精細運算未啟用，改用半尺寸紙面。", "Full grid unavailable. Using half-size paper.");
        }
        get<HTMLElement>("backend").textContent = `${field.name} · ${src.w} × ${src.h} · ` +
          t("每 64 ms 記錄一次材料狀態。按「看主筆」或拖動時間軸。", "64 ms steps. Try Main stroke or scrub.");
        list();
        render(true);
        return;
      } catch { /* Try the next local backend. */ }
    }
    if (job === generation) status.textContent = t("無法啟用濕度。", "Wet view unavailable.");
  }
  function quiet() { audio?.mute(); }
  function stopAudio() {
    audioJob++;
    audio?.close();
    audio = null;
    sound.setAttribute("aria-pressed", "false");
    sound.disabled = reduced.matches;
    sound.textContent = reduced.matches ? t("減少動態 · 靜音", "Reduced motion · muted") : t("紙面聲", "Friction");
  }
  sound.onclick = async () => {
    if (audio || reduced.matches) return stopAudio();
    const id = ++audioJob;
    sound.disabled = true;
    try {
      const value = await AtelierFoley.create(surface.seed);
      if (id !== audioJob || disposed) { value.close(); return; }
      audio = value;
      sound.setAttribute("aria-pressed", "true");
      sound.textContent = t("關閉紙面聲", "Mute friction");
      status.textContent = t("播放研習時才會發聲。", "Sound follows study playback.");
    } catch {
      if (!disposed) status.textContent = t("此裝置不支援紙面聲，已保持靜音。", "Local sound unavailable. Muted.");
    } finally { sound.disabled = reduced.matches; }
  };
  get("look").onclick = () => { pause(); seek(2, 0.52); };
  get("dry").onclick = () => change("dry");
  get("blot").onclick = () => change("blot");
  get("save").onclick = async () => {
    try {
      const text = await F.serialize(await root(), events, duration);
      if (!disposed) AtelierReplay.download(new Blob([text], { type: "application/json" }), "atelier-surface.json");
    } catch { status.textContent = t("無法保存事件。", "Cannot save events."); }
  };
  const input = details.querySelector("input")!;
  get("load").onclick = () => { pause(); input.click(); };
  input.onchange = async () => {
    const file = input.files?.[0];
    if (!file) return;
    input.value = "";
    try {
      if (file.size > 8192) throw Error();
      const value = await F.deserialize(await file.text(), await root(), duration);
      if (disposed) return;
      events = value;
      status.textContent = t("已核對筆跡封印與紙面事件。", "Checked event and stroke digests.");
      list();
      render(true);
    } catch { status.textContent = t("無法核對此事件檔，保留現況。", "Unverified events. No changes."); }
  };
  grid.onchange = mode.onchange = () => enable(mode.value);
  reduced.addEventListener?.("change", stopAudio);
  stopAudio();
  return {
    update(m: Moment, current: Log & {source?: Log}) {
      moment = m;
      log = current;
      if (audio && playing()) {
        if (inspect()) audio.update(m, 1 - surface.dry / 255);
        else quiet();
      }
      render();
    },
    quiet,
    async snapshot() {
      const saved = events;
      return saved.length ? F.serialize(await root(), saved, duration) : null;
    },
    close() {
      disposed = true;
      free();
      stopAudio();
      reduced.removeEventListener?.("change", stopAudio);
      overlay.remove();
    },
  };
}
export default { mount };
