/** Bilingual Studio copy, examples, decision prose, media labels, and note formatter. */
import type { Mark } from "./meaning.js";
import type AtelierMedia from "./media.js";
import type { Model } from "./reading.js";

export type Locale = "zh" | "en";
export type Media = ReturnType<
  typeof AtelierMedia["analyzeImage"] | typeof AtelierMedia["analyzeVideoFrames"] | typeof AtelierMedia["analyzeAudioPCM"]
>;
export type Description = Pick<Model, "marks" | "relations"> &
  Partial<Pick<Model, "dense" | "quiet" | "dark">> & {
    pieces: { raw: string }[];
  };

export const STUDIO_COPY = {
  pageTitle: ["心裡的畫 · atelier", "Paint in words · atelier"],
  gallery: ["典藏畫廊", "Collection"],
  lessons: ["紙上課", "Lessons"],
  scale: ["紙上尺度", "Print size"],
  about: ["關於", "About"],
  kicker: ["心裡的畫", "Paint in words"],
  title1: ["把心裡的畫，", "A painting,"],
  title2: ["說出來。", "in your words."],
  intro: [
    "幾個顏色、一段記憶，或是完全不相干的事。",
    "A sound, a colour, a memory. They don’t have to make sense together.",
  ],
  words: ["自由描述，最多 600 個字", "A free description, up to 600 characters"],
  insert: ["帶入範例", "Use example"],
  clear: ["清空文字", "Clear text"],
  make: ["讓文字入畫", "Paint my words"],
  privacy: ["文字只在此裝置上處理", "Your words stay on this device"],
  onlyText: ["只用文字", "Use text only"],
  cadence: [
    "紙下方的墨線跟著說話的音量變粗、變細。停頓的地方，讓紙透出來。",
    "The line at the foot of the page follows the volume of the voice. Pauses leave the paper bare.",
  ],
  foot: ["一段描述，一幅未完成的畫。", "One description, one unfinished painting."],
  how: ["畫是怎麼生成的", "How it works"],
  revise: ["修改原話", "Edit my words"],
  own: ["你的原話", "Your words"],
  onPaper: ["落在紙上", "On paper"],
  studioNote: ["畫家的來處", "From a painter’s life"],
  source: ["作品出處", "Source"],
  materials: ["這一筆的質地", "How the marks take shape"],
  noteFile: ["保存創作手記", "Save notes"],
  copy: ["複製畫面描述", "Copy description"],
  making: ["正在落筆", "Laying down ink"],
  prev: ["上一幅範例", "Previous example"],
  next: ["下一幅範例", "Next example"],
  edition: ["另一版", "Another draft"],
  pen: ["親手加一筆", "Draw on it"],
  done: ["完成", "Done"],
  save: ["下載畫稿", "Save PNG"],
  undo: ["復原一筆", "Undo stroke"],
  redo: ["重做一筆", "Redo stroke"],
  enlarge: ["放大畫面", "Enlarge painting"],
  close: ["關閉", "Close"],
  infoTitle: ["畫裡有一個人的來處", "There is a life behind a painting"],
  philosophy: [
    "一張畫可以很不像眼前的世界，卻很像一個人的經歷。你可以把沒說完的話、矛盾的感覺，甚至不存在的東西，放在一起。這裡不用先學會畫畫。",
    "A painting can look very little like the world outside and feel close to the life of the person who made it. Bring unfinished thoughts, contradictions and impossible things. No drawing experience needed.",
  ],
  method: [
    "用自己的話描述。點「本機聽寫」可用繁中或英文說一段話，先看逐字稿，改完再入畫。繁中和英文的顏色、形狀、方向與感官詞，會改變紙上的墨跡。讀不懂的片段則依字形、長短和停頓落筆。工具在瀏覽器中依規則繪製，無法辨認每一種事物，也不替你的心情下定義。",
    "Write freely, or tap “Speak locally” in Chinese or English. Edit the transcript before painting. Words for colour, shape, direction and sensation in Chinese and English guide the marks. Unfamiliar fragments leave traces through their characters, duration and pauses. The browser draws by rules. It cannot recognise every subject or tell you what you feel.",
  ],
  policy: [
    "有合適的線索時，會附上一位畫家的故事。你可以改寫原話、在紙上添一筆，或只留下文字。畫稿和手記分開下載。本站不傳送或儲存輸入內容，重新整理就會清空。聽寫限已安裝語言包的本機辨識，最長 30 秒。不儲存錄音。館藏連結會開啟外部網站。",
    "A painter’s story accompanies a draft when there is a connection. Revise your words or add a stroke. Art and notes download separately. This page does not transmit or store your words. Refreshing clears the work. Speech requires an installed on-device language pack and stops after 30 seconds. No recording is saved. Source links open external sites.",
  ],
  downloaded: ["已準備好畫稿，圖中不含原文", "PNG ready, without your text"],
  copied: ["已複製畫面描述", "Description copied"],
  saveFallback: ["無法直接複製，已另存成文字檔", "Clipboard unavailable. Saved a text file instead."],
  saveError: [
    "無法下載。可在放大的畫面上長按或按右鍵儲存。",
    "Could not download. Enlarge and use your browser’s Save Image command.",
  ],
  painted: ["畫稿已完成。可下載或親手加一筆。", "Your draft is ready to save or draw on."],
  sampleReady: ["已帶入範例。可以改寫任何一段。", "Example inserted. Edit any part you like."],
  draft: ["畫稿", "Draft"],
  sampleLabel: ["範例", "Example"],
  process: ["逐句看畫", "By passage"],
  chronicle: ["研習與手繪", "Study & hand"],
  gesture: ["看這一筆", "Follow the brush"],
  keepMoment: ["到這裡就好", "Keep this moment"],
  earlier: ["上一段", "Previous passage"],
  later: ["下一段", "Next passage"],
  added: ["你留下的筆跡", "Marks by hand"],
  handNote: [
    "這幾筆沿著手移動的路徑留下。線條在哪裡轉彎、停下，都照原樣保留。",
    "These lines follow your hand. Each turn and stopping point stays as you drew it.",
  ],
  prior: ["上一稿 · 保留手繪筆跡", "Previous draft · Hand marks kept"],
  start: ["另起一幅", "New work"],
  blank: ["從白紙開始", "Start with blank paper"],
  takeOver: ["接著畫", "Take the brush"],
  paperReady: ["紙留好了。", "The paper is yours."],
  resume: ["回畫稿", "Back to draft"],
  perspective: ["創作手記 · 一種讀法", "Studio notes · One reading"],
  personal: ["創作手記 · 我的改寫", "Studio notes · My revision"],
  otherView: ["看 Atelier 對這段原話的讀法", "Read Atelier’s interpretation"],
  rewrite: ["改寫", "Rewrite"],
  cancel: ["取消", "Cancel"],
  apply: ["保留改寫", "Keep revision"],
  restore: ["帶入原讀法", "Use original reading"],
  notes: ["創作手記", "Studio notes"],
  noteSaved: ["手記已另存為文字檔", "Notes saved as a text file"],
  swatches: [
    ["靛墨", "朱紅", "粉白"],
    ["Indigo ink", "Vermilion", "Chalk"],
  ],
  penTip: ["直接在畫上落筆，線條會照原樣保留。", "Draw on the print. No smoothing is applied."],
  generationFailed: [
    "這一稿沒畫完。文字還在，可以再試一次。",
    "This draft didn’t finish. Your words are still here.",
  ],
  artistLabel: ["選擇畫家風格", "Choose a master"],
  artistAuto: ["畫家風格：依線索自動對應（48 位公有領域典藏）", "Style: Auto-match from 48 public-domain masters"],
  eastAsianGroup: ["東亞典藏 (24)", "East Asian Canon (24)"],
  westernGroup: ["西洋典藏 (24)", "Western Canon (24)"],
  pickImage: ["圖片", "Image"],
  pickVideo: ["影片", "Video"],
  pickAudio: ["聲音", "Sound"],
  clearMedia: ["移除素材", "Remove media"],
  mediaError: [
    "無法讀取這份素材。請換一個本地圖片、影片或聲音檔。",
    "Could not read that file. Try a local image, video, or audio file.",
  ],
  mediaLoading: ["正在本機解析素材…", "Reading media locally…"],
  compare: ["對照風格", "Compare styles"],
  compareTitle: ["不同畫家的同一份素材", "Same input across different masters"],
  compareSub: [
    "點選任一位畫家，以對方的色彩與筆法重新轉譯這份素材。所有運算都在本機完成。",
    "Select any master to repaint this input through their pigment and brushwork grammar locally.",
  ],
  compareMore: ["換一組畫家", "Next six masters"],
  compareApply: ["以此畫家重繪", "Paint with this master"],
} as const;

