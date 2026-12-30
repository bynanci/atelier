// The replay view is deliberately separate from the validated, immutable data.
import C, {type Header, type Log as RawLog} from '../core/chronicle.js'
import {mix} from '../core/engine.js'
import AtelierBrush from './brush.js'
import * as AtelierMotion from './motion.js'
import type {Stroke} from './motion.js'
import type {ink} from './ink.js'
import type {recorder} from './recorder.js'
type Context=CanvasRenderingContext2D
type Artwork={id:string,artist:string,region:string,title:string,en?:{title:string}}
type Clock=ReturnType<typeof C.timeline<Stroke>>
type Moment=ReturnType<Clock["at"]>
type Log=RawLog & {root?:string,source?:RawLog}
type Choice={label:string,log:Log,base?:HTMLCanvasElement,originalHand?:HTMLCanvasElement,imported?:boolean,surface?:unknown,button?:HTMLButtonElement}
type Release=(()=>void) & {surface?:()=>unknown}
interface Controls {zh:boolean,work:Artwork,marks?:Parameters<typeof C.appendMarks>[1],base?:HTMLCanvasElement|null,
 originalHand?:HTMLCanvasElement,attached?:boolean,draw?:(()=>void)|null}
type SurfaceControls={quiet():void,close():void,update(m:Moment,l:Log):void,snapshot():unknown}
type Preset=Parameters<typeof C.study>[1] & AtelierMotion.Packet & {notes:Record<string,string[]>}
declare const AtelierStudies:Record<string,Preset>
declare const AtelierInk:ReturnType<typeof ink>
declare const AtelierRecorder:ReturnType<typeof recorder>
declare const AtelierNotebook:{mount(options:{dialog:HTMLDialogElement,zh:boolean,active:()=>Choice,show:(l:Log,s?:unknown)=>void,currentSurface:()=>unknown}):void}
declare const AtelierSurface:{mount(options:{seek:(stage:number,u:number)=>void,[k:string]:unknown}):SurfaceControls|null}
declare const AtelierTimeView:{mount(options:{drawFloor:(c:Context)=>void,[k:string]:unknown}):()=>void}

