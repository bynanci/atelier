// A local reading of one passage. The only writable objects here are the
// simulated marks returned by readPiece. No user strokes or files enter it.
import type { Gesture } from "./gesture.js";

export interface Hit {
  kind: string;
  i: number;
  end: number;
  strokes?: number;
}

export interface Mark extends Hit {
  raw: string;
  id?: string;
  colour?: string | null;
  second?: string;
  veil?: string;
  tentative?: string;
  revision?: { original: string; replacement: string };
  inside?: Mark;
  stop?: { index: number; raw: string };
  gestures?: Gesture[];
  layoutSlots?: number;
  nextGesture?: number;
  reverseWish?: boolean;
  ambivalence?: "out" | "back";
  x?: number | null;
  y?: number | null;
  left: boolean;
  right: boolean;
  middle: boolean;
  high: boolean;
  low: boolean;
  up: boolean;
  down: boolean;
  count: number;
  scale: number;
  wet: boolean;
  dry: boolean;
  lit: boolean;
  transparent: boolean;
  upside: boolean;
  chipped?: boolean;
  sunlit?: boolean;
  settled?: boolean;
  hesitant?: boolean;
  weighted?: boolean;
  resonant?: boolean;
  hidden?: boolean;
  depth?: boolean;
  modifier?: boolean;
  withdrawn?: boolean;
  ambiguous?: boolean;
  beat?: number;
  rhythmX?: number;
  ordinal?: number;
  order?: number;
  groupSize?: number;
}

interface Span { raw: string; start: number; end: number; refusalOnly?: boolean }
type Boundary = Span & ({ type: "hand"; stroke: number | "last" | null; half: boolean } | { type: "stop" | "wait" });
export interface Piece extends Span {
  parts: Mark[];
  text: string;
  quoted?: boolean;
  suppressed?: boolean;
  bound?: string;
  exclusion?: string;
}

type Intent = "correction" | "tentative" | "coexistence";
export interface Relation {
  type: Intent | "ambivalence" | "withdrawal";
  attribute: keyof typeof directions | "gesture" | "colour" | "subject";
  target: string | null;
  from: number;
  to: number;
  start: number;
  before: string | null;
  after: string | null;
  old: Partial<Mark> | null;
}

interface Reader {
  normalise(text: string): string;
  readPiece(raw: string, original?: string): Pick<Piece, "parts" | "text" | "raw">;
  locateColours(text: string): Hit[];
}