export type StudioLabel = Exclude<keyof typeof STUDIO_COPY, "swatches">;

export const STUDIO_EXAMPLES = [
  {
    title: ["想念是一頭鯨", "A whale of longing"],
    lines: [
      "想念是一頭鯨，游過朱紅色的月亮。\n幾隻小鳥飛過，深藍的海在呼吸。",
      "Longing is a whale, swimming past a vermilion moon.\nLittle birds fly by. The deep blue sea is breathing.",
    ],
  },
  {
    title: ["濕漉漉的星期三", "A wet Wednesday"],
    lines: [
      "星期三是濕的。樓梯往海底長。\n媽媽的聲音是一顆紅色方塊。",
      "Wednesday is wet. Stairs grow down to the seabed.\nMy mother’s voice is a red square.",
    ],
  },
  {
    title: ["光還在樓上", "Upstairs, still lit"],
    lines: [
      "外婆家的窗戶還亮著。\n黃色的風，吹過一片漂在空中的森林。",
      "Grandma’s window is still lit.\nA yellow wind passes through a forest floating in the sky.",
    ],
  },
  {
    title: ["鞋尖的方向", "Which way the shoes point"],
    lines: [
      "爸爸把木椅旁的拖鞋轉向屋裡。\n我覺得，那是他說歡迎的方式。",
      "Dad turns the slippers by the chair inward.\nI think that is his way of saying welcome.",
    ],
  },
  { title: ["兩聲以後", "After the second sound"], lines: ["嗯 … 嗯 … 喀。", "mm … mm … k"] },
  {
    title: ["不開燈的晚上", "Lights off"],
    lines: [
      "會議結束了，腦袋還是很吵。\n我坐在地板上，不想開燈。",
      "The meeting ended. My head is still too loud.\nI sit on the floor. Lights off.",
    ],
  },
  {
    title: ["筆停在半路", "Halfway"],
    lines: ["一筆，往右，畫到一半就停。剩下我自己來。", "One stroke to the right. Stop halfway. I'll take it from here."],
  },
  {
    title: ["也許是藍的", "Maybe blue"],
    lines: ["月亮是紅的……也許是藍的。", "The moon is red… maybe blue."],
  },
  {
    title: ["去與回", "Out and back"],
    lines: ["我想回家，又不想回家。", "I want to go home, and I don’t want to go home."],
  },
] as const;

