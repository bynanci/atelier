// Small, literal grammar for one to three named, simulated strokes. The
// writer's words stay in the reading; this object is only a drawing score.
import type { Mark, Piece } from "./meaning.js";

export interface Gesture {
  weight?: "heavy" | "light" | "light-heavy" | "heavy-light";
  end?: "open" | "half" | "flick" | "hook" | "lift";
  pace?: "fast" | "slow";
  width?: "fine" | "broad";
  direction?: "up" | "down" | "left" | "right";
  hold?: boolean;
  reverse?: boolean;
  dry?: boolean;
}

const normal = (s: string) => s.normalize("NFKC").toLowerCase().replace(/’/g, "'").replace(/\s+/g, " ").trim();
const ordinal = /第\s*([一二三123])\s*[筆道條]|最後(?:一)?[筆道條]|\b(first|second|third|last)(?:\s+(?:stroke|one|line))?\b/;
const countWord = /(?<![第十百千一二兩三四五六七八九0-9])([一兩二三123])(?:筆(?!記|錢|帳|款|電|資料|交易|生意|訂單)|[道條][^，。]{0,7}(?:線|筆痕))|\b(one|two|three|[123]|a|an)\s+(?:[a-z]+\s+){0,3}(?:brush\s*)?(?:strokes?|lines?)\b/;
const addWord = /(?:再|另|又|多)(?:添|多加|畫|補|加|來|落|寫|給|留)?(?:上)?[一兩二三123]筆|\b(?:add|another|additional|more|plus|extra)\b/;
const denial = /不要|不用|不必|不要再|不會|別|避免|禁止|沒有|不想|不可|不能|莫|\b(?:not|no|never|don't|without|avoid|doesn't|won't|shouldn't|do not)\b/;
const number = (s: string) => /三|3|three|third/.test(s) ? 3 : /兩|二|2|two|second/.test(s) ? 2 : 1;

