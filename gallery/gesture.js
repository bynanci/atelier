// Small, literal grammar for one to three named, simulated strokes. The
// writer's words stay in the reading; this object is only a drawing score.
"use strict";
const AtelierGesture = (() => {
  const normal = s => s.normalize("NFKC").toLowerCase().replace(/’/g, "'").replace(/\s+/g, " ").trim();
  const ordinal = /第\s*([一二三123])\s*[筆道條]|最後(?:一)?[筆道條]|\b(first|second|third|last)(?:\s+(?:stroke|one|line))?\b/;
  const countWord = /(?<![第十百千一二兩三四五六七八九0-9])([一兩二三123])(?:筆(?!記|錢|帳|款|電|資料|交易|生意|訂單)|[道條][^，。]{0,7}(?:線|筆痕))|\b(one|two|three|[123]|a|an)\s+(?:[a-z]+\s+){0,3}(?:brush\s*)?(?:strokes?|lines?)\b/;
  const addWord = /(?:再|另|又|多)(?:添|多加|畫|補|加|來|落|寫|給|留)?(?:上)?[一兩二三123]筆|\b(?:add|another|additional|more|plus|extra)\b/;
  const denial = /不要|不用|不必|不要再|不會|別|避免|禁止|沒有|不想|不可|不能|莫|\b(?:not|no|never|don't|without|avoid|doesn't|won't|shouldn't|do not)\b/;
  const number = s => /三|3|three|third/.test(s) ? 3 : /兩|二|2|two|second/.test(s) ? 2 : 1;

  function count(text) {
    const match = countWord.exec(text);
    if (!match) return 0;
    if (denial.test(text.slice(0, match.index))) return 0;
    const n = number(match[1] ?? match[2]);
    if (n === 1 && /條|line/.test(match[0])) return 0; // a thread or keepsake
    return n;
  }
  function properties(text) {
    const g = {};
    const negative = denial.test(text);
    const incomplete = /不(?:必|用|要|需)畫到(?:盡頭|底|最後)|別畫到底|\b(?:don't|do not|no need to) (?:go|draw|paint) all the way\b/.test(text);
    if (incomplete) g.end = "open";
    else if (/一半|半途|中途|半截|\bhalf(?:way|[- ]way)?\b/.test(text)) g.end = negative ? "lift" : "half";
    if (negative) return g;
    if (/重(?!新|複|來|疊)|施力|壓下|用力|按下|\b(?:heavy|heavily|firm|firmly|hard|press)\b/.test(text)) g.weight = "heavy";
    if (/輕|微弱|\b(?:light|lightly|faint|softly|gentle|gently)\b/.test(text)) g.weight = "light";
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
    ]) if (pattern.test(text)) g.direction = dir;
    if (/停一下|頓(?:一頓|一下|住|筆)?|稍停|停一停|停一會|停一刻|停住|停留|\b(?:pause|pauses|hesitate|hesitates|hold still)\b/.test(text))
      g.hold = true;
    if (/乾斷|飛白|乾筆|\b(?:dry break|dry brush|broken)\b/.test(text)) g.dry = true;
    if (/逆入|逆鋒|\breverse entry\b/.test(text)) g.reverse = true;
    if (!g.end && /回帶|回鋒|回勾|回鉤|\b(?:hook|turn back|return tip)\b/.test(text)) g.end = "hook";
    if (!g.end && /提鋒|提筆|收尖|畫到底|繼續到底|\b(?:lift|complete|all the way)\b/.test(text)) g.end = "lift";
    return g;
  }

  function start(mark, text) {
    const props = properties(text);
    mark.gestures = Array.from({ length: mark.strokes }, () => ({ ...props }));
    if (props.end === "half" || props.end === "open")
      mark.stop = { index: mark.strokes, raw: mark.raw };
    // Body pressure and direction belong to each path, never the layout.
    mark.scale = 1;
    if (props.direction && !/邊|側|方|角|\b(?:side|corner)\b/.test(text))
      mark.left = mark.right = mark.high = mark.low = false;
  }

  function bind(mark, piece) {
    if (!mark?.gestures || piece.parts.length !== 1) return false;
    const part = piece.parts[0];
    const text = normal(piece.raw);
    const named = ordinal.exec(text);
    const added = addWord.test(text);
    const props = properties(text);
    const described = Object.keys(props).length > 0;
    const resume = /^(?:(?:再|然後|接著)?(?:繼續|接下去|接著畫)|(?:then |and )?(?:resume|continue|keep going)|(?:不用|不要|別)補完|(?:leave|keep) it unfinished)$/.test(text);
    if (!["trace", "pause"].includes(part.kind) &&
        !(part.kind === "light" && named && !/\b(?:the light|light in|light on)\b/.test(text))) return false;
    if (added && !denial.test(text)) {
      const n = part.strokes ?? (/\banother (?:stroke|one)\b/.test(text) ? 1 : 0);
      if (!n || n + mark.strokes > 3 || (part.colour && part.colour !== mark.colour)) return false;
      mark.gestures.push(...Array.from({ length: n }, () => ({ ...props })));
      mark.strokes += n;
      return true;
    }
    if (resume) return true;
    if (added && denial.test(text)) return true;
    if (!described && !(named && denial.test(text))) return false;
    let at;
    if (named) at = /最後|last/.test(named[0]) ? mark.strokes : number(named[1] ?? named[2]);
    else if (part.strokes === 1 && mark.strokes > 1 && !part.colour) {
      // "兩筆，一筆重，一筆很輕". Do not swallow a new one after both slots are used.
      at = (mark.nextGesture ?? 0) + 1;
    } else if (part.strokes) return false;
    else if (mark.strokes === 1) at = 1;
    else if (denial.test(text) && props.end === "lift") return true;
    else return false;
    if (at < 1 || at > mark.strokes) return false;
    Object.assign(mark.gestures[at - 1], props);
    mark.nextGesture = at;
    if (props.end === "half" || props.end === "open") mark.stop = { index: at, raw: piece.raw };
    else if (props.end && mark.stop?.index === at) delete mark.stop;
    return true;
  }

  // A bare English "light" is an object except where explicitly bound to a
  // stroke. A window or lamp in the same phrase still belongs in the scene.
  function lightIsWeight(text) {
    return /\blight\s+(?:[a-z]+\s+){0,2}(?:brush\s*)?(?:stroke|line)s?\b|\bstrokes? (?:very )?light$/.test(text);
  }
  return { count, start, bind, lightIsWeight };
})();
if (typeof module !== "undefined" && module.exports) module.exports = AtelierGesture;