export const bothText = (lang: Locale, zh: string, en: string) => (lang === "zh" ? zh : en);
export const trLabel = (lang: Locale, key: StudioLabel) => STUDIO_COPY[key][lang === "zh" ? 0 : 1];

const MARK_NAMES: Record<string, [string, string]> = {
  moon: ["月亮", "moon"],
  sun: ["太陽", "sun"],
  circle: ["圓", "circle"],
  block: ["方塊", "square"],
  triangle: ["三角形", "triangle"],
  mountain: ["山", "mountains"],
  sea: ["海", "water"],
  stairs: ["樓梯", "stairs"],
  sound: ["聲音", "sound"],
  rain: ["雨線", "rain"],
  snow: ["雪", "snow"],
  mist: ["水痕", "wash"],
  wind: ["風", "wind"],
  thread: ["線", "thread"],
  window: ["窗", "window"],
  floor: ["地板", "floor"],
  house: ["房屋", "house"],
  city: ["街景", "street"],
  wall: ["磚牆", "brick wall"],
  train: ["列車", "train"],
  tree: ["樹", "trees"],
  flower: ["花葉", "petals"],
  fish: ["魚", "fish"],
  whale: ["鯨", "whale"],
  bird: ["飛鳥", "birds"],
  light: ["光點", "light"],
  boat: ["船", "boat"],
  cup: ["器皿", "vessel"],
  chair: ["椅子", "chair"],
  shoe: ["鞋", "footwear"],
  key: ["鑰匙", "key"],
  eye: ["眼睛", "eye"],
  time: ["鐘面", "clock"],
  path: ["路", "path"],
  dry: ["刮痕", "rough marks"],
  pause: ["間隔", "gap"],
  trace: ["筆觸", "mark"],
};

