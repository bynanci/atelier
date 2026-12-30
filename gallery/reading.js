// Literal clues, never a diagnosis. A missing word still has a duration and a shape.
"use strict";
const AtelierReading = (() => {
  const materials =
    typeof module !== "undefined" && module.exports ? require("./materials.js") : AtelierMaterials;
  const gesture = typeof module !== "undefined" && module.exports ? require("./gesture.js") : AtelierGesture;
  const meaning = typeof module !== "undefined" && module.exports ? require("./meaning.js") : AtelierMeaning;
  const normalise = (s) => s.normalize("NFKC").toLowerCase().replace(/’/g, "'").replace(/\s+/g, " ").trim();
  const negated =
    /(?:不是|不要|不像|沒有|并非|並非|不再|不想|不太|不|没|沒有了|别|別)(?:要|有|很|那麼|感到|覺得|是|再)?\s*$|\b(?:no|not|without|never|don't|do not|isn't|aren't|wasn't|is not|don't want)(?: (?:a|an|any|really|so|that|very|feel|feeling|like|to be))?\s+$/;
  const letter = (c) => c && /[a-z]/.test(c);
  function find(text, cue, from = 0) {
    let i = text.indexOf(cue, from);
    while (i >= 0) {
      const end = i + cue.length;
      if (
        !(letter(cue[0]) && letter(text[i - 1])) &&
        !(letter(cue.at(-1)) && letter(text[end])) &&
        !negated.test(text.slice(Math.max(0, i - 40), i))
      )
        return i;
      i = text.indexOf(cue, end);
    }
    return -1;
  }

  // Mirrors query_canon.find_resonance. Compare both using tests/test_descriptions.py.
  function weight(text, cues) {
    const hits = [];
    for (const cue of cues) {
      const i = find(text, cue);
      if (i !== -1) hits.push([i, i + cue.length, cue]);
    }
    hits.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
    let prior = 0,
      sum = 0;
    for (const [i, end, cue] of hits) {
      if (i < prior) continue;
      sum += 2 + Math.min(4, letter(cue[0]) ? cue.split(" ").length : cue.length);
      prior = end;
    }
    return sum;
  }
  function reference(raw, canon, notes) {
    let text = normalise(raw);
    // A brush instruction alone must not switch the supporting work. This
    // narrow normalization also runs in query_canon.find_resonance.
    if (/[一二兩三123]筆|\b(?:one|two|three|[123]|a) (?:[a-z]+ ){0,3}(?:brush ?)?strokes?\b/.test(text))
      text = gesture.cues(text);
    const scores = {};
    for (const [key, group] of Object.entries(notes.groups)) scores[key] = weight(text, group.cues);
    let best = 0,
      result = null;
    for (const work of canon) {
      const note = notes.works[work.id];
      const group = work.emotion_group;
      let value = 3 * weight(text, note.cues) + scores[group];
      if (value && work.id === notes.groups[group].anchor) value++;
      if (value > best) {
        result = { work, note };
        best = value;
      }
    }
    return result;
  }

  // Shorter words cannot take part of a longer one, e.g. 月 inside 月亮 or 海 in 海鷗.
  const vocabulary = (groups) =>
    Object.entries(groups)
      .flatMap(([kind, terms]) => terms.split("|").map((cue) => ({ kind, cue })))
      .sort((a, b) => b.cue.length - a.cue.length);
  function locate(text, words) {
    const candidates = [];
    for (const { kind, cue } of words) {
      let start = 0;
      while (start < text.length) {
        const i = find(text, cue, start);
        if (i < 0) break;
        start = i + cue.length;
        if (cue === "星" && text[start] === "期") continue;
        candidates.push({ kind, i, end: start });
      }
    }
    const seen = [];
    // Prefer longer expressions, then the earliest one (深藍 before 藍的).
    candidates.sort((a, b) => b.end - b.i - (a.end - a.i) || a.i - b.i);
    for (const hit of candidates) {
      if (!seen.some((m) => m.i < hit.end && m.end > hit.i)) seen.push(hit);
    }
    return seen.sort((a, b) => a.i - b.i);
  }

  const forms = vocabulary({
    moon: "月亮|月球|月光|明月|滿月|彎月|月牙|新月|月兒|月色|moon|moonlight|crescent",
    sun: "太陽|夕陽|日落|旭日|落日|日出|sun|sunset|sunrise",
    circle:
      "小點|紅點|圓圈|圓形|圓點|圓球|圓盤|同心圓|圓環|圓|泡泡|氣球|肥皂泡|circle|circles|orb|sphere|ball|bubble|bubbles|disk|disc|balloon|ring",
    block:
      "方塊|方形|正方形|長方形|矩形|方框|立方體|積木|磚塊|一塊磚|square|squares|rectangle|cube|block|brick",
    triangle: "三角形|三角|稜角|triangle|triangles|pyramid",
    mountain:
      "山脈|山峰|山頂|山腰|山谷|山丘|群山|遠山|大山|高山|座山|山|mountain|mountains|hills|hill|ridge|peaks|peak|valley",
    sea: "大海|海洋|海水|海面|海底|海邊|深海|海浪|海|湖泊|湖水|水面|水底|河流|河面|長河|江水|河|湖|浪潮|潮水|波浪|池塘|溪流|ocean|sea|water|river|lake|waves|wave|pond|tide|seabed|underwater",
    stairs: "樓梯|階梯|石階|梯子|階梯間|台階|stairs|staircase|stairwell|stairway|steps|ladder",
    sound:
      "聲音|聲響|喧嘩|太吵|好吵|吵|回音|低語|低鳴|呼吸|噪音|雜音|心跳|鈴聲|耳鳴|回聲|風聲|歌聲|哭聲|笑聲|鳴叫|說話聲|腳步聲|滴答|沙沙|嗡嗡|sound|loud|voice|voices|noise|noisy|echo|echoes|breathing|heartbeat|hum|buzz|ringing",
    rain: "雨滴|下雨|下著雨|雨水|雨天|大雨|淋雨|落雨|細雨|雨|rain|raining|raindrops|drizzle",
    snow: "積雪|下雪|雪花|雪地|雪|snow|snowing|snowfall|snowflakes",
    mist: "雲朵|白雲|霧氣|起霧|煙霧|雲|霧|潮濕|濕的|濕了|濕漉漉|濕透|暈開|cloud|clouds|mist|fog|foggy|damp|wet|soaked|smoke|haze",
    wind: "風吹|微風|一陣風|陣風|晚風|風|氣流|氣味|香氣|wind|winds|breeze|scent|smell|air",
    thread:
      "細線|絲線|毛線|線條|一條線|電線|一根線|繩子|電纜|纏繞|縫線|線|threads|thread|line|lines|string|cord|wire|yarn|ribbon",
    floor: "木頭地板|木地板|地板|木板|地面|地磚|地毯|floor|floorboards|tiles|ground",
    window:
      "窗戶|車窗|窗口|窗子|門窗|窗框|玻璃窗|窗|門口|大門|房門|門邊|一扇門|door|doors|doorway|window|windows",
    house:
      "房子|小屋|屋子|屋頂|瓦房|老屋|老家|屋簷|一間房|house|houses|houseboat|home town|cottage|rooftop|roof",
    city: "城市|大樓|高樓|公寓|街道|巷口|街屋|街角|辦公室|town|city|street|buildings|office|skyline",
    wall: "磚牆|磚墻|brick wall|brickwork",
    train: "列車|火車|捷運|車廂|末班車|電車|鐵道|高鐵|subway|metro|train|trains|railway|tram",
    tree: "森林|樹林|樹枝|樹幹|松樹|樹|竹子|竹林|枯枝|木頭|tree|trees|forest|woodland|woods|branches|branch|bamboo|pines",
    flower:
      "花朵|花瓣|杏花|一朵花|小花|花開|開花|玫瑰|花|葉子|落葉|葉片|樹葉|flower|flowers|blossom|blossoms|petals|leaves|leaf",
    fish: "金魚|魚|fish|goldfish",
    whale: "鯨魚|鯨|whale|whales",
    bird: "飛鳥|海鷗|候鳥|麻雀|烏鴉|蝴蝶|翅膀|鳥|bird|birds|wings|sparrow|gulls|gull|butterfly|butterflies",
    light:
      "燈光|路燈|一盞燈|微光|燈火|火苗|蠟燭|燈|星光|星星|星空|星點|亮點|閃爍|星|light|lights|spark|streetlights|lamp|candle|stars|star|sparks",
    boat: "小船|帆船|船|舟|boat|ship|sailboat",
    chair: "椅子|椅背|椅腳|木椅|椅|凳子|椅凳|chair|chairs|seat|stool",
    shoe: "拖鞋|鞋子|鞋尖|皮鞋|鞋底|布鞋|鞋|slipper|slippers|shoe|shoes|sneakers|footwear",
    key: "鑰匙|鎖匙|鑰匙圈|key|keys",
    cup: "馬克杯|茶杯|杯子|咖啡杯|一杯|杯|碗|湯匙|茶匙|cup|mug|teacup|bowl|spoon|teaspoon",
    eye: "眼睛|眼珠|眼眸|雙眼|眼淚|淚滴|eye|eyes|tears|tear",
    time: "時鐘|鐘錶|鐘面|鬧鐘|手錶|指針|clock|clocks|watch|hourglass",
    path: "鐵軌|小路|公路|道路|路徑|馬路|回家的路|橋|road|route|path|bridge|rails",
    dry: "生氣|憤怒|心煩|很煩|好煩|受夠|吶喊|破碎|裂開|斷裂|刺痛|粗糙|焦慮|刮痕|崩潰|撕裂|爆炸|痛|尖銳|angry|rage|furious|frustrated|rough|anxious|broken|crack|scratch|hurt|sharp|torn|shatter",
    pause:
      "留白|空白|留空|空無|安靜|沉默|無聲|孤單|寂寞|孤獨|好空|很空|好累|無言|靜靜|停頓|quiet|blank|silence|silent|solitude|empty|alone|pause|lonely|tired",
  });

  const pigments = {
    red: [
      "#be3929",
      "朱紅",
      "vermilion",
      "硃紅色|硃紅|朱紅色|橘紅色|橙紅色|朱紅|橘紅|橙紅|鮮紅|大紅|紅色|紅的|紅|赤色|red|vermilion|scarlet|crimson",
    ],
    rust: [
      "#803327",
      "棗紅",
      "oxide red",
      "暗紅色|暗紅|酒紅色|酒紅|血紅|磚紅|鐵鏽|burgundy|rust|oxblood|dark red",
    ],
    blue: ["#235494", "群青", "ultramarine", "藍色|藍的|海藍|群青|寶藍|藍|blue|ultramarine|cobalt"],
    navy: ["#173555", "靛青", "indigo", "深藍色|靛藍色|靛藍|深藍|藏青|靛青|indigo|navy|deep blue|dark blue"],
    pale: ["#8aafc1", "水藍", "powder blue", "淡藍色|淡藍|淺藍色|淺藍|天藍|水藍|light blue|pale blue|sky blue"],
    yellow: ["#da9b29", "藤黃", "golden yellow", "金黃色|明黃|黃色|黃的|金色|金黃|黃|yellow|gold|golden"],
    green: ["#397456", "石綠", "malachite", "綠色|綠的|翠綠|綠|墨綠|green|emerald"],
    teal: ["#327b80", "青碧", "blue green", "青色|青綠色|青綠|藍綠|湖綠|teal|turquoise"],
    pink: ["#d58989", "胭脂粉", "rose", "粉紅色|粉紅|粉色|櫻花色|pink|rose"],
    orange: ["#d5682c", "橙橘", "burnt orange", "橙色|橘色|橘黃|橘|橙|orange"],
    purple: ["#765184", "紫藤", "violet", "紫色|紫羅蘭|紫|violet|purple|lavender"],
    brown: ["#885636", "赭石", "ochre", "土色|棕色|褐色|咖啡色|赭色|brown|ochre|umber"],
    grey: ["#7e8584", "岩灰", "slate grey", "灰色|灰|銀色|銀灰|grey|gray|silver"],
    black: ["#222224", "墨黑", "soot", "黑色|黑的|黑墨|烏黑|墨色|黑|black|ink black"],
    white: ["#fffaf0", "鉛白", "chalk white", "白色|白的|雪白|白|white|ivory"],
  };
  const colours = vocabulary(Object.fromEntries(Object.entries(pigments).map(([key, v]) => [key, v[3]])));
  const has = (text, list) => list.split("|").some((cue) => find(text, cue) >= 0);
  // Relate neighbours within a phrase, never force all the fragments into one scene.
  const madeOf =
    /是|像|變成|化成|長成|變作|\b(?:is|are|was|becomes?|turns? into|sounds? like|looks? like|shaped like)\b/;
  const relation =
    /裡|裏|裹|裝進|塞進|藏進|吞|腹中|肚子|包著|包住|\b(?:in|inside|holds?|swallows?|contains?)\b/;
  const washes = new Set(["sea", "mountain", "mist", "rain", "snow", "wind", "tree", "city", "wall", "path"]);

  // A phrase can hold several directions without a comma. Assign each side
  // to its own noun, whether the phrase says "on the left" or "left circle".
  function separateDirections(text, parts) {
    if (parts.length < 2) return;
    for (const [first, second, pattern, reverse] of [
      [
        "left",
        "right",
        /左[邊方側上下端]|右[邊方側上下端]|往[左右]|最[左右]|\b(?:left|right)(?:ward)?\b/g,
        /右|right/,
      ],
      [
        "high",
        "low",
        /上方|上面|空中|天上|[左右][上下]|下方|下面|底下|腳下|\b(?:top|bottom|above|below)\b/g,
        /下|bottom|below/,
      ],
    ]) {
      if (!parts[0][first] || !parts[0][second]) continue;
      for (const item of parts) item[first] = item[second] = false;
      for (const match of text.matchAll(pattern)) {
        const previous = parts.filter((p) => p.end <= match.index).at(-1);
        const next = parts.find((p) => p.i >= match.index + match[0].length);
        const follows =
          previous &&
          /(?:在|靠|向|於|偏|往|\bon the|\bto the|\bis|\bat the)\s*$/.test(
            text.slice(previous.end, match.index),
          );
        const target = follows ? previous : next || previous;
        if (target) target[reverse.test(match[0]) ? second : first] = true;
      }
    }
  }

  function readPiece(raw, original = normalise(raw)) {
    const text = original
      .replace(/\bleave\s+(?:out\b.*|[^.!?,]{1,70}\s+out\b)/g, "")
      .replace(
        /(?:燈(?:光)?(?:沒開|關著|關了|不亮|熄了)|關(?:掉|了)?燈|熄燈)|\b(?:lights? (?:is |are |were |was )?(?:off|out)|turn(?:ed)? off (?:the )?lights?)\b/g,
        "",
      )
      .replace(/(?:沒有|沒有了|無)(?:聲音|光線|顏色|星星|樹|燈|窗戶|眼睛|人)的/g, "")
      .replace(
        /(?:不要|別畫|別補|別加|不用畫|沒有|不想|不開|沒開|不像|不是|並非|不需要|不畫).*?(?=只要|只剩|只想|而是|只有|但是|卻|反而|換成|改成|$)/g,
        "",
      )
      .replace(
        /\b(?:without|omit|exclude|avoid|no|not|(?:don't|do not) (?:want|draw|paint|add|show)|lights off|isn't)\b.*?(?=\b(?:but|just|only|instead|except)\b|$)/g,
        "",
      );
    let hits = locate(text, forms);
    const strokes = gesture.count(text);
    if (strokes && hits.every((h) => h.kind === "dry" || h.kind === "thread" ||
        (h.kind === "light" && gesture.lightIsWeight(text)))) {
      hits = [{ kind: "trace", strokes, i: text.length, end: text.length }];
    }
    const lit = has(text, "亮著|發亮|透光|lit|glowing|glows|shining");
    const coloursHere = locate(text, colours).filter(
      (col) =>
        !hits.some(
          (hit) =>
            // Bare paper, clouds and snow need not change the ink.
            hit.i <= col.i &&
            hit.end >= col.end &&
            /留白|空白|白雲|白眼|紅磚牆|雪/.test(text.slice(hit.i, hit.end)),
        ),
    );
    // A coloured 月 can stand alone as a moon. Avoid matching dates
    // (十二月) or extending it into unrelated compounds such as 月桂.
    for (const col of coloursHere)
      if (/^月(?:$|在|是|往|又)/.test(text.slice(col.end)) && !hits.some(h => h.i === col.end))
        hits.push({ kind: "moon", i: col.end, end: col.end + 1 });
    hits.sort((a, b) => a.i - b.i);
    const wet = has(
      text,
      "濕|潮濕|濕潤|濕的|濕了|滲|融化|化開|糊|暈開|流淚|流動|滲透|濕透|wet|bleed|damp|melt|melting|soft|soaked|dissolve|dissolves",
    );
    const dry = has(
      text,
      "刺|乾燥|乾裂|乾的|粗糙|沙啞|尖銳|尖叫|刮|痛|生氣|破碎|dry|raspy|sharp|rough|broken|furious|cracked",
    );
    const upside = has(
      text,
      "顛倒|倒過來|倒著|反過來|頭朝下|倒立|翻轉|倒掛|upside down|upside-down|inverted|backwards|flipped",
    );
    const up = has(
      text,
      "往上|向上|上升|往天|從地上|朝上|飛上|up|upwards|upward|rise|rises|rising|into the sky",
    );
    const down = has(
      text,
      "往下|向下|下降|墜落|掉下|往海底|沉下|往地底|落下|下沉|down|downwards|downward|descends|sinking|to the seabed|falls",
    );
    const left = has(text, "左邊|左方|左側|左上|左下|左端|往左|最左|left|leftward");
    const right = has(
      text.replace(/\bright (?:now|away|there|here)\b/g, ""),
      "右邊|右方|右側|右上|右下|右端|往右|最右|right|rightward",
    );
    const high = has(
      text,
      "上方|上面|上空|空中|頂端|天上|天空|頂部|左上|右上|上半|top|at the top|above|in the sky|overhead",
    );
    const low = has(
      text,
      "底下|下面|下方|左下|右下|腳下|底部|最底|下半|寄在地底|at the bottom|below|beneath|underfoot|bottom",
    );
    const middle = has(text, "正中|中央|中心|中間|middle|center|centre");
    const small = has(
      text,
      "微小|小小|很小|好小|小的|一小|細小|縮小|小一點|一顆小|一個小|遠方|遠處|微弱|tiny|small|little|distant|minute|faint",
    );
    const big = has(
      text,
      "巨大|很大|好大|大大|好重|碩大|放大|一個大|一顆大|大一點|靠近|沉重|很重|大得|龐大|large|giant|enormous|big|huge|heavy|closer",
    );
    const transparent = has(
      text,
      "半透明|透明|淡淡|隱約|褪色|幾乎看不見|隱形|看不見|transparent|faint|invisible|barely visible|translucent",
    );
    const count = /三[個顆朵隻道片條輪扇]|\bthree\b/.test(text)
      ? 3
      : /[兩二][個顆朵隻道片條輪扇]|一對|\btwo\b/.test(text)
        ? 2
        : 1;
    const flags = {
      wet,
      dry,
      lit,
      upside,
      up,
      down,
      left,
      right,
      high,
      low,
      middle,
      transparent,
      count,
      scale: small ? 0.55 : big ? 1.43 : 1,
    };
    const parts = hits.map((hit) => ({ ...hit, ...flags, raw }));
    for (const part of parts) {
      if (part.kind === "cup" && /缺口|有缺角|\bchipped\b/.test(text)) part.chipped = true;
      if (part.kind === "floor" && /陽光|日光|日照|一塊光|\b(?:sunlight|sunlit|sunbeam)\b/i.test(text))
        part.sunlit = true;
      if (part.kind === "snow") {
        part.settled =
          /積雪|雪地|雪下|地上|地面|窗下|窗底|窗戶下|(?:雪|白)得.*亮|\bsnow\s+(?:under|below|on|beneath|lies|covers|blankets)\b/i.test(
            text,
          );
      }
    }
    separateDirections(text, parts);
    if (!parts.length) {
      // Even an invented syllable can make a mark. A stated exclusion should leave a gap.
      const gap = !text.trim() || (original !== text && !coloursHere.length) || !/[\p{L}\p{N}\p{S}]/u.test(raw);
      // Refusing to turn back describes the speaker's own gesture. It is
      // different from asking the painter to omit a subject.
      const hesitant =
        !/不要畫|別畫|不想畫|\b(?:don't|do not) draw\b/.test(original) &&
        /不(?:想|願)(?:再)?(?:回頭|往回走)|\b(?:don't (?:wanna|want to)|do not want to|won't) (?:turn|go|look) back\b/.test(
          original,
        );
      const weighted =
        !gap && has(text, "重量|沉甸甸|沉重|好重|很重|壓在|重得|weight|heavy|heaviness|weighs on");
      parts.push({
        kind: gap && !hesitant ? "pause" : "trace",
        i: text.length,
        end: text.length,
        ...flags,
        raw,
        hesitant,
        weighted,
      });
    }
    for (const col of coloursHere) {
      const next = parts.find((m) => m.i >= col.end);
      const part = next || parts.at(-1);
      // Do not detach a colour from its object in “a square of red and a blue moon”.
      const previous = parts.filter((m) => m.end <= col.i).at(-1);
      // A colour can be a place or a screen in front of an object.
      if (
        previous &&
        !washes.has(previous.kind) &&
        (/\bbehind (?:the )?(?:colou?r )?$/.test(text.slice(previous.end, col.i)) ||
          (/在$/.test(text.slice(previous.end, col.i)) &&
            /^(?:色)?(?:的)?(?:後面|背後|後方)/.test(text.slice(col.end))))
      ) {
        previous.veil = col.kind;
        continue;
      }
      const afterNoun = previous && /^(?: is| of|是|為|呈|染成)\s*$/.test(text.slice(previous.end, col.i));
      const target = afterNoun && previous.kind !== "sound" ? previous : part;
      if (target.colour) target.second = col.kind;
      else target.colour = col.kind;
    }

    for (let i = 1; i < parts.length; i++) {
      const a = parts[i - 1],
        b = parts[i];
      const join = text.slice(a.end, b.i);
      if (a.kind === "sound" && madeOf.test(join)) {
        b.resonant = true;
        if (a.colour && !b.colour) b.colour = a.colour;
        a.hidden = true;
      }
      if (b.kind === "sound" && a.kind !== "sound" && madeOf.test(join)) {
        a.resonant = true;
        if (b.colour && !a.colour) a.colour = b.colour;
        b.hidden = true;
      }
      // A stair going to the sea floor is a direction, not an instruction to put
      // the staircase inside a tiny vessel. Only enclosing shapes can hold layers.
      const beforeIn = relation.test(join);
      const afterIn = /^(?:的)?(?:裡|裏|之中|中間|內)/.test(text.slice(b.end));
      const holds =
        !afterIn && /^(?:裡|裏|中|內|肚子)|包著|包住|吞|\b(?:holds?|contains?|swallows?)\b/.test(join);
      const receptacle = holds ? a : b;
      const enclosed = holds ? b : a;
      if (
        !receptacle.inside &&
        (beforeIn || afterIn) &&
        (["cup", "window", "circle", "block", "moon", "eye", "fish", "house"].includes(receptacle.kind) ||
          (receptacle.kind === "key" && enclosed.kind === "train"))
      ) {
        receptacle.inside = enclosed;
        enclosed.hidden = true;
      }
      if (a.kind === "sea" && b.kind === "sound") {
        a.resonant = true;
        b.hidden = true;
      }
      if (receptacle.kind === "sea" && (beforeIn || afterIn)) enclosed.low = true;
      if (join.includes("往") && b.kind === "sea" && text.includes("海底")) b.depth = true;
    }
    return { raw, parts: parts.filter((m) => !m.hidden), text };
  }

  function compose(raw, canon, notes) {
    const divisions = raw
      .split(/[，,、。！？!?…；;\n｜|／/]+|\.+(?=\s|[A-Z]|$)/u)
      .map((x) => x.trim())
      .filter(Boolean);
    // Separate a stand-alone request for curatorial context from the scene.
    // A painter in the story remains paintable. Never trim the original words.
    const contextRequest =
      /^(?:(?:請|也請|幫我|請幫我)?(?:帶入|加入|附上|談談|說說|介紹|結合|帶進).*(?:畫家|藝術家).*(?:經歷|故事|經驗|生平|背景)|(?:please )?(?:include|add|bring|share|explain|draw on)\b.*\b(?:painter|artist)(?:['’]s|s)?\b.*\b(?:experience|life|practice|background|story)\b)/i;
    const { kept, boundary, quoted } = meaning.scope(raw, divisions, normalise);
    const scene = kept.filter(p => !p.refusalOnly && !contextRequest.test(p.raw));
    const pieces = kept.flatMap(span => {
      if (scene.length && contextRequest.test(span.raw)) return [];
      let cursor = span.start;
      const phrases = span.refusalOnly ? [span.raw] : gesture.clauses(span.raw).flatMap(meaning.clauses);
      return phrases.flatMap(s => {
        const start = raw.indexOf(s, cursor);
        const end = start + s.length;
        if (start < 0 || end > span.end) throw Error("Lost source phrase");
        cursor = end;
        const subject = materials.subject(normalise(s));
        if (!subject) return [];
        return [{ ...readPiece(s, subject), start, end, quoted: !!quoted[start], refusalOnly: !!span.refusalOnly }];
      });
    });
    // Punctuation alone is still a pause in the reading, even though
    // bare paper has no simulated contact or replay frame.
    if (!pieces.length && (!boundary || boundary.type === "wait"))
      pieces.push({ ...readPiece(raw, ""), start: 0, end: raw.length });
    const relations = meaning.resolve(pieces, {
      normalise, readPiece, locateColours: text => locate(text, colours),
    });
    // A changed adjective cannot reroll the paper, artist or other subjects.
    // Omit completely withdrawn subjects from the supporting reading too.
    // Words on the creator's side of the boundary cannot pick an artist,
    // paper, darkness, layout or edition, even on a later replay.
    const sceneText = boundary || (scene.length < divisions.length && scene.length)
      ? scene.map(p => p.raw).join("。") : raw;
    const subject = relations.length ? pieces.filter(p =>
      !p.bound && p.parts.some(m => !m.withdrawn && !m.modifier && m.kind !== "pause")
    ).map(p => p.raw).join("。") : sceneText;
    const text = normalise(subject);
    const link = reference(subject, canon, notes);
    const layers = [];
    for (const p of pieces) {
      const single = p.parts.length === 1 && p.parts[0];
      if (p.refusalOnly || p.bound || single?.modifier || single?.withdrawn) continue;
      const previous = layers.at(-1);
      if (gesture.bind(previous, p)) {
        single.modifier = true;
        continue;
      }
      if (single?.strokes) gesture.start(single, normalise(p.raw));
      if (
        single &&
        previous && !p.quoted && !previous.ambiguous &&
        single.kind === "trace" &&
        /^(?:牠|它|他|她|it |they )/i.test(p.raw) &&
        (single.low || single.high)
      ) {
        previous.low = single.low;
        previous.high = single.high;
        single.modifier = true;
        continue;
      }
      if (
        single &&
        previous && !p.quoted && !previous.ambiguous &&
        single.kind === "trace" &&
        previous.kind !== "pause" &&
        /^(?:再|往|向|移到|把它|讓它|move |further |more )/.test(normalise(p.raw)) &&
        (single.up || single.down || single.left || single.right || single.low || single.high)
      ) {
        // Pigment has already been resolved and filtered by explicit exclusions.
        for (const key of ["up", "down", "left", "right", "low", "high"])
          if (single[key]) previous[key] = true;
        single.modifier = true;
      } else {
        const visible = p.parts.filter(m => !m.withdrawn && !m.modifier);
        if (p.quoted || visible.length > 1 || single?.count > 1)
          for (const m of visible) m.ambiguous = true;
        layers.push(...visible);
      }
    }
    meaning.reserve(layers, boundary);
    const quiet = has(
      text,
      "留白|安靜|空白|空蕩|寂靜|孤單|沒有人|只有|空的|別填滿|blank|quiet|silence|space|silent|empty|alone|sparse|stillness",
    );
    const dense = has(
      text,
      "滿滿|填滿|密密麻麻|擁擠|好擠|很擠|擠滿|好多|擠在一起|密集|爆炸|混亂|dense|packed|everywhere|full of|crowded|chaos|many",
    );
    const dark = has(
      text,
      "漆黑|黑暗|暗的|黑夜|夜裡|夜晚|夜色|夜空|深夜|半夜|晚上|午夜|凌晨|黑底|黑色背景|沒開燈|燈沒開|燈關著|關燈|不開燈|不想開燈|關掉燈|關了燈|燈熄了|熄燈|turned off the light|light is off|lights are off|lights out|night|midnight|dark|darkness|black background|no light|lights off",
    );
    // Bound paint work on long passages. Preserve every character in the written note.
    // Sample across the whole passage, including the final image.
    if (relations.some(r => r.type === "withdrawal") && layers.every(m => m.kind === "pause"))
      layers.length = 0;
    const active = layers.length <= 18 ? layers : sample(layers, relations);
    const focus = active.filter((m) => !washes.has(m.kind) && m.kind !== "pause");
    // A repeated sound keeps its shape. The space between two utterances
    // controls where the next mark falls. No private text is retained on disk.
    if (focus.length > 1 && focus.every((m) => m.kind === "trace")) {
      let offset = 0,
        time = 0;
      for (const mark of focus) {
        const index = raw.indexOf(mark.raw, offset);
        const gap = index < 0 ? "" : raw.slice(offset, index);
        const silence = Math.min(
          8,
          Array.from(gap).reduce((n, c) => n + (/[。…\n.!?]/.test(c) ? 1 : 0.4), 0),
        );
        time += silence + 2;
        mark.beat = time;
        offset = index + mark.raw.length;
      }
      for (const mark of focus) mark.rhythmX = (mark.beat / (time + 2)) * 1000;
    }
    const counts = {};
    for (const mark of active) {
      const index = focus.indexOf(mark);
      mark.ordinal = counts[mark.kind] || 0;
      counts[mark.kind] = mark.ordinal + 1;
      mark.order = index;
      mark.groupSize = focus.length;
      meaning.placement(mark);
    }
    const bare = !active.length || (!!boundary && active.every(m => m.kind === "pause"));
    const material = materials.read(normalise(sceneText), bare ? null : link?.work);
    const groundKey = active.map(m => m.strokes ? "gesture" :
      m.kind === "trace" || m.kind === "pause" ? m.raw : m.kind).join("|");
    const ids = new Set(active.map(m => m.id));
    return { raw, link: bare ? null : link, material,
      boundary, bare, sceneText, pieces, marks: active, quiet, dense, dark, counts, groundKey,
      relations: relations.filter(r => r.type === "withdrawal" || ids.has(r.target)) };
  }

  function sample(layers, relations) {
    const keep = new Set([layers.at(-1)]);
    // Give the most recent resolved edits priority over evenly spaced fill.
    const byId = new Map(layers.map(m => [m.id, m]));
    for (const r of relations.slice().reverse()) {
      if (keep.size < 18 && byId.has(r.target)) keep.add(byId.get(r.target));
    }
    const other = layers.filter(m => !keep.has(m));
    const slots = 18 - keep.size;
    for (let i = 0; i < slots; i++) keep.add(other[Math.round(i * other.length / slots)]);
    return layers.filter(m => keep.has(m));
  }

  // Follow the order of the description without recomposing the other shapes.
  // A modifying phrase belongs to the same stage as its subject.
  function stages(model) {
    if (model.bare) return [];
    const active = new Set(model.marks);
    const result = [];
    for (const piece of model.pieces) {
      if (piece.suppressed) continue;
      const marks = piece.parts.filter((p) => active.has(p));
      if (marks.length) result.push({ raw: piece.raw, marks, pieces: [piece] });
      else if (piece.parts.some((m) => m.modifier) && result.length &&
               (!piece.bound || result.at(-1).marks.some(m => m.id === piece.bound))) {
        result.at(-1).pieces.push(piece);
      }
    }
    return result;
  }
  // Unlike stages (final composition groups), each frame is a complete
  // prefix. The final state may have exactly as many objects as the first.
  function frames(model) {
    const edits = new Map();
    for (const r of model.relations) {
      if (!r.old) continue;
      if (!edits.has(r.target)) edits.set(r.target, []);
      edits.get(r.target).push(r);
    }
    // Freeze plain score data only. In particular, never freeze an
    // attachment, the live model, or a hand sample as a side effect.
    const copy = item => {
      if (!item || typeof item !== "object" || Object.isFrozen(item)) return item;
      if (Array.isArray(item)) return Object.freeze(item.map(copy));
      return Object.freeze(Object.fromEntries(Object.entries(item).map(([k,v]) => [k, copy(v)])));
    };
    const current = new Map();
    const timeline = [];
    for (const stage of stages(model)) {
      const events = stage.marks.flatMap(m => edits.get(m.id) || []).sort((a,b) => a.to - b.to);
      const versions = [];
      for (const m of stage.marks) current.set(m.id, copy(m));
      for (const event of events.slice().reverse()) {
        const final = current.get(event.target);
        versions.unshift(final);
        current.set(event.target, copy(meaning.placement({ ...final, ...event.old })));
      }
      const push = (items, focus, relation) => {
        const first = items[0], last = items.at(-1);
        const raw = model.raw.slice(first.start, last.end);
        const marks = Object.freeze([...current.values()]);
        const pieces = items.map(({ raw, start, end }) => ({ raw, start, end }));
        timeline.push(copy({ raw, pieces, marks, focus, relation }));
      };
      const segment = (start, end) => stage.pieces.filter(p => {
        const i = model.pieces.indexOf(p);
        return i >= start && i < end;
      });
      push(segment(0, events[0]?.start ?? Infinity), stage.marks.map(m => current.get(m.id)));
      events.forEach((event, i) => {
        current.set(event.target, versions[i]);
        push(segment(event.start, events[i + 1]?.start ?? Infinity), [versions[i]], event);
      });
    }
    return Object.freeze(timeline);
  }

  const pigmentMentions = raw => locate(normalise(raw), colours).map(hit => hit.kind);
  return { compose, reference, pigments, pigmentMentions, stages, frames };
})();
if (typeof module !== "undefined") module.exports = AtelierReading;
