/** Pure canvas timeline renderer and bilingual captions for Chronicle replay. */
import type C from "../core/chronicle.js";
import type { Header, Log as RawLog } from "../core/chronicle.js";
import { legacyMix as mix } from "../core/engine.js";
import AtelierBrush from "./brush.js";
import * as AtelierMotion from "./motion.js";
import type { Stroke } from "./motion.js";

export type Context = CanvasRenderingContext2D;
export type Artwork = { id: string; artist: string; region: string; title: string; en?: { title?: string } };
export type Clock = ReturnType<typeof C.timeline<Stroke>>;
export type Moment = ReturnType<Clock["at"]>;
export type Log = RawLog & { root?: string; source?: RawLog };

export const tr = (zh: boolean) => (tw: string, en: string) => (zh ? tw : en);
export const sec = (ms: number) => (ms / 1000).toFixed(2);

export function surface(w: number, h: number, readback = false): Context {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c.getContext("2d", { willReadFrequently: readback })!;
}

export function palette(s: Stroke): string {
  const { a, b, ratio } = s.pigment;
  return mix(a, b, ratio / 1000);
}

// Recover the original study packet without consulting the network or a
// particular edition of the catalogue. Study pressure is the coverage byte.
export function packet(log: Log) {
  if (log.source) log = log.source;
  const { surface: s, paper } = log.header;
  if (!s) throw Error("Expected a study surface");
  const ink = log.strokes[1],
    wash = log.strokes[13],
    accent = log.strokes[14];
  const path = (stroke: Stroke) => stroke.samples.flatMap(([x, y, , a]) => [x, y, a]);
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

export function drawHand(
  ctx: Context,
  stroke: Stroke,
  visible: number,
  studio: boolean,
  tip: number[] | null = null,
  from = 0,
) {
  const rows = stroke.samples,
    ink = stroke.pigment.a;
  if (!visible) return;
  if (!studio) {
    // The collection pen uses one round-joined path. Repeated pressure
    // samples stay in the log but must not turn a single dab into a line.
    const points: [number, number][] = [];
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

export function renderer(log: Log, base: HTMLCanvasElement | null = null, originalHand?: HTMLCanvasElement) {
  const { header: h, strokes } = log,
    { width: w, height: height } = h;
  const studio = h.track === "studio";
  const p = studio ? null : packet(log),
    stack = p && AtelierBrush.layers(p);
  const ink = p && log.source && AtelierInk.painter(p, stack!, log as unknown as Parameters<typeof AtelierInk.painter>[2]);
  const first = studio ? 0 : ink ? 5 : 19;
  // Dense studio logs use incremental checkpoints. Keep all hand buffers
  // on the same readback path as the live pen, including collection marks.
  // Accelerated edges can otherwise shift when returning from a 3D view.
  const dense = studio && strokes.reduce((n, s) => n + s.samples.length, 0) > 4096;
  const incremental = !studio || dense;
  let lastIndex = first,
    completed = 0,
    hand: Context | null = null,
    checkpoint: Context | null = null;
  function reset() {
    checkpoint?.clearRect(0, 0, w, height);
    lastIndex = first;
    completed = 0;
  }
  function paint(ctx: Context, moment: Moment) {
    const { stage, index, visible, fraction } = moment;
    // The final local frame has the actual pen surface available. Compositing
    // it once avoids a second rasterization and alpha rounding on WebKit.
    // Never add this private layer to imported logs or simulated studies.
    if (
      studio &&
      base &&
      originalHand &&
      index === strokes.length - 1 &&
      visible === strokes[index].samples.length &&
      fraction === 1
    ) {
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
      if (!p || !stack) throw Error("Expected public pigments");
      const lines = (name: "broad" | "ghost" | "fine", from: number) =>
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
    // Imported, short studio logs are drawn in full on a normal 2D surface.
    // WebKit rasterizes those edges differently in readback mode. Reserve
    // it for checkpoint compositing or a matching live marks layer.
    hand ??= surface(w, height, incremental || !!originalHand);
    if (!incremental) {
      hand.clearRect(0, 0, w, height);
      for (let i = first; i < index; i++) drawHand(hand, strokes[i], strokes[i].samples.length, true);
      drawHand(hand, strokes[index], visible, true, moment.blend ? AtelierMotion.tip(moment) : null);
      ctx.drawImage(hand.canvas, 0, 0);
      return;
    }
    if (lastIndex > index || (lastIndex === index && completed > visible)) reset();
    while (lastIndex < index) {
      checkpoint ??= surface(w, height, true);
      const s = strokes[lastIndex++];
      drawHand(checkpoint, s, s.samples.length, studio, null, completed);
      completed = 0;
    }
    if (studio && strokes[index].samples.length > 256 && visible > completed) {
      checkpoint ??= surface(w, height, true);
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

export function workFor(h: Header): Artwork | undefined {
  return window.ATELIER_CANON.find((w) => w.id === h.work && w.region === h.track);
}

// Use the same work-specific text for the player and the exported notes.
export function captions(h: Header, zh: boolean): string[][] {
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