// Caption the decisions, never guess what a person's private symbols stand for.
export function describeDraft(m: Description, lang: Locale, pigments: Record<string, string[]>): string {
  const both = (zh: string, en: string) => bothText(lang, zh, en);
  const a = m.marks;
  const find = (kind: string) => a.find((f) => f.kind === kind);
  const has = (kind: string) => a.some((f) => f.kind === kind);
  const lines: string[] = [];
  const say = (zh: string, en: string) => lines.push(both(zh, en));
  const name = (f: Mark) => both(...MARK_NAMES[f.kind]);
  const inside = a.find((f) => f.inside);
  const resonant = a.find((f) => f.resonant);
  const veiled = a.find((f) => f.veil);
  const relation = m.relations?.at(-1);
  if (relation?.type === "withdrawal" || !a.length)
    return both("這一處不落筆，回看也留白。", "Leave this part unpainted, including on replay.");
  const target = relation && a.find((mark) => mark.id === relation.target);
  if (target && relation.type === "ambivalence")
    return both("去勢和回勢之間提起筆，留一道細白。", "Lift the brush between the outward and returning movements.");
  if (target?.ambivalence === "out" || a.some((mark) => mark.ambivalence === "out"))
    return both("筆先往前，半途離紙。", "The brush moves out and lifts.");
  if (target && relation.attribute === "colour") {
    const c = pigments[relation.after!];
    if (relation.type === "tentative")
      return both(
        "只在" + name(target) + "邊緣試一點" + c[1] + "，弧線留一段空隙。",
        "Try a touch of " + c[2] + " at the edge of the " + name(target) + ". Leave the arc open.",
      );
    if (relation.type === "coexistence" && relation.before) {
      const base = pigments[relation.before];
      return both(
        name(target) + "裡的" + base[1] + "和" + c[1] + "都留著。",
        "Keep both " + base[2] + " and " + c[2] + " in the " + name(target) + ".",
      );
    }
    return both(
      "把" + name(target) + "留在原處，照後來的說法改用" + c[1] + "。",
      "Keep the " + name(target) + " in place. Use " + c[2] + " for the revised colour.",
    );
  }
  if (target && ["x", "y"].includes(relation.attribute)) {
    const positions: Record<string, [string, string]> = {
      left: ["左邊", "the left"],
      middle: ["中央", "the centre"],
      right: ["右邊", "the right"],
      high: ["上方", "the top"],
      low: ["下方", "the bottom"],
    };
    const pos = positions[relation.after!];
    return both(
      "把同一個" + name(target) + "移到" + pos[0] + "。",
      "Move the same " + name(target) + " to " + pos[1] + ".",
    );
  }
  if (target && relation.attribute === "direction")
    return target.up
      ? both("筆勢改往上走。", "Turn the stroke upward.")
      : both("筆勢改往下走。", "Turn the stroke downward.");
  const counted = a.find((mark) => mark.strokes);
  if (counted?.gestures) {
    const phrases = counted.gestures.map((g, i) => {
      const words = [];
      if (g.weight === "heavy") words.push(both("重按", "press firmly"));
      if (g.weight === "light") words.push(both("輕觸", "touch lightly"));
      if (g.weight === "light-heavy") words.push(both("先輕後重", "start light and press down"));
      if (g.weight === "heavy-light") words.push(both("先重後輕", "press down and ease up"));
      if (g.pace) words.push(g.pace === "slow" ? both("慢行", "move slowly") : both("快走", "move quickly"));
      if (g.hold) words.push(both("停一下再走", "pause and continue"));
      if (g.end === "half") words.push(both("停在一半", "stop halfway"));
      if (g.end === "open") words.push(both("留一段不走完", "leave a stretch unpainted"));
      if (g.end === "hook") words.push(both("回鋒", "turn the tip back"));
      if (g.end === "flick") words.push(both("向上挑起", "flick up"));
      if (g.reverse) words.push(both("逆入", "enter against the stroke"));
      if (g.dry) words.push(both("留出飛白", "let the dry fibres part"));
      if (!words.length) words.push(both("走到收鋒處", "follow through to the lift"));
      return both("第" + (i + 1) + "筆", "Stroke " + (i + 1) + ", ") + words.join(both("，", ", "));
    });
    lines.push(phrases.join(both("。", ". ")) + both("。", "."));
  }
  if (a.some((mark) => mark.hesitant))
    say(
      "筆壓一點一點放輕，最後幾根筆毛離開紙面。",
      "The pressure eases until the last few bristles lift away.",
    );
  if (a.some((mark) => mark.weighted))
    say(
      "在筆跡的下緣來回疊三次，讓那裡的顏色厚起來。",
      "Three passes of the brush build up colour along the lower edge.",
    );
  if (has("wall"))
    say(
      "磚縫每隔一排就錯開半格，牆邊留著幾塊沒刷滿的顏色。",
      "Stagger the joints by half a brick. Leave some of the outer bricks only partly inked.",
    );
  if (has("train") && m.dense && m.quiet)
    say(
      "把小小的車窗緊挨著排成窄窄一帶，上面多留一些空處。",
      "Pack the carriage windows into a narrow band. Leave more room above them.",
    );
  if (inside?.inside)
    say(
      "把" + name(inside.inside) + "縮進" + name(inside) + "裡，邊界就停在那道輪廓上。",
      "The " + name(inside.inside) + " fits inside the " + name(inside) + ". Its edges stop at the outline.",
    );
  if (veiled) {
    const c = pigments[veiled.veil!];
    say(
      "先畫" + name(veiled) + "，再罩上薄薄的" + c[1] + "。顏色有了前後，輪廓還透得出來。",
      "Paint the " +
        name(veiled) +
        " first. Float " +
        c[2] +
        " over it, leaving parts of its outline visible through the wash.",
    );
  }
  if (resonant && resonant.kind !== "sea")
    say(
      "讓聲音長成" + name(resonant) + "，細線從兩側顫出來。",
      "Sound takes the shape of a " + name(resonant) + ", with a tremor of lines on each side.",
    );
  if (has("stairs") && has("sea")) {
    if (find("stairs")?.down)
      say(
        "樓梯一階階穿過水面，越往下，透出來的水色越多。",
        "Step by step, the staircase passes through the surface. More of the water shows through as it descends.",
      );
    else
      say(
        "把樓梯和水面疊在一起，讓硬邊跟著水紋斷開。",
        "The steps overlap the water. Hard edges break into ripples.",
      );
  }
  if (has("whale") && (has("moon") || has("sea"))) {
    say(
      "用側鋒帶過鯨背，腹部只留細線。把最重的身體懸在半空。",
      "A broad stroke follows the whale’s back. Fine lines trace its belly. The heaviest body hangs in the air.",
    );
  }
  const bound = a.find((f) => f.left || f.right || f.low || f.high || f.upside);
  if (bound) {
    if (bound.upside)
      say(
        "讓" + name(bound) + "倒過來，紙的上方也能承重。",
        "Turn the " + name(bound) + " upside down and let the top of the page carry weight.",
      );
    else {
      const where = bound.left
        ? ["偏左", "towards the left"]
        : bound.right
          ? ["偏右", "towards the right"]
          : bound.high
            ? ["上方", "near the top"]
            : ["下方", "near the foot"];
      say(
        "把" + name(bound) + "留在紙面" + where[0] + "，讓另一側透氣。",
        "Leave the " + name(bound) + " " + where[1] + " of the sheet and keep room on the other side.",
      );
    }
  }
  const colour = a.find((f) => f.colour && !f.revision);
  if (colour && lines.length < 2) {
    const c = pigments[colour.colour!];
    say(
      "把" + c[1] + "留給" + name(colour) + "，顏料薄的地方露出紙紋。",
      "Give the " +
        name(colour) +
        " a layer of " +
        c[2] +
        ". Where the pigment thins, the grain shows through.",
    );
  }
  if (has("shoe"))
    say(
      "讓鞋尖定下視線的方向。腳跟的位置磨淡一點，留住穿過的痕跡。",
      "The toes set a direction for the eye. Lighter pigment at the heels suggests where a foot has rested.",
    );
  if (has("chair"))
    say("把椅面畫成略斜的四邊形，讓座位空著。", "A skewed quadrilateral makes a seat. Leave it unoccupied.");
  if (has("key"))
    say(
      "鑰匙斜放，齒尖有兩個小小的缺口，圓孔裡透出紙色。",
      "A key lies at an angle. Two teeth break its edge. The paper shows through the bow.",
    );
  if (has("snow")) {
    if (find("snow")?.settled)
      say(
        "用一層薄白蓋住深色斜線，只讓下緣露出來。積雪的亮度在那道邊上停住。",
        "A band of pale snow covers a slanting stroke. Only its lower edge comes through.",
      );
    else
      say(
        "雪落成大大小小的點，有幾片和紙白融在一起。",
        "Snow falls in flecks of different sizes. A few disappear into the paper.",
      );
  }
  if (has("window"))
    say(
      "用橫線和直線分出幾塊窗格，把外面的景色暫時留在畫外。",
      "Crossed strokes divide the window into panes. The view beyond can wait.",
    );
  if (m.dark)
    say(
      "先鋪一層暗色，讓沒畫滿的地方也有重量。",
      "A dark ground gives even the unmarked parts of the sheet some weight.",
    );
  if (has("sound"))
    say(
      "把聽見的聲響拉成幾道起伏的線，讓它們錯開一點。",
      "Sound runs across the page in lines slightly out of step with each other.",
    );
  if (has("dry") || a.some((f) => f.dry))
    say(
      "筆拖得很快，墨在紙紋上分岔，中途露出幾道白。",
      "A fast brush splits against the grain and lets narrow streaks of paper through.",
    );
  if (has("mist") || a.some((f) => f.wet))
    say(
      "在還沒乾的地方疊一層水色，邊緣慢慢散開。",
      "One wash settles into another before it dries. The edges spread.",
    );
  if (has("rain"))
    say(
      "雨落成長短不一的細線，穿過各層色塊。",
      "Fine rain marks of different lengths cross the planes of colour.",
    );
  if (has("mountain"))
    say(
      "讓遠處的輪廓淡下來，近處用短筆一層層疊出重量。",
      "Far contours fade while short strokes build weight in the foreground.",
    );
  if (has("sea"))
    say(
      "在一層一層的水色之間，用短筆帶出碎光。",
      "Short dabs catch light between overlapping bands of water.",
    );
  if (m.quiet || has("pause"))
    say(
      "有一段刻意不落筆，把那個停頓留在紙上。",
      "A stretch of untouched paper keeps the pause in the sentence.",
    );
  if (!counted && a.every((f) => f.kind === "trace") && m.pieces.length > 1) {
    if (new Set(m.pieces.map((p) => p.raw)).size < m.pieces.length)
      say(
        "重複的音節沿用同一個筆勢，停頓的地方讓紙露出來。",
        "Repeated syllables keep the same gesture. Paper shows through the pauses.",
      );
    else
      say(
        "每個片段各落一筆。它們可以在紙上相遇，不用接成一個故事。",
        "The fragments land separately on the same sheet, free to meet without becoming a story.",
      );
  }
  if (has("bird"))
    say(
      "兩道弧線一收一放，翅膀中間只剩一個微小的轉折。",
      "Two curved strokes meet at the tiny bend between the wings.",
    );
  if (has("wind"))
    say(
      "讓相鄰的細線在紙面散開，交叉以後，又往不同的方向去。",
      "Fine lines fan apart, cross and go their separate ways.",
    );
  if (has("tree"))
    say(
      "枝條越分越細，讓遠處的樹幹慢慢淡進紙面。",
      "The branches split into finer strokes. Distant trunks fade into the paper.",
    );
  if (find("floor")?.sunlit)
    say(
      "斜斜鋪一片薄金色，讓光跨過木板接縫，越靠近腳邊就越寬。",
      "A thin wash of gold crosses the floorboards. The patch of light widens as it approaches.",
    );
  else if (has("floor"))
    say(
      "用長短錯落的接縫壓低視線，留出一片人可以坐下來的地板。",
      "Staggered seams bring the eye down to floor level, leaving room for someone to sit.",
    );
  if (!counted && has("trace") && lines.length < 2)
    say(
      "一段話的長短決定筆痕的疏密，每個字都讓線條的高低有一點變化。",
      "The length of the fragment sets the spacing. Each character shifts the height of a stroke.",
    );
  if (!lines.length)
    say(
      "先把" + name(a[0]) + "的輪廓留在紙上。邊緣有幾處斷開，能看到底下細細的紙紋。",
      "The outline of the " + name(a[0]) + " breaks in places and lets the fine grain of the paper through.",
    );
  return lines.slice(0, 2).join(both("", " "));
}

