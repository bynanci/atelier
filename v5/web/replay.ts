// The replay view is deliberately separate from the validated, immutable data.
import C from '../core/chronicle.js'
import { keepMoment } from './moment.js'
import * as AtelierMotion from './motion.js'
import {
  captions,
  drawHand,
  packet,
  palette,
  renderer,
  sec,
  tr,
  workFor,
  type Artwork,
  type Context,
  type Log,
  type Moment,
} from './replay-canvas.js'

type SurfaceSnapshot=NonNullable<Parameters<typeof AtelierSurface.mount>[0]["initial"]>
type Choice={label:string,log:Log,base?:HTMLCanvasElement,originalHand?:HTMLCanvasElement,imported?:boolean,surface?:SurfaceSnapshot|null,button?:HTMLButtonElement}
type Release=(()=>void) & {surface?:()=>Promise<string|null>|null}
interface Controls {zh:boolean,work:Artwork,marks?:Parameters<typeof C.appendMarks>[1],base?:HTMLCanvasElement|null,
 originalHand?:HTMLCanvasElement,attached?:boolean,draw?:(()=>void)|null}
type SurfaceControls=NonNullable<ReturnType<typeof AtelierSurface.mount>>

function element<T extends keyof HTMLElementTagNameMap>(parent:HTMLElement,tag:T,css?:string|null,text?:string) {
  const node = document.createElement(tag);
  if (css) node.className = css;
  if (text !== undefined) node.textContent = text;
  parent.append(node);
  return node;
}
function button(parent:HTMLElement,label:string,fn:()=>void,css?:string) {
  const node = element(parent, "button", css, label);
  node.type = "button";
  node.onclick = fn;
  return node;
}
function download(blob:Blob, name:string) {
  const a = document.createElement("a");
  const url = URL.createObjectURL(blob);
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
function open({ zh, work, marks = [], base = null, originalHand, attached = false, draw = null }:Controls) {
  const t = tr(zh);
  const dialog = element(document.body, "dialog", "ar-replay");
  dialog.setAttribute("aria-labelledby", "ar-title");
  const top = element(dialog, "div", "ar-top");
  const title = element(top, "h2", null, t("逐筆回看", "Replay strokes"));
  title.id = "ar-title";
  const sources = element(top, "div", "ar-sources");
  const close = button(top, "×", () => dialog.close(), "ar-close");
  close.setAttribute("aria-label", t("關閉", "Close"));
  const page = element(dialog, "div", "ar-content");
  if (globalThis.isSecureContext === false)
    element(dialog, "p", "ar-seal", t("區網 HTTP 無法保證網頁來源。請用可信的本機檔案或 HTTPS。",
      "HTTP cannot authenticate this page. Prefer a trusted local copy or HTTPS."));
  const io = element(dialog, "div", "ar-io");
  const seal = element(dialog, "p", "ar-seal");
  const error = element(dialog, "p", "ar-error");
  error.setAttribute("role", "status");
  let dispose:Release = () => {},
    current:Choice,
    token = 0;
  const choices:Choice[] = [];
  const local = base && marks.length;
  if (local && base)
    choices.push({
      label: t("我的手繪", "My marks"),
      log: C.appendMarks(C.studio(base.width, base.height), marks),
      base, originalHand,
    });
  const packet = AtelierStudies[work.id];
  const study = C.study(work, packet);
  if (!base) C.appendMarks(study, marks, packet.colors[2]);
  choices.push({ label: t("站在大師身旁", "Beside the artist"), log: study });
  function show(choice:Choice) {
    token++;
    dispose();
    page.replaceChildren();
    error.textContent = "";
    current = choice;
    seal.textContent = choice.log.root ? "SHA-256 · " + choice.log.root : "";
    for (const entry of choices) {
      entry.button!.setAttribute("aria-pressed", String(choice === entry));
      entry.button!.disabled = choices.length === 1;
    }
    sources.classList.toggle("ar-single", choices.length === 1);
    dispose = player(
      page,
      choice,
      zh,
      attached,
      draw && !choice.imported
        ? () => {
            dialog.close();
            draw();
          }
        : null,
    );
  }
  for (const choice of choices) choice.button = button(sources, choice.label, () => show(choice!));
  const save = button(io, t("儲存筆跡 JSONL", "Save strokes · JSONL"), async () => {
    const job = token;
    error.textContent = "";
    save.disabled = true;
    try {
      const data = await C.serialize(current.log);
      if (job === token) {
        seal.textContent = "SHA-256 · " + JSON.parse(data.trimEnd().split("\n").at(-1)!).sha256;
        download(new Blob([data], { type: "application/x-ndjson" }), "atelier-chronicle.jsonl");
      }
    } catch {
      if (job === token)
        error.textContent = t(
          "無法儲存。請檢查筆跡大小，並在本機檔案或安全連線使用。",
          "Cannot save. Check the size and open the local file or a secure connection.",
        );
    } finally {
      save.disabled = false;
    }
  });
  function imported(log:Log, surface:unknown = null) {
    const label = t("已開啟的筆跡", "Opened strokes");
    let choice = choices.find((v) => v.imported);
    if (!choice) {
      choice = { label,log, imported: true };
      choice.button = button(sources, label, () => show(choice!));
      choices.push(choice);
    }
    choice.log = log;
    choice.surface = (surface ?? null) as SurfaceSnapshot | null;
    show(choice);
  }
  if (typeof AtelierNotebook !== "undefined") AtelierNotebook.mount({
    dialog, zh, active: () => current, show: imported, currentSurface: () => dispose.surface?.() ?? null,
  });
  const input = element(io, "input");
  input.type = "file";
  input.accept = ".jsonl,application/x-ndjson";
  input.hidden = true;
  const load = button(io, t("開啟筆跡", "Open strokes"), () => input.click());
  input.onchange = async () => {
    const file = input.files?.[0];
    if (!file) return;
    input.value = "";
    load.disabled = true;
    const job = ++token;
    try {
      if (file.size > C.MAX_BYTES) throw Error();
      const bytes = await file.arrayBuffer();
      const log = await C.deserialize(
        new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes),
      );
      if (token !== job) return;
      imported(log);
    } catch {
      if (token === job)
        error.textContent = t(
          "無法開啟。請檢查格式、雜湊鏈或 12 MiB 的容量限制。原稿維持不變。",
          "Check the format, hash chain and 12 MiB limit. Your draft is untouched.",
        );
    } finally {
      load.disabled = false;
    }
  };
  element(
    io,
    "small",
    null,
    t(
      "檔案含筆跡、筆壓與時間，不含原圖或文字。雜湊可核對檔案，無法證明執筆者身分。",
      "Files include marks, pressure and timing. Images and text stay out. A checksum cannot identify the person holding the pen.",
    ),
  );
  dialog.addEventListener(
    "close",
    () => {
      token++;
      dispose();
      dialog.remove();
    },
    { once: true },
  );
  show(choices[0]);
  dialog.showModal();
}
function player(page:HTMLElement, choice:Choice, zh:boolean, attached:boolean, draw:(()=>void)|null) {
  const t = tr(zh),
    { log: raw, base } = choice,
    h = raw.header;
  const natural = AtelierMotion.view(raw, AtelierStudies[h.work??""]);
  let log:Log = natural,
    strokes = log.strokes;
  const studio = h.track === "studio";
  const work = workFor(h);
  const names = captions(h, zh);
  const hand = strokes.at(-1)!.origin === "human_marks";
  const title = element(page, "div", "ar-title");
  element(
    title,
    "span",
    "ar-type",
    studio ? t("手繪紀錄", "Hand layer") : t("推演習作", "Simulated study"),
  );
  element(
    title,
    "span",
    null,
    studio
      ? base
        ? t("原稿作底，筆跡按記錄時間重播", "Recorded strokes over the current draft")
        : t("僅手繪層 · 原稿未存入檔案", "Hand layer only · base excluded")
      : (work ? work.artist + " · " + (zh ? work.title : work.en?.title || work.title) : h.work) +
          " · " +
          (h.track === "east_asian"
            ? t("東亞層序", "East Asian exercise")
            : t("西方層序", "Western exercise")) +
          t("，非歷史錄影", " · No historical footage"),
  );
  if (attached)
    element(
      page,
      "small",
      null,
      t(
        "另附的 PNG 保留在原畫面，回看與匯出皆不含手稿影像。",
        "Your attached PNG stays on the original canvas and is excluded from replay and exports.",
      ),
    );
  const space = element(page, "div", "ar-space");
  const viewport = element(space, "div", "ar-view");
  const canvas = element(viewport, "canvas", "ar-paper");
  canvas.width = h.width;
  canvas.height = h.height;
  canvas.setAttribute("role", "img");
  const ctx = canvas.getContext("2d")!;
  let paperControls:SurfaceControls|null = null;
  let paint = renderer(log, base, choice.originalHand);
  const layers = element(space, "div", "ar-layers");
  layers.setAttribute("role", "group");
  layers.setAttribute("aria-label", t("畫層", "Layers"));
  const stageButtons:HTMLButtonElement[] = [];
  let clock = C.timeline(log),
    moment:Moment,
    frame:number|null = null,
    last = 0,
    blank = false;
  function layerLabel(i:number) {
    return names[i === 5 && !hand ? 6 : i];
  }
  for (let i = studio ? 5 : 0; i < 6; i++) {
    const b = button(
      layers,
      "",
      () => {
        pause();
        const item = clock.items.findLast((e) => e.stage === i);
        refresh(item ? item.end : clock.duration, !item, item?.index);
      },
      "ar-layer",
    );
    element(b, "span", null, "0" + (i + 1));
    element(b, "span", null, layerLabel(i)[0]);
    b.dataset.layer = C.STAGES[i];
    stageButtons[i] = b;
  }
  const recipe = element(layers, "div", "ar-recipe");
  const swatches = element(recipe, "div", "ar-swatches");
  const chips = Array.from({ length: 3 }, () => element(swatches, "i"));
  const mix = element(recipe, "span");
  const controls = element(page, "div", "ar-controls");
  const play = button(controls, "", () => (frame === null ? run() : pause()), "ar-play");
  const slider = element(controls, "input", "ar-seek");
  slider.type = "range";
  slider.min = "0";
  slider.step = "1";
  slider.setAttribute("aria-label", t("作畫時間", "Drawing time"));
  const time = element(controls, "output", "ar-time");
  time.setAttribute("aria-live", "off");
  const options = element(controls, "div", "ar-options");
  function select(label:string,values:number[]) {
    const l = element(options, "label", null, label);
    const s = element(l, "select");
    for (const v of values) {
      const opt = element(s, "option", null, v + "×");
      opt.value = String(v);
      opt.selected = v === 1;
    }
    return s;
  }
  if (!studio) {
    const label = element(options, "label", null, t("運筆", "Replay"));
    const mode = element(label, "select", "ar-motion");
    element(mode, "option", null, t("自然運筆", "Brush motion")).value = "natural";
    element(mode, "option", null, t("轉折按住 · 試看", "Hold at turns · trial")).value = "press";
    element(mode, "option", null, t("分句停頓 · 試看", "Varied waits · trial")).value = "phrase";
    element(mode, "option", null, t("筆毫與飛白 · 試看", "Bristle drag & dry gaps · trial")).value = "hairs";
    element(mode, "option", null, t("逐筆紀錄", "Individual records")).value = "records";
    mode.onchange = () => {
      const next = mode.value === "natural" ? natural : mode.value === "records" ? raw :
        AtelierMotion.view(raw, AtelierStudies[h.work??""], mode.value as "press"|"phrase"|"hairs");
      if (next === log) return;
      pause();
      const previous = clock;
      log = next;
      strokes = log.strokes;
      paint = renderer(log, base, choice.originalHand);
      clock = C.timeline(log, Number(ma.value));
      const target = AtelierMotion.remap(moment, previous, clock);
      refresh(target.time, blank, target.index);
    };
  }
  const speed = select(t("速度", "Speed"), [0.25, 0.5, 1, 2, 4, 8]);
  const ma = select(t("停頓", "Pauses"), [0, 0.5, 1, 2, 4]);
  if (studio && base) {
    const keep = button(options, t("到這裡就好", "Keep this moment"), () => {
      if (page.dataset.view !== "flat") return;
      pause();
      void keepMoment([canvas], zh);
    }, "keep-moment");
    keep.setAttribute("aria-haspopup", "dialog");
  }
  const note = element(page, "div", "ar-note");
  const noteIndex = element(note, "strong");
  const caption = element(note, "span");
  if (draw) button(note, t("回去添一筆", "Draw on the page"), draw, "ar-return");
  const description = element(page, "p", "ar-description");
  if (choice.imported)
    description.textContent = t(
      "來源為檔案自述，僅核對內部雜湊。",
      "Origins are self-declared. Only the internal checksum was checked.",
    );
  const redraw:((m:Moment,log:Log,p:typeof paint)=>void)[] = [];
  function refresh(ms:number, empty = false, through?:number) {
    const previous = moment;
    blank = empty;
    moment = clock.at(ms, through);
    const m = moment,
      i = empty ? 5 : m.stage;
    if (
      !canvas.hidden &&
      (previous?.stroke !== m.stroke || previous.elapsed !== m.elapsed || previous.visible !== m.visible)
    )
      paint(ctx, m);
    slider.max = String(clock.duration || Math.max(1, strokes.length - 1));
    slider.value = String(clock.duration ? Math.round(m.time) : m.index);
    const remaining = m.pause ? m.pause.start - m.time : 0;
    const count =
      !studio && log.source
        ? t(`第 ${m.index + 1} 段，共 ${strokes.length} 段`, `Pass ${m.index + 1} of ${strokes.length}`)
        : t(`第 ${m.index + 1} 筆，共 ${strokes.length} 筆`, `Stroke ${m.index + 1} of ${strokes.length}`);
    const status = [
      layerLabel(i)[0],
      count,
      t(
        `停頓 ${sec(m.pause ? remaining : m.wait)} 秒`,
        `Pause ${sec(m.pause ? remaining : m.wait)} seconds`,
      ),
    ].join(" · ");
    slider.setAttribute("aria-valuetext", status);
    canvas.setAttribute("aria-label", status);
    time.textContent = sec(m.time) + " / " + sec(clock.duration) + " s";
    stageButtons.forEach((node, k) => node.setAttribute("aria-pressed", String(i === k)));
    noteIndex.textContent = empty
      ? t("留白", "Open")
      : m.pause
        ? t("間 · ", "Ma · ") + sec(remaining) + " s"
        : count;
    caption.textContent = layerLabel(i)[1];
    const { a, b, ratio } = m.stroke.pigment,
      colour = palette(m.stroke);
    [a, b, colour].forEach((v, k) => {
      chips[k].style.backgroundColor = v;
      chips[k].title = v;
    });
    chips[0].hidden = chips[1].hidden = a === b;
    mix.textContent = (a === b ? "" : `K/M ${(1000 - ratio) / 10} ∶ ${ratio / 10} · `) + colour;
    recipe.hidden = empty;
    for (const fn of redraw) fn(m, log, paint);
    paperControls?.update(m, log);
    if (frame === null)
      play.textContent = m.time >= clock.duration ? t("從頭播放", "Replay") : t("播放", "Play");
  }
  function pause() {
    paperControls?.quiet();
    if(frame!==null)cancelAnimationFrame(frame);
    frame = null;
    play.textContent = moment.time >= clock.duration ? t("從頭播放", "Replay") : t("播放", "Play");
  }
  function tick(now:number) {
    const delta = Math.max(0, now - last);
    last = now;
    refresh(moment.time + delta * Number(speed.value));
    // Compile coverage during the preceding still, leaving the first
    // frame of contact free to show the tip instead of skipping ahead.
    if (moment.pause && moment.pause.stage < 5 && page.dataset.view !== "orbit")
      paint.prepare?.(moment.pause.stage, page.dataset.view === "strata");
    if (moment.time >= clock.duration) pause();
    else frame = requestAnimationFrame(tick);
  }
  function run() {
    if (moment.time >= clock.duration) refresh(0);
    last = performance.now();
    frame = requestAnimationFrame(tick);
    play.textContent = t("暫停", "Pause");
  }
  slider.oninput = () => {
    pause();
    if (clock.duration) refresh(Number(slider.value));
    else refresh(0, false, Math.min(Number(slider.value), strokes.length - 1));
  };
  slider.onkeydown = (e) => {
    if (
      !["ArrowUp", "ArrowRight", "ArrowDown", "ArrowLeft", "Home", "End", "PageUp", "PageDown"].includes(
        e.key,
      )
    )
      return;
    e.preventDefault();
    pause();
    const dir = ["ArrowUp", "ArrowRight", "PageUp"].includes(e.key) ? 1 : -1;
    if (e.key === "Home" || (e.key === "PageDown" && !clock.duration)) refresh(0, false, 0);
    else if (e.key === "End" || (e.key === "PageUp" && !clock.duration)) refresh(clock.duration, !hand);
    else if (e.key.startsWith("Page")) refresh(moment.time + dir * Math.max(1, clock.duration / 10));
    else {
      const next = dir < 0 && moment.pause ? moment.index : moment.index + dir;
      if (next < 0) refresh(0, false, 0);
      else {
        const item = clock.items[Math.min(next, strokes.length - 1)];
        refresh(item.end, false, item.index);
      }
    }
  };
  ma.onchange = () => {
    pause();
    const gap = moment.pause;
    clock = C.timeline(log, Number(ma.value));
    if (gap?.wait) {
      // A change halfway through a pause keeps the playhead halfway
      // through the new gap. Pen motion always uses the original clock.
      const next = clock.items[gap.index];
      const remaining = (gap.start - moment.time) / gap.wait;
      refresh(next.start - remaining * next.wait);
    } else refresh(clock.items[moment.index].start + moment.elapsed, blank, moment.index);
  };
  const onHide = () => {
    if (document.hidden) pause();
  };
  document.addEventListener("visibilitychange", onHide);
  const cleanup:(()=>void)[] = [];
  // Optional views subscribe to this clock. Only an explicit action creates
  // an encoder or GPU context.
  cleanup.push(
    AtelierTimeView.mount({
      page,
      title,
      viewport,
      canvas,
      base:base??null,
      zh,
      labels: layerLabel,
      redraw,
      pause,
      flatten: () => {
        paint(ctx, moment);
        paperControls?.update(moment, log);
      },
      drawFloor: (floor:Context) => paint(floor, clock.at(clock.duration)),
    }),
  );
  cleanup.push(
    AtelierRecorder.mount({
      page,
      base:base??null,
      zh,
      pause,
      // Elapsed-time movies follow the selected player. Each positive
      // step always counts the original records, including all 19 hairs
      // and material passes in a study.
      settings: (stepped) => ({
        log: stepped ? raw : log,
        clock: stepped ? C.timeline(raw, Number(ma.value)) : clock,
        speed: Number(speed.value),
      }),
    }),
  );
  if (!studio && typeof AtelierSurface !== "undefined") {
    paperControls = AtelierSurface.mount({
      page, viewport, canvas, raw, natural, packet: AtelierStudies[h.work??""], pause, zh,
      initial: choice.surface,
      playing: () => frame !== null,
      seek: (stage, u) => {
        const item = clock.items.find(e => e.stage === stage);
        if (item) refresh(item.start + u * (item.end - item.start));
      },
    });
    if (paperControls) cleanup.push(() => paperControls?.close());
  }
  refresh(clock.duration);
  function release() {
    pause();
    document.removeEventListener("visibilitychange", onHide);
    cleanup.forEach((fn) => fn());
  }
  release.surface = () => paperControls?.snapshot() ?? null;
  return release;
}
export default {open,renderer,captions,workFor,palette,download,packet,drawHand}