const fixedAxes = new Set(["rain", "sea", "mist", "tree", "snow", "mountain", "wind", "thread", "city", "wall", "house", "floor", "train", "path"]);
const shapes = new Set(["moon", "sun", "circle", "block", "triangle"]);
const correction = /^(?:不對|不是|說錯了|更正|改口|no|sorry|i mean|actually|rather)$/;
const uncertain = /^(?:等等|嗯+|也許|可能|或許|說不定|wait|hmm+|maybe|perhaps)$/;
const omission = /^(?:請|我|請幫我|請你|我想)?(?:不要|別|不用|不想|不必|不可以|不能)(?:再)?(?:畫出?|加上?|描繪)|^(?:please )?(?:do not (?:draw|paint|show|add|include)|don't (?:draw|paint|show|add|include)|never (?:draw|paint)|leave out|omit|exclude)\b/;
const resumption = /只要|只剩|只想|只有|而是|但是|卻|反而|換成|改成|\b(?:just|only|instead|but|except)\b/;
const negation = /不是|並非|\b(?:not|isn't|wasn't)\b/;
const directions = {
  x: ["left", "middle", "right"],
  y: ["high", "low"],
  direction: ["up", "down"],
} as const;

// Only complete, unquoted instructions can close the painting pass.
// A wait can be followed by a subject. A stop can only be followed by
// exclusions in this passage. Preserve offsets into the untouched original.
const waiting = [
  /^我?(?:還沒想好(?:要畫什麼)?|還沒決定|還在想|還不知道怎麼畫|不知道該怎麼說|還沒準備好)$/,
  /^(?:先等一下|等我一下|等我想想)$/,
  /^(?:i(?:'m| am) (?:still thinking|not ready(?: yet)?)|i (?:haven't|have not) decided(?: yet)?|not yet|i don't know how to say it yet)$/,
];
const stop = [
  /^請?(?:先|暫時|什麼都)?(?:不要|別|不用|不)(?:再)?(?:畫了?|下筆|落筆|動筆|添了?|補了?)$/,
  /^請?(?:先停筆?|停筆|收筆|停|停在這(?:裡|兒)?|這裡先停|到此為止|先留白|只留白紙|整張留白)$/,
  /^(?:先|就|畫|就畫|先畫)?到這(?:裡|兒)(?:就好|為止)?$/,
  /^(?:please )?(?:stop(?: here| drawing| painting)?|that's enough|leave (?:the (?:page|paper)|it) blank)$/,
  /^(?:please )?(?:don't|do not) (?:start|draw|paint|add anything)(?: yet| any more)?$/,
];
const hand = [
  /^(?:接下來|剩下的?|其餘的?|後面的?|這裡|這邊|這一筆|下一筆|這張紙|這部分|這一段|後半段|後半筆|另一半|第[一二三123]筆|最後一筆)(?:就|讓)?(?:留給我(?:自己)?(?:畫|來)?|交給我|我來畫?|我(?:想|要)?自己(?:來畫|來|畫|補|接手))$/,
  /^(?:讓?我(?:想|要)?自己(?:來畫|來|畫|接手)|留給我(?:自己)?(?:畫|來)?)$/,
  /^i(?:'ll| will) (?:take it from here|do the rest|(?:draw|paint|finish|do) (?:this|it|the rest|the (?:first|second|third|last|next) stroke)(?: myself)?)$/,
  /^leave (?:this|it|the rest|the other half|the (?:first|second|third|last|next)(?: stroke| one)?) (?:for|to) me$/,
  // An explicit act only. 我自己畫的月亮 is a description of an existing moon.
  /^(?:這次|這一回)?我(?:要|會|想)?自己(?:來)?畫(?:一[輪個顆盞片])?(?:月亮|月球|紅月|太陽|燈|圓|方塊|海|山|樹|房子)$/,
  /^i(?:'ll| will| want to) (?:draw|paint) (?:a |the )?[a-z ]{1,32} myself$/,
];

// Retain nested dialogue across punctuation and gesture splits.
function quoteMap(raw: string) {
  const pairs: Record<string, string> = { "「": "」", "『": "』", "“": "”", '"': '"' };
  const stack: string[] = [], quoted = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i];
    quoted[i] = Number(stack.length > 0 || !!pairs[c]);
    if (c === stack.at(-1)) stack.pop();
    else if (pairs[c]) stack.push(pairs[c]);
  }
  return quoted;
}

function scope(raw: string, divisions: string[], normalise: Reader['normalise']) {
  const quoted = quoteMap(raw);
  const kept: Span[] = [];
  let cursor = 0, boundary: Boundary | null = null, pause: Span | null = null;
  for (const phrase of divisions) {
    const start = raw.indexOf(phrase, cursor);
    if (start < 0) throw Error("Lost source phrase");
    cursor = start + phrase.length;
    const span = { raw: phrase, start, end: cursor };
    const text = quoted[start] ? "" : normalise(phrase);
    if (boundary) {
      if (omission.test(text)) kept.push({ ...span, refusalOnly: true });
      continue;
    }
    if (hand.some(rule => rule.test(text))) {
      const ordinal = /第([一二三123])筆|\b(first|second|third)\b/.exec(text);
      const numbers: Record<string, number> = { 一: 1, 二: 2, 三: 3, first: 1, second: 2, third: 3 };
      const stroke = ordinal ? numbers[ordinal[1] || ordinal[2]] ?? Number(ordinal[1]) :
        /最後一筆|\blast\b/.test(text) ? "last" : null;
      boundary = { ...span, type: "hand", stroke, half: /後半段|後半筆|另一半|the other half/.test(text) };
    } else if (stop.some(rule => rule.test(text)) || (divisions.length === 1 && text === "留白")) {
      boundary = { ...span, type: "stop" };
    } else if (waiting.some(rule => rule.test(text))) {
      pause = span;
    } else kept.push(span);
  }
  const silent = !/[\p{L}\p{N}\p{S}]/u.test(raw);
  if (!boundary && (pause || silent))
    boundary = { ...(pause ?? { raw, start: 0, end: raw.length }), type: "wait" };
  return { kept, boundary, quoted };
}

// Only the final named group of simulated strokes is eligible. Do not
// shorten a subject's silhouette, a word, a hand path or a museum study.
function reserve(layers: Mark[], boundary: Boundary | null) {
  const mark = layers.at(-1);
  if (!mark?.gestures || !mark.strokes || boundary?.type !== "hand") return;
  if (boundary.half) {
    const last = mark.gestures.at(-1);
    if (last && (!last.end || last.end === "lift")) {
      last.end = "half";
      mark.stop = { index: mark.strokes, raw: boundary.raw };
    }
    return;
  }
  const index = boundary.stroke === "last" ? mark.strokes : boundary.stroke;
  if (!index || index > mark.strokes) return;
  mark.layoutSlots = mark.strokes;
  mark.strokes = index - 1;
  mark.gestures.length = mark.strokes;
  if (mark.stop && mark.stop.index > mark.strokes) delete mark.stop;
  if (!mark.strokes) layers.pop();
}

// Split only an actual contrast, not each occurrence of 想 or "want".
function clauses(raw: string) {
  const split = raw.search(/(?:可是|但是|卻|但|同時)?又(?:不?想|不?願)|\s+(?:but|and|yet) (?:i )?(?:(?:don['’]t |do not )?want to\b|don['’]t$|do not$)/i);
  if (split > 0 && /想|願|\bwant to\b/i.test(raw.slice(0, split)))
    return [raw.slice(0, split).trim(), raw.slice(split).trim()];
  const boundary = raw.search(/(?:也許|可能|或許)(?:是|改成)|(?:不對|說錯了)(?:改成|是)|(?:\s+|[—–])(?:maybe|perhaps|i mean)\b/i);
  if (boundary > 0) return [raw.slice(0, boundary).trim(), raw.slice(boundary).trim()];
  return [raw];
}

function wish(text: string) {
  const zh = /^(?:可是|但是|但|卻|同時)?(?:我)?(?:也|又)?(不?)(?:想要?|願意?)(.{1,24})$/.exec(text);
  const en = /^(?:(?:but|and|yet) )?(?:i )?(don't |do not )?want to ([a-z][a-z '-]{0,55})$/.exec(text);
  const hit = zh || en;
  if (!hit || /^(?:畫|加|補|paint\b|draw\b|add\b)/.test(hit[2])) return null;
  return { negative: !!hit[1], action: hit[2] };
}

function move(text: string, intent: Intent | null): [keyof typeof directions, string] | undefined {
  text = text.replace(/^(?:改成|改為)(?=往|向|在)/, "").replace(/^i mean /, "make it ");
  const dir = text.match(/^(?:改成|改到|換到|放在|移到|往|在|向|朝|(?:move (?:it )?|make it |put it )?(?:(?:on|to|at) (?:the )?)?)(左[方邊側]?|右[方邊側]?|中間|中央|上方|上面|下方|底下|上|下|left|right|middle|cent(?:re|er)|top|bottom|up(?:wards?)?|down(?:wards?)?)$/);
  if (!dir || !(intent || /^(?:改|換到|放在|移到|move |put |make )/.test(text))) return;
  const d = dir[1];
  if (/左|left/.test(d)) return ["x", "left"];
  if (/右|right/.test(d)) return ["x", "right"];
  if (/中央|中間|middle|cent/.test(d)) return ["x", "middle"];
  if (/上方|上面|top/.test(d)) return ["y", "high"];
  if (/下方|底下|bottom/.test(d)) return ["y", "low"];
  return ["direction", /上|up/.test(d) ? "up" : "down"];
}

// An isolated colour is allowed to be a new utterance. Require an explicit
// link to the previous subject; an ellipsis alone is never that link.
function pigment(text: string, intent: Intent | null, previous: string, locateColours: Reader['locateColours']): [Intent, string] | undefined {
  const [colour, extra] = locateColours(text);
  if (!colour || extra) return;
  const lead = text.slice(0, colour.i).trim();
  const tail = text.slice(colour.end).trim();
  if (!/^(?:的|one|instead|at the same time)?$/.test(tail)) return;
  let type = intent;
  if (/^(?:也許|可能|或許|說不定)(?:是|改成)?$|^(?:maybe|perhaps|possibly)(?: it's| it is| a| an)?$/.test(lead))
    type = "tentative";
  else if (/^(?:同時也?|又|卻又|也|還)(?:是|有)?$|^(?:and also|yet also|also|at the same time|both|and it's also)$/.test(lead) ||
           (lead === "and" && /\bboth\b/.test(previous)) || tail === "at the same time")
    type = "coexistence";
  else if (/^(?:不對|說錯了)?(?:改成|換成|改為|變成|其實是|應該是|make it|turn it|change it to|i mean|actually|rather)$/.test(lead) || tail === "instead")
    type = "correction";
  else if (!/^(?:而?是|要|(?:(?:but|just|only|it's|it is)\s*)?(?:a|an|the)?)$/.test(lead)) return;
  if (!type && /^(?:是|要)$/.test(lead) && previous) type = "correction";
  if (type) return [type, colour.kind];
  return undefined;
}

function placement(mark: Mark) {
  mark.x = mark.left ? 225 : mark.right ? 775 : mark.middle ? 500 : null;
  mark.y = mark.high ? 230 : mark.low ? 765 : mark.middle ? 500 : null;
  return mark;
}

function resolve(pieces: Piece[], { normalise, readPiece, locateColours }: Reader) {
  const relations: Relation[] = [];
  const words = pieces.map(p => normalise(p.raw));
  const identify = (mark: Mark, i: number, n: number) => {
    mark.id = i + "." + n;
    return mark;
  };
  pieces.forEach((p, i) => p.parts.forEach((mark, n) => identify(mark, i, n)));
  const consume = (start: number, end: number, target: string) => {
    for (let j = start; j <= end; j++) {
      pieces[j].bound = target;
      for (const part of pieces[j].parts) part.modifier = true;
    }
  };
  // Relation snapshots store the old properties, not a second shape.
  // Once final placement is known, frames can walk them back independently.
  function change(mark: Mark, from: number, to: number, type: Relation["type"],
    attribute: Relation["attribute"], before: string | null, after: string, old: Partial<Mark> | null, start = to) {
    relations.push({ type, target: mark.id!, from, to, start, attribute, before, after, old });
    if (from !== to) consume(start, to, mark.id!);
  }

  let anchor = -1;
  for (let i = 0; i < pieces.length; i++) {
    const p = pieces[i], text = words[i];
    const single = p.parts.length === 1 && p.parts[0];
    const mark = single && !single.strokes && !single.inside && !single.veil ? single : null;
    const prior = i > 0 && wish(words[i - 1]);
    const implicit = /^(?:(?:但|卻|可是)?(?:我)?又不想|(?:but|and|yet) i (?:don't|do not))$/.test(text);
    const now = prior && (implicit ? { negative: true, action: prior.action } : wish(text));
    if (now && prior.action === now.action && prior.negative !== now.negative &&
        !pieces[i - 1].bound && !pieces[i - 1].quoted && !p.quoted) {
      const first = pieces[i - 1];
      const trace = identify(readPiece(first.raw, "").parts[0], i - 1, 0);
      trace.kind = "trace";
      trace.reverseWish = prior.negative;
      trace.ambivalence = "back";
      first.parts = [trace];
      change(trace, i - 1, i, "ambivalence", "gesture", "out", "back", { ambivalence: "out" });
      anchor = -1;
      continue;
    }
    if (!p.quoted && omission.test(text)) {
      // Never rely on readPiece's general negation list to suppress an
      // imperative. Parse only the positive remainder, if there is one.
      const rest = text.replace(omission, "");
      const cut = rest.search(resumption);
      p.exclusion = (cut < 0 ? rest : rest.slice(0, cut)).trim();
      p.parts = readPiece(p.raw, p.refusalOnly || cut < 0 ? "" : rest.slice(cut)).parts.map((m,n) => identify(m, i, n));
    }
    if (p.quoted || p.exclusion !== undefined) {
      anchor = -1;
      continue;
    }
    const token = correction.test(text) || uncertain.test(text);
    if (token && anchor >= 0) {
      if (single && !/^(?:嗯+|hmm+)$/.test(text)) single.kind = "pause";
      continue;
    }
    let attached = false;
    if (anchor >= 0 && single && !single.strokes) {
      const previous = words[anchor], first = pieces[anchor];
      const denied = negation.test(previous) && !first.parts[0]?.revision;
      const lead = words[i - 1];
      const intent = denied || correction.test(lead) ? "correction" : uncertain.test(lead) ? "tentative" : null;
      // An explicit correction can repeat its noun. Strip only that
      // noun so additional qualifiers or "another" still block rebinding.
      const repeated = mark && mark.count === 1 && mark.kind === first.parts[0]?.kind &&
        (intent || /^(?:不對|改成|換成|改為|變成|i mean |make it |turn it )/.test(text));
      const modifier = single.kind === "trace" ? text : repeated ?
        (text.slice(0, mark.i) + text.slice(mark.end)).trim() : "";
      const paint = pigment(modifier, intent, previous + " " + lead, locateColours);
      const shift = single.kind === "trace" && !denied && intent !== "tentative" && move(text, intent);
      const subject = denied ? readPiece(first.raw, previous.replace(negation, " ")).parts : first.parts;
      const target = subject.length === 1 && subject[0];
      const last = relations.at(-1);
      const start = last?.from === anchor ? last.to + 1 : anchor + 1;
      if (target && !target.strokes && !target.inside && !target.veil &&
          !["pause", "trace", "dry"].includes(target.kind) && target.count === 1) {
        if (paint && (!denied || (target.colour && paint[0] === "correction")) && (paint[0] === "correction" || shapes.has(target.kind))) {
          const [type, after] = paint;
          const before = target.colour ?? null;
          if (denied) {
            identify(target, anchor, 0);
            first.parts = subject;
          }
          const old = { colour: before, tentative: target.tentative, second: target.second, revision: target.revision };
          if (type === "correction" || (type === "coexistence" && !before)) {
            target.colour = after;
            delete target.second;
            delete target.tentative;
            if (type === "correction") target.revision = { original: first.raw, replacement: p.raw };
          } else if (type === "tentative") {
            target.tentative = after;
          } else {
            target.second = after;
            delete target.tentative;
          }
          change(target, anchor, i, type, "colour", before, after, denied || (!before && type !== "tentative") ? null : old, start);
          attached = true;
        } else if (shift && !fixedAxes.has(target.kind)) {
          const [attribute, after] = shift;
          const keys = directions[attribute];
          const before = keys.find(k => target[k]) ?? null;
          const old = Object.fromEntries(keys.map(k => [k, target[k]]));
          for (const key of keys) target[key] = key === after;
          change(target, anchor, i, "correction", attribute, before, after, old, start);
          attached = true;
        }
      }
    }
    if (attached) continue;
    if (mark?.kind === "trace" && (pigment(text, null, "", locateColours) || move(text, null)) &&
        (anchor < 0 || !pieces[anchor].parts.every(m => m.strokes))) {
      // Leave an unresolved instruction on the page as a pause. Do not
      // let the legacy adjacency pass jump across a quote or a refusal.
      mark.kind = "pause";
      delete mark.colour;
      anchor = -1;
      continue;
    }
    anchor = mark ? i : -1;
    if (mark?.second && shapes.has(mark.kind) && /又.*又|同時|既.*又|\bboth\b/.test(text)) {
      change(mark, i, i, "coexistence", "colour", mark.colour ?? null, mark.second, null);
    }
  }

  // An explicit refusal applies to this whole passage, including earlier
  // review steps. A quoted refusal is never an instruction to the painter.
  const removed = new Set<string | null>();
  const suppressed = new Set<Relation>();

  // Filter states, not just the final pigment. If blue is forbidden in
  // red → blue → yellow, yellow now rewinds directly to red. A removed
  // dab has neither a visible step nor a caption instructing it to return.
  function filterHistory(m: Mark, matches: (mark: Mark) => boolean) {
    const events = relations.filter(r => r.target === m.id &&
      r.type !== "withdrawal" && !suppressed.has(r));
    const strip = (state: Mark) => {
      for (const key of ["second", "tentative", "veil"] as const)
        if (state[key] && matches({ ...state, colour: state[key] })) delete state[key];
    };
    const states: Mark[] = [];
    let state = { ...m };
    for (const event of events.slice().reverse()) {
      states.unshift(state);
      if (event.old) state = { ...state, ...event.old };
    }
    const keys = new Set(events.flatMap(r => Object.keys(r.old ?? {}) as (keyof Mark)[]));
    const snapshot = (current: Mark): Partial<Mark> => {
      strip(current);
      return Object.fromEntries([...keys].map(k => [k, current[k]]));
    };
    let prior = matches(state) ? null : snapshot(state);
    events.forEach((event, i) => {
      const next = states[i];
      if (matches(next) || (event.attribute === "colour" && matches({ ...next, colour: event.after }))) {
        suppressed.add(event);
        if (event.from !== event.to)
          for (let j = event.start; j <= event.to; j++) pieces[j].suppressed = true;
        return;
      }
      if (event.old) {
        event.old = prior;
        if (prior && event.attribute === "colour") event.before = prior.colour ?? null;
      }
      prior = snapshot(next);
    });
    strip(m);
  }
  for (let i = 0; i < pieces.length; i++) {
    const body = pieces[i].exclusion;
    if (!body) continue;
    const pronoun = /^(?:它|這個|那個|it|that)$/.test(body);
    const named = readPiece(body, body).parts.filter(m => !["trace", "pause", "dry"].includes(m.kind));
    const excluded = !named.length ? locateColours(body).map(c => c.kind) : [];
    if (!named.length && !pronoun && !excluded.length) continue;
    const matches = (m: Mark) => named.some(n => n.kind === m.kind &&
      (!n.colour || n.colour === m.colour) && (!n.left || m.left) && (!n.right || m.right)) ||
      (!!m.colour && excluded.includes(m.colour));
    let end = i - 1;
    if (/^(?:算了|不要了|never mind|forget it)$/.test(words[end])) {
      pieces[end].parts.forEach(m => m.modifier = true);
      end--;
    }
    while (end >= 0 && pieces[end].bound) end--;
    const targets: { m: Mark; from: number }[] = [];
    pieces.forEach((piece, from) => {
      if (from === i || (pronoun && from !== end)) return;
      for (const m of piece.parts) {
        // Counted strokes here are simulated. The author layer is never an input.
        if (m.modifier || m.withdrawn || m.kind === "pause") continue;
        if (pronoun || matches(m)) {
          targets.push({ m, from });
          continue;
        }
        for (let container = m; container.inside; container = container.inside) {
          if (matches(container.inside)) {
            delete container.inside;
            break;
          }
        }
        filterHistory(m, matches);
      }
    });
    for (const { m, from } of targets) {
      removed.add(m.id!);
      m.withdrawn = true;
      if (pieces[i].parts.every(part => part.kind === "pause")) consume(i, i, m.id!);
      relations.push({ type: "withdrawal", target: m.id!, from, to: i, start: i, attribute: "subject", before: m.kind, after: null, old: null });
    }
    if (!targets.length)
      relations.push({ type: "withdrawal", target: null, from: i, to: i, start: i, attribute: "subject", before: null, after: null, old: null });
  }
  return relations.filter(r => r.type === "withdrawal" || (!removed.has(r.target) && !suppressed.has(r)))
    .sort((a, b) => a.to - b.to);
}

export default { resolve, placement, clauses, scope, reserve };