export function mediaSummaryText(media: Media | null, lang: Locale): string {
  if (!media) return "";
  if (media.kind === "video") {
    return bothText(
      lang,
      "影片素材 · " + media.frameCount + " 幀",
      "Video · " + media.frameCount + " frames",
    );
  }
  if (media.kind === "audio") {
    return bothText(
      lang,
      "聲音素材 · " + media.duration.toFixed(1) + " 秒",
      "Sound · " + media.duration.toFixed(1) + " s",
    );
  }
  const w = media.meta?.sourceWidth || media.meta?.width || 0;
  const h = media.meta?.sourceHeight || media.meta?.height || 0;
  return bothText(lang, "圖片素材 · " + w + "×" + h, "Image · " + w + "×" + h);
}

export function mediaAutoLabel(media: Media, lang: Locale): string {
  if (media.kind === "video") {
    return bothText(
      lang,
      "影片轉譯 · " + media.frameCount + " 幀",
      "Video transfer · " + media.frameCount + " frames",
    );
  }
  if (media.kind === "audio") {
    return bothText(
      lang,
      "聲音轉譯 · " + media.duration.toFixed(1) + " 秒",
      "Sound transfer · " + media.duration.toFixed(1) + " s",
    );
  }
  const w = media.meta?.sourceWidth || media.meta?.width || 0;
  const h = media.meta?.sourceHeight || media.meta?.height || 0;
  return bothText(lang, "圖片轉譯 · " + w + "×" + h, "Image transfer · " + w + "×" + h);
}