// A spoken list can arrive without commas. Split only after a count
// or another ordinal. Keep negations attached to their own clause.
function clauses(raw: string) {
  const text = normal(raw);
  if (!countWord.test(text) && !ordinal.test(text)) return [raw];
  const pattern = /第\s*[一二三123]\s*[筆道條]|最後一筆|\b(?:the )?(?:first|second|third|last)(?= (?:one|stroke|line|light|heavy|fast|slow|thin|thick|soft|hard)\b)/gi;
  const result = [];
  let start = 0;
  for (const m of raw.matchAll(pattern)) {
    const prefix = raw.slice(start, m.index);
    if (!count(normal(prefix)) && !ordinal.test(normal(prefix))) continue;
    const join = prefix.match(/(?:不要|不用|別|不必|請|(?:do not|don't|never|stop|press|leave) )$/i);
    const boundary = m.index - (join?.[0].length || 0);
    result.push(raw.slice(start, boundary).trim());
    start = boundary;
  }
  result.push(raw.slice(start).trim());
  return result;
}

// Keep ordinary subjects such as "my bag feels heavy" available to
// the drawing and the curator, even in a passage with a counted line.
const instruction = /^(?:(?:再|然後|接著|先|慢慢|請|有點|稍微|非常|很|別|不要|不必|不用|繼續|把它|讓它|畫|用|手(?=停|頓|壓|按)|一重一輕|一輕一重|輕|重|快|慢|粗|細|橫|豎|停|頓|稍停|向|往|朝|提|逆|回|壓|飛白|乾[筆斷])|(?:(?:then|and|please|very|a little|make it|keep it|do not|don't|don't ever|never|no) )*(?:(?:one|the other)(?: is)? (?:heavy|light)$|start (?:light|heavy)|pauses?|stops?|flicks?|lifts?|hooks?|reverse|heavy|light|slow|slowly|quick|quickly|fast|soft|softly|hard|firm|press|halfway|dry|thin|fine|thick|up|down|left|right|hold|hesitate|turn|complete|go|draw)\b)/;
function cues(text: string) {
  let open = false;
  return text.replace(/[^,、。!?…;\n|/.]+/g, raw => {
    const phrase = raw.trim();
    open = countWord.test(phrase) || (open && (ordinal.test(phrase) || instruction.test(phrase)));
    return open ? raw.replace(/(?:停在?|只畫|畫到|走到)一半|停一下|很[輕重]|\bheavy\b/g, " ") : raw;
  });
}
function count(text: string) {
  const match = countWord.exec(text);
  if (!match) return 0;
  if (denial.test(text.slice(0, match.index))) return 0;
  const n = number(match[1] ?? match[2]);
  if (n === 1 && /條|line/.test(match[0])) return 0; // a thread or keepsake
  return n;
}
function properties(text: string) {
  const g: Gesture = {};
  const negative = denial.test(text);
  const incomplete = /(?:不(?:必|用|要|需)|別)(?:畫到(?:盡頭|底|最後)|畫完|補完|收尾)|\b(?:leave|keep) it unfinished\b|\b(?:don't|do not|no need to) (?:go|draw|paint) all the way\b/.test(text);
  if (incomplete) g.end = "open";
  else if (/一半|半途|中途|半截|\bhalf(?:way|[- ]way)?\b/.test(text)) g.end = negative ? "lift" : "half";
  if (negative) return g;
  if (/重(?!新|複|來|疊)|施力|壓下|用力|按下|\b(?:heavy|heavily|firm|firmly|hard|press)\b/.test(text)) g.weight = "heavy";
  if (/輕|微弱|\b(?:light|lightly|faint|softly|gentle|gently)\b/.test(text)) g.weight = "light";
  if (/先輕(?:後|再|轉)重|\bstart light (?:and )?(?:end|finish) heavy\b/.test(text)) g.weight = "light-heavy";
  if (/先重(?:後|再|轉)輕|\bstart heavy (?:and )?(?:end|finish) light\b/.test(text)) g.weight = "heavy-light";
  if (/慢|徐徐|緩|\b(?:slow|slowly|slower|unhurried)\b/.test(text)) g.pace = "slow";
  if (/快|迅速|飛快|疾|\b(?:quick|quickly|faster|swift|swiftly|fast)\b/.test(text)) g.pace = "fast";
  if (/細|\b(?:fine|thin|narrow)\b/.test(text)) g.width = "fine";
  if (/粗|寬|\b(?:wide|thick|broad)\b/.test(text)) g.width = "broad";
  if (/橫|\bhorizontal(?:ly)?\b/.test(text)) g.direction = "right";
  if (/豎|直線|\bvertical(?:ly)?\b/.test(text)) g.direction = "down";
  for (const [dir, pattern] of [
    ["up", /往上|向上|朝上|由下至上|\bup(?:wards?)?\b/],
    ["down", /往下|向下|朝下|由上至下|\bdown(?:wards?)?\b/],
    ["right", /往右|向右|朝右|從左到右|\bright(?:wards?)?\b/],
    ["left", /往左|向左|朝左|從右到左|\bleft(?:wards?)?\b/],
  ] as const) if (pattern.test(text)) g.direction = dir;
  if (/停一下|頓(?:一頓|一下|住|筆)?|稍停|停一停|停一會|停一刻|停住|停留|\b(?:pause|pauses|hesitate|hesitates|hold still)\b/.test(text))
    g.hold = true;
  if (/乾斷|飛白|乾筆|\b(?:dry break|dry brush|broken)\b/.test(text)) g.dry = true;
  if (/逆入|逆鋒|\breverse entry\b/.test(text)) g.reverse = true;
  if (!g.end && /(?:向|往)?上挑|挑起|挑出|\bflicks? up(?:wards?)?\b/.test(text)) {
    g.end = "flick";
    delete g.direction;
  }
  if (!g.end && /回帶|回鋒|回勾|回鉤|\b(?:hook|turn back|return tip)\b/.test(text)) g.end = "hook";
  if (!g.end && /提鋒|提筆|收尖|畫到底|繼續到底|\b(?:lift|complete|all the way)\b/.test(text)) g.end = "lift";
  return g;
}

function start(mark: Mark, text: string) {
  if (!mark.strokes) return;
  const props = properties(text);
  mark.gestures = Array.from({ length: mark.strokes }, () => ({ ...props }));
  if (props.end === "half" || props.end === "open")
    mark.stop = { index: mark.strokes, raw: mark.raw };
  // Body pressure and direction belong to each path, never the layout.
  mark.scale = 1;
  if (props.direction && !/邊|側|方|角|\b(?:side|corner)\b/.test(text))
    mark.left = mark.right = mark.high = mark.low = false;
}

function bind(mark: Mark | undefined, piece: Piece) {
  if (!mark?.gestures || !mark.strokes || piece.parts.length !== 1) return false;
  const part = piece.parts[0];
  const text = normal(piece.raw);
  const named = ordinal.exec(text);
  const pair = mark.strokes === 2 && /^(?:one|the other)(?: is)? (?:light|heavy)$/.test(text);
  const ramp = /^start (light|heavy) (?:and )?(?:end|finish) (light|heavy)$/.test(text);
  const added = addWord.test(text);
  const props = properties(text);
  const noHold = denial.test(text) && !props.end && /停|頓|\b(?:pause|stop|hesitate)\b/.test(text);
  const described = Object.keys(props).length > 0;
  const resume = /^(?:(?:再|然後|接著)?(?:繼續|接下去|接著畫)|(?:then |and )?(?:resume|continue|keep going)|(?:不用|不要|別)補完|(?:leave|keep) it unfinished)$/.test(text);
  if (!["trace", "pause"].includes(part.kind) &&
      !(part.kind === "light" && (named || pair || ramp) && !/\b(?:the light|light in|light on)\b/.test(text))) return false;
  if (added && !denial.test(text)) {
    const n = part.strokes ?? (/\banother (?:stroke|one)\b/.test(text) ? 1 : 0);
    if (!n || n + mark.strokes > 3 || (part.colour && part.colour !== mark.colour)) return false;
    mark.gestures.push(...Array.from({ length: n }, () => ({ ...props })));
    mark.strokes += n;
    mark.nextGesture = mark.strokes;
    if (props.end === "half" || props.end === "open")
      mark.stop = { index: mark.strokes, raw: piece.raw };
    return true;
  }
  if (resume && (!props.end || mark.stop)) return true;
  if (added && denial.test(text)) return true;
  if (!described && !noHold && !(named && denial.test(text))) return false;
  if (mark.strokes === 2 && /^一(?:重一輕|輕一重)$/.test(text)) {
    mark.gestures[0].weight = text[1] === "重" ? "heavy" : "light";
    mark.gestures[1].weight = text[3] === "重" ? "heavy" : "light";
    mark.nextGesture = 2;
    return true;
  }
  if (props.weight && mark.strokes === 3 && /^(?:前[二兩2]筆(?:很|較)?[輕重]|(?:the )?first two(?: strokes)?(?: are)? (?:light|heavy))$/.test(text)) {
    mark.gestures[0].weight = mark.gestures[1].weight = props.weight;
    mark.nextGesture = 2;
    return true;
  }
  if (!named && !part.strokes && !instruction.test(text) && !(resume && props.end)) return false;
  let at;
  if (pair) at = text.startsWith("one") ? 1 : 2;
  else if (named) at = /最後|last/.test(named[0]) ? mark.strokes : number(named[1] ?? named[2]);
  else if (part.strokes === 1 && mark.strokes > 1 && !part.colour) {
    // "兩筆，一筆重，一筆很輕". Do not swallow a new one after both slots are used.
    at = (mark.nextGesture ?? 0) + 1;
  } else if (part.strokes) return false;
  else if (mark.strokes === 1) at = 1;
  else if (mark.nextGesture && (props.end || props.hold || noHold ||
    /^(?:再|然後|接著|(?:then|and) )/.test(text))) at = mark.nextGesture;
  else if (noHold) {
    for (const g of mark.gestures) delete g.hold;
    return true;
  }
  else if (denial.test(text) && props.end === "lift") return true;
  else return false;
  if (at < 1 || at > mark.strokes) return false;
  Object.assign(mark.gestures[at - 1], props);
  if (noHold) delete mark.gestures[at - 1].hold;
  mark.nextGesture = at;
  if (props.end === "half" || props.end === "open") mark.stop = { index: at, raw: piece.raw };
  else if (props.end && mark.stop?.index === at) delete mark.stop;
  return true;
}

// A bare English "light" is an object except where explicitly bound to a
// stroke. A window or lamp in the same phrase still belongs in the scene.
function lightIsWeight(text: string) {
  return /\blight\s+(?:[a-z]+\s+){0,2}(?:brush\s*)?(?:stroke|line)s?\b|\bstrokes? (?:very )?light$/.test(text);
}
export default { clauses, cues, count, start, bind, lightIsWeight };
