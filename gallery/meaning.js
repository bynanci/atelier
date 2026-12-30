// A local reading of one passage. The only writable objects here are the
// simulated marks returned by readPiece. No user strokes or files enter it.
"use strict";
const AtelierMeaning = (() => {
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
  };

  // Split only an actual contrast, not each occurrence of 想 or "want".
  function clauses(raw) {
    const split = raw.search(/(?:可是|但是|卻|但|同時)?又(?:不?想|不?願)|\s+(?:but|and|yet) (?:i )?(?:(?:don['’]t |do not )?want to\b|don['’]t$|do not$)/i);
    if (split > 0 && /想|願|\bwant to\b/i.test(raw.slice(0, split)))
      return [raw.slice(0, split).trim(), raw.slice(split).trim()];
    const boundary = raw.search(/(?:也許|可能|或許)(?:是|改成)|(?:不對|說錯了)(?:改成|是)|(?:\s+|[—–])(?:maybe|perhaps|i mean)\b/i);
    if (boundary > 0) return [raw.slice(0, boundary).trim(), raw.slice(boundary).trim()];
    return [raw];
  }

  function wish(text) {
    const zh = /^(?:可是|但是|但|卻|同時)?(?:我)?(?:也|又)?(不?)(?:想要?|願意?)(.{1,24})$/.exec(text);
    const en = /^(?:(?:but|and|yet) )?(?:i )?(don't |do not )?want to ([a-z][a-z '-]{0,55})$/.exec(text);
    const hit = zh || en;
    if (!hit || /^(?:畫|加|補|paint\b|draw\b|add\b)/.test(hit[2])) return null;
    return { negative: !!hit[1], action: hit[2] };
  }

  function move(text, intent) {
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
  function pigment(text, intent, previous, locateColours) {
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
  }

  function placement(mark) {
    mark.x = mark.left ? 225 : mark.right ? 775 : mark.middle ? 500 : null;
    mark.y = mark.high ? 230 : mark.low ? 765 : mark.middle ? 500 : null;
    return mark;
  }

  function resolve(pieces, { normalise, readPiece, locateColours }) {
    const relations = [];
    const words = pieces.map(p => normalise(p.raw));
    const identify = (mark, i, n) => {
      mark.id = i + "." + n;
      return mark;
    };
    pieces.forEach((p, i) => p.parts.forEach((mark, n) => identify(mark, i, n)));
    const consume = (start, end, target) => {
      for (let j = start; j <= end; j++) {
        pieces[j].bound = target;
        for (const part of pieces[j].parts) part.modifier = true;
      }
    };
    // Relation snapshots store the old properties, not a second shape.
    // Once final placement is known, frames can walk them back independently.
    function change(mark, from, to, type, attribute, before, after, old, start = to) {
      relations.push({ type, target: mark.id, from, to, start, attribute, before, after, old });
      if (from !== to) consume(start, to, mark.id);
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
        p.parts = readPiece(p.raw, cut < 0 ? "" : rest.slice(cut)).parts.map((m,n) => identify(m, i, n));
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
        change(mark, i, i, "coexistence", "colour", mark.colour, mark.second, null);
      }
    }

    // An explicit refusal applies to this whole passage, including earlier
    // review steps. A quoted refusal is never an instruction to the painter.
    const removed = new Set();
    const suppressed = new Set();

    // Filter states, not just the final pigment. If blue is forbidden in
    // red → blue → yellow, yellow now rewinds directly to red. A removed
    // dab has neither a visible step nor a caption instructing it to return.
    function filterHistory(m, matches) {
      const events = relations.filter(r => r.target === m.id &&
        r.type !== "withdrawal" && !suppressed.has(r));
      const strip = state => {
        for (const key of ["second", "tentative", "veil"])
          if (state[key] && matches({ ...state, colour: state[key] })) delete state[key];
      };
      const states = [];
      let state = { ...m };
      for (const event of events.slice().reverse()) {
        states.unshift(state);
        if (event.old) state = { ...state, ...event.old };
      }
      const keys = new Set(events.flatMap(r => Object.keys(r.old ?? {})));
      const snapshot = current => {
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
      const excluded = !named.length && locateColours(body).map(c => c.kind);
      if (!named.length && !pronoun && !excluded.length) continue;
      const matches = m => named.some(n => n.kind === m.kind &&
        (!n.colour || n.colour === m.colour) && (!n.left || m.left) && (!n.right || m.right)) ||
        (excluded && excluded.includes(m.colour));
      let end = i - 1;
      if (/^(?:算了|不要了|never mind|forget it)$/.test(words[end])) {
        pieces[end].parts.forEach(m => m.modifier = true);
        end--;
      }
      while (end >= 0 && pieces[end].bound) end--;
      const targets = [];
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
        removed.add(m.id);
        m.withdrawn = true;
        if (pieces[i].parts.every(part => part.kind === "pause")) consume(i, i, m.id);
        relations.push({ type: "withdrawal", target: m.id, from, to: i, start: i, attribute: "subject", before: m.kind, after: null, old: null });
      }
      if (!targets.length)
        relations.push({ type: "withdrawal", target: null, from: i, to: i, start: i, attribute: "subject", before: null, after: null, old: null });
    }
    return relations.filter(r => r.type === "withdrawal" || (!removed.has(r.target) && !suppressed.has(r)))
      .sort((a, b) => a.to - b.to);
  }

  return { resolve, placement, clauses };
})();
if (typeof module !== "undefined") module.exports = AtelierMeaning;