export interface StudioNotesInput {
  lang: Locale;
  edition: number;
  raw: string;
  noteTitle: string;
  perspective: string;
  decisions: string;
  hasGesture: boolean;
  surface: string | null;
  steps: { title: string; caption: string }[];
  strokeCount: number;
  artist?: {
    note: string;
    artist: string;
    artistYears: string;
    title: string;
    year: string | number;
    museum: string;
    sourceUrl: string;
  } | null;
}

export function buildStudioNotesText(input: StudioNotesInput): string {
  const { lang, edition, raw, noteTitle, perspective, decisions, hasGesture, surface, steps, strokeCount, artist } = input;
  const tr = (key: StudioLabel) => trLabel(lang, key);
  const both = (zh: string, en: string) => bothText(lang, zh, en);
  const paragraphs = [
    "atelier   /   " + tr("notes") + "   ·   " + tr("draft") + " " + (edition + 1),
    tr("own") + "\n" + raw,
  ];
  if (perspective.trim()) paragraphs.push(noteTitle + "\n" + perspective);
  paragraphs.push(tr("onPaper") + "\n" + decisions);
  if (hasGesture) {
    paragraphs.push(
      both(
        "指定筆觸的歷程由原話推演。逐句畫面依描述次序疊放。典藏研習另有自己的筆序。",
        "Named strokes are inferred from the text. Passage views accumulate phrases. Collection studies use a separate score.",
      ),
    );
  }
  if (surface !== null) paragraphs.push(tr("materials") + "\n" + surface);
  if (steps.length > 1) {
    const lines = steps.map((s, i) => i + 1 + ". " + s.title + "\n" + s.caption);
    paragraphs.push(tr("process") + "\n" + lines.join("\n\n"));
  }
  if (strokeCount) {
    paragraphs.push(
      both(
        "另有 " + strokeCount + " 筆親手留下的線條。",
        "Hand-drawn strokes added to this draft — " + strokeCount + ".",
      ),
    );
  }
  if (artist) {
    paragraphs.push(
      tr("studioNote") +
        "\n" +
        artist.note +
        "\n" +
        artist.artist +
        " (" +
        artist.artistYears +
        ") · " +
        artist.title +
        " · " +
        artist.year +
        "\n" +
        artist.museum +
        "\n" +
        artist.sourceUrl +
        "\n" +
        both("典藏文字", "Collection text") +
        " © bynanci / Atelier · CC BY 4.0\nhttps://github.com/bynanci/atelier\nhttps://creativecommons.org/licenses/by/4.0/",
    );
  }
  return paragraphs.join("\n\n") + "\n";
}