const tr = (zh:boolean) => (tw:string, en:string) => (zh ? tw : en);
const sec = (ms:number) => (ms / 1000).toFixed(2);
function surface(w:number, h:number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c.getContext("2d")!;
}
function palette(s:Stroke) {
  const { a, b, ratio } = s.pigment;
  return mix(a, b, ratio / 1000);
}
// Recover the original study packet without consulting the network or a
// particular edition of the catalogue. Study pressure is the coverage byte.
function packet(log:Log) {
  if (log.source) log = log.source;
  const { surface: s, paper } = log.header;
  if(!s)throw Error("Expected a study surface")
  const ink = log.strokes[1],
    wash = log.strokes[13],
    accent = log.strokes[14];
  const path = (stroke:Stroke) => stroke.samples.flatMap(([x, y, , a]) => [x, y, a]);
  return {
    ...s,
    grain: s.grain_milli / 1000,
    field: 32,
    washBox: s.wash_box,
    wash: Uint8Array.from(atob(s.wash), (c) => c.charCodeAt(0)),
    colors: [paper, palette(wash), palette(ink), palette(accent)],
    ghost: log.strokes.slice(1, 4).map(path),
    broad: log.strokes.slice(4, 13).map(path),
    fine: log.strokes.slice(14, 19).map(path),
    radii: [log.strokes[4].radius_100 / 100, accent.radius_100 / 100],
  };
}
function drawHand(ctx:Context, stroke:Stroke, visible:number, studio:boolean, tip:number[]|null = null, from = 0) {
  const rows = stroke.samples,
    ink = stroke.pigment.a;
  if (!visible) return;
  if (!studio) {
    // The collection pen uses one round-joined path. Repeated pressure
    // samples stay in the log but must not turn a single dab into a line.
    const points:[number,number][] = [];
    for (let i = 0; i < visible; i++) {
      const [x, y] = rows[i],
        last = points.at(-1);
      if (!last || x !== last[0] || y !== last[1]) points.push([x, y]);
    }
    if (tip && (tip[0] !== points.at(-1)![0] || tip[1] !== points.at(-1)![1])) points.push([tip[0], tip[1]]);
    AtelierBrush.drawMark(ctx, points, ink);
    return;
  }
  // Match the studio's original dab and independent round caps exactly.
  ctx.strokeStyle = ctx.fillStyle = ink;
  ctx.lineCap = "round";
  ctx.lineWidth = 6;
  if (!from) {
    ctx.beginPath();
    ctx.arc(rows[0][0], rows[0][1], 3, 0, Math.PI * 2);
    ctx.fill();
  }
  for (let i = Math.max(1, from); i < visible; i++) {
    ctx.beginPath();
    ctx.moveTo(rows[i - 1][0], rows[i - 1][1]);
    ctx.lineTo(rows[i][0], rows[i][1]);
    ctx.stroke();
  }
  const last = rows[visible - 1];
  if (tip && (tip[0] !== last[0] || tip[1] !== last[1])) {
    ctx.beginPath();
    ctx.moveTo(last[0], last[1]);
    ctx.lineTo(tip[0], tip[1]);
    ctx.stroke();
  }
}
function renderer(log:Log, base:HTMLCanvasElement|null = null, originalHand?:HTMLCanvasElement) {
  const { header: h, strokes } = log,
    { width: w, height: height } = h;
  const studio = h.track === "studio";
  const p = studio ? null : packet(log),
    stack = p && AtelierBrush.layers(p);
  const ink = p && log.source && AtelierInk.painter(p, stack!, log as unknown as Parameters<typeof AtelierInk.painter>[2]);
  const first = studio ? 0 : ink ? 5 : 19;
  // A second transparent surface can round antialiased pixels on transfer.
  // Draw ordinary hand logs directly. For dense recordings, check the
  // browser's alpha-copy path before keeping an incremental checkpoint.
  let incremental = !studio || strokes.reduce((n, s) => n + s.samples.length, 0) > 4096;
  let testedCopy = !studio;
  function canCopy(source:Context, destination:Context) {
    const side = Math.min(64, w, height);
    source.fillStyle = "#382035";
    for (let i = 0; i < 256; i++) {
      source.globalAlpha = (i + 1) / 256;
      source.fillRect(i % side, Math.floor(i / side) % side, 1, 1);
    }
    source.globalAlpha = 1;
    destination.drawImage(source.canvas, 0, 0);
    const bytes = source.getImageData(0, 0, side, side).data;
    const copied = destination.getImageData(0, 0, side, side).data;
    source.clearRect(0,0,w,height);
    destination.clearRect(0,0,w,height);
    return bytes.every((v,i) => v === copied[i]);
  }
  let lastIndex = first,
    completed = 0,
    hand:Context|null = null,
    checkpoint:Context|null = null;
  function reset() {
    checkpoint?.clearRect(0, 0, w, height);
    lastIndex = first;
    completed = 0;
  }
  function paint(ctx:Context, moment:Moment) {
    const { stage, index, visible, fraction } = moment;
    // The final local frame has the actual pen surface available. Compositing
    // it once avoids a second rasterization and alpha rounding on WebKit.
    // Never add this private layer to imported logs or simulated studies.
    if (studio && base && originalHand && index === strokes.length - 1 &&
        visible === strokes[index].samples.length && fraction === 1) {
      if (originalHand.width !== w || originalHand.height !== height)
        throw Error("Hand layer size changed during replay");
      ctx.clearRect(0, 0, w, height);
      ctx.drawImage(base, 0, 0);
      ctx.drawImage(originalHand, 0, 0);
      return;
    }
    if (studio) {
      ctx.fillStyle = h.paper;
      ctx.fillRect(0, 0, w, height);
      if (base) ctx.drawImage(base, 0, 0);
    } else if (stage === 5 || (ink && stage === 4 && fraction === 1)) {
      AtelierBrush.compose(ctx, stack!, 4);
    } else if (ink) {
      ink.paint(ctx, moment);
    } else {
      if(!p || !stack)throw Error("Expected public pigments")
      const lines = (name:"broad"|"ghost"|"fine", from:number) =>
        p[name]
          .slice(0, Math.max(0, index - from + 1))
          .map((line, i) => (i + from === index ? line.slice(0, visible * 3) : line));
      const partial = { ...p, ghost: lines("ghost", 1), broad: lines("broad", 4), fine: lines("fine", 14) };
      const progress = stage === 4 && index < 18 ? 0 : fraction;
      if (stage === 0 && fraction < 1) {
        ctx.fillStyle = h.paper;
        ctx.fillRect(0, 0, w, height);
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, w * fraction, height);
        ctx.clip();
        AtelierBrush.drawStudy(ctx, stack, partial, stage, progress);
        ctx.restore();
      } else AtelierBrush.drawStudy(ctx, stack, partial, stage, progress);
    }
    if (stage !== 5) return;
    // Only full studio segments enter the checkpoint. A partial tip is
    // redrawn on a separate sheet so it cannot round off the next corner.
    // Collection marks remain one round-joined path, even on a long hold.
    hand ??= surface(w, height);
    if (incremental && !testedCopy) {
      testedCopy = true;
      checkpoint = surface(w, height);
      incremental = canCopy(checkpoint, hand);
      if (!incremental) checkpoint = null;
    }
    if (!incremental) {
      hand.clearRect(0, 0, w, height);
      for (let i = first; i < index; i++)
        drawHand(hand, strokes[i], strokes[i].samples.length, true);
      drawHand(hand, strokes[index], visible, true, moment.blend ? AtelierMotion.tip(moment) : null);
      ctx.drawImage(hand.canvas, 0, 0);
      return;
    }
    if (lastIndex > index || (lastIndex === index && completed > visible)) reset();
    while (lastIndex < index) {
      checkpoint ??= surface(w, height);
      const s = strokes[lastIndex++];
      drawHand(checkpoint, s, s.samples.length, studio, null, completed);
      completed = 0;
    }
    if (studio && strokes[index].samples.length > 256 && visible > completed) {
      checkpoint ??= surface(w, height);
      drawHand(checkpoint, strokes[index], visible, true, null, completed);
      completed = visible;
    }
    hand.clearRect(0, 0, w, height);
    if (checkpoint) hand.drawImage(checkpoint.canvas, 0, 0);
    drawHand(
      hand,
      strokes[index],
      visible,
      studio,
      moment.blend ? AtelierMotion.tip(moment) : null,
      completed,
    );
    ctx.drawImage(hand.canvas, 0, 0);
  }
  paint.layer = ink?.layer;
  paint.prepare = ink?.prepare;
  return paint;
}

function workFor(h:Header) {
  return (window as unknown as {ATELIER_CANON:Artwork[]}).ATELIER_CANON.find((w) => w.id === h.work && w.region === h.track);
}
// Use the same work-specific text for the player and the exported notes.
function captions(h:Header, zh:boolean) {
  const t = tr(zh);
  const hand = [
    t("手繪紀錄", "Recorded marks"),
    t(
      "筆跡留在最上層。停筆的長短、回頭的折線，都照原樣留下。",
      "Marks sit above the draft. Pauses and changes of direction stay as drawn.",
    ),
  ];
  const space = [
    t("留給你的那一筆", "Space for your hand"),
    t(
      "右邊一成留白。可以在這裡收手，也可以回到紙上添一筆。",
      "The last tenth stays open. Stop here, or return to the page to add a mark.",
    ),
  ];
  const east = [
    [
      t("托底與施膠", "Size the support"),
      t(
        "先看底色和紙紋。留白的地方也會透出這層光。",
        "Notice the grain and the paper colour that will carry light through the empty spaces.",
      ),
    ],
    [
      t("勾勒", "Trace the form"),
      t(
        "先用淡線試探轉折。停一停，看看哪一段需要留空。",
        "A tentative line tests the turn. Pause to see where it could break.",
      ),
    ],
    [
      t("皴擦", "Build texture"),
      t(
        "順著形體落筆。筆鋒分開時，讓紙紋露出來。",
        "Follow the form. When the bristles part, let the paper show through.",
      ),
    ],
    [
      t("渲染", "Spread the wash"),
      t(
        "讓水色在筆痕底下展開。等淡色停住，再看深淺。",
        "Let the wash settle beneath the marks before judging the darks.",
      ),
    ],
    [
      t("點苔與收邊", "Place accents"),
      t(
        "回到轉折，補幾個落點。沒接上的線可以留著。",
        "Return to the turn for a few touches. Leave a gap between the lines.",
      ),
    ],
  ];
  const west = [
    [
      t("打底", "Lay the ground"),
      t(
        "先看底色吸走多少光。後面的亮處會從這裡開始。",
        "See how much light the ground takes in before placing the lights.",
      ),
    ],
    [
      t("薄底與底稿", "Underdrawing"),
      t(
        "淡淡的試線留下第二種輪廓。這是推演的改筆，沒有作品檢測佐證。",
        "A faint search line leaves a second outline. This revision is simulated, with no claim of technical evidence.",
      ),
    ],
    [
      t("鋪明暗", "Block in values"),
      t(
        "先把暗部當成一整塊。停在邊緣，看看重心落在哪裡。",
        "Read the shadows as one mass. Pause at the edge to see where the weight falls.",
      ),
    ],
    [
      t("罩染與乾掃", "Glaze and scumble"),
      t(
        "薄色從結構線下透出。等兩層相遇，再決定哪裡要亮。",
        "Let a thin colour show through the structure before choosing where to add light.",
      ),
    ],
    [
      t("厚塗與提亮", "Raise the lights"),
      t(
        "回到窄邊，用短筆收住亮處。剩下的底色先留著。",
        "Return with a shorter stroke on a narrow edge. Leave the remaining ground exposed.",
      ),
    ],
  ];
  const names = [...(h.track === "east_asian" ? east : west), hand, space];
  const work = workFor(h);
  // Reuse each public packet's medium notes. Reserve the second layer
  // for the explicit distinction between a study and physical evidence.
  const notes = work && AtelierStudies[work.id]?.notes[zh ? "zh" : "en"];
  if (notes) {
    names[0][1] = notes[0];
    names[2][1] = notes[2];
    names[3][1] = notes[1];
    names[4][1] = notes[3];
  }
  return names;
}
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
    choice.surface = surface;
    show(choice);
  }
  if (typeof AtelierNotebook !== "undefined") AtelierNotebook.mount({
    dialog, zh, active: () => current, show: imported, currentSurface: () => dispose.surface?.(),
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
    element(mode, "option", null, t("逐筆紀錄", "Individual records")).value = "records";
    mode.onchange = () => {
      const next = mode.value === "natural" ? natural : mode.value === "records" ? raw :
        AtelierMotion.view(raw, AtelierStudies[h.work??""], mode.value as "press"|"phrase");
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
  release.surface = () => paperControls?.snapshot();
  return release;
}
export default {open,renderer,captions,workFor,palette,download,packet,drawHand}
