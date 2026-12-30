// A static reader with no access to the user's picture or notes. The optional
// callback offers just the published example, and only after a button press.
import AtelierLessonInk from "./lesson-ink.js";

interface Label { zh: string; en: string }
interface Work {
  id: string;
  artist: Label; title: Label; place: Label; year: Label; medium: Label;
  size_cm: { width: number; height: number; extent: Label };
  rights: string; rights_url: string; source_url: string;
  object_id: string; work_qid: string; artist_qid: string;
  collection: string; credit: string; accessed: string;
}
interface Pair {
  title: Label; words: Label; paper: Label; reading: Label;
  sides: { work: string; gesture: string; verb: Label; look: Label; try: Label }[];
}
declare const ATELIER_LESSONS: { works: Work[]; pairs: Pair[] };

function open({ zh, useWords }: { zh: boolean; useWords?: ((text: string) => void) | null }) {
  const { pairs, works } = ATELIER_LESSONS;
  const tr = (tw: string, en: string) => (zh ? tw : en);
  const read = (field: Label) => field[zh ? "zh" : "en"];
  const make = <T extends keyof HTMLElementTagNameMap>(tag: T, cls?: string, text?: string) => {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text) el.textContent = text;
    return el;
  };
  const button = (cls: string, text: string, fn: () => void) => {
    const el = make("button", cls, text);
    el.type = "button";
    el.onclick = fn;
    return el;
  };
  function link(label: string, url: string) {
    const a = make("a", "", label + " ↗");
    a.href = url;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    a.referrerPolicy = "no-referrer";
    return a;
  }
  function source(work: Work) {
    const details = make("details", "ls-origin");
    const size = work.size_cm;
    const title = make("summary", "", read(work.artist) + " · " + read(work.title));
    const terms = work.rights === "CC0" ? "CC0" : tr("館方條款 · 僅連結", "Museum terms · link only");
    const refs = make("div", "ls-links");
    refs.append(link(work.object_id, work.source_url), link(terms, work.rights_url));
    for (const [field, label] of [
      ["work_qid", tr("作品", "Work")],
      ["artist_qid", tr("作者", "Artist")],
    ] as const)
      refs.append(link(label + " " + work[field], "https://www.wikidata.org/wiki/" + work[field]));
    details.append(
      title,
      make("p", "", read(work.year) + " · " + read(work.medium)),
      make(
        "p",
        "",
        read(size.extent) +
          " · " +
          size.width +
          " × " +
          size.height +
          " cm " +
          tr("（寬 × 高）", "(W × H)"),
      ),
      make("p", "", work.collection + " · " + work.credit),
      make("p", "", tr("查閱於 ", "Checked ") + work.accessed),
      refs,
    );
    return details;
  }

  let raf = 0,
    time = 0,
    length = 0,
    views: ReturnType<typeof AtelierLessonInk.prepare>[] = [],
    selected: Pair;
  const dialog = make("dialog", "ls-reader");
  dialog.id = "lessons";
  dialog.setAttribute("aria-labelledby", "ls-heading");
  const bar = make("div", "ls-bar");
  const heading = make("h2", "", tr("紙上課", "Paper lessons"));
  heading.id = "ls-heading";
  const close = button("ls-close", tr("關閉", "Close"), () => dialog.close());
  bar.append(heading, close);
  const index = make("div", "ls-index");
  const names = pairs.map((p) => button("", read(p.title), () => choose(p)));
  index.append(...names);
  const words = make("blockquote", "ls-words");
  const use = button("ls-use", tr("放進空白的輸入欄", "Try these words in the empty editor"), () => {
    if (useWords) {
      dialog.close();
      useWords(read(selected.words));
    }
  });
  const controls = make("div", "ls-clock");
  const play = button("ls-play", "", () => (raf ? stop() : run()));
  const seek = make("input", "ls-seek");
  seek.type = "range";
  seek.min = '0';
  seek.step = '1';
  seek.setAttribute("aria-label", tr("同時看兩張的起收", "Compare both gestures on one clock"));
  seek.oninput = () => {
    stop();
    show(Number(seek.value));
  };
  const timer = make("output", "ls-time");
  timer.setAttribute("aria-live", "off");
  controls.append(play, seek, timer);
  const spread = make("div", "ls-spread");
  const reading = make("p"),
    exercise = make("p");
  const tail = make("div", "ls-tail");
  const left = make("div"),
    right = make("div");
  left.append(make("h3", "", tr("觀者的一種讀法", "One viewer’s reading")), reading);
  right.append(make("h3", "", tr("在自己的紙上", "On your own sheet")), exercise);
  if (useWords) right.append(use);
  tail.append(left, right);
  dialog.append(
    bar,
    index,
    words,
    controls,
    spread,
    tail,
    make(
      "p",
      "ls-foot",
      tr(
        "上方是原創筆法示範。展開作品名稱可查尺寸與來源，只有按下外部連結才會前往館方或 Wikidata。",
        "These are original stroke studies. Open a title for its references. Only external links visit museums or Wikidata.",
      ),
    ),
  );
  function stop() {
    cancelAnimationFrame(raf);
    raf = 0;
    play.textContent = tr("並排播放", "Play together");
  }
  function show(ms: number) {
    time = Math.min(ms, length);
    seek.value = String(Math.round(time));
    timer.value = (time / 1000).toFixed(2) + " s";
    for (const view of views) view.draw(Math.min(view.duration, time));
  }
  function run() {
    if (!views.length) return;
    if (time >= length) show(0);
    const start = performance.now() - time;
    play.textContent = tr("暫停", "Pause");
    function frame(now: number) {
      show(Math.max(0, now - start));
      if (time >= length || !dialog.open) stop();
      else raf = requestAnimationFrame(frame);
    }
    raf = requestAnimationFrame(frame);
  }
  const hidden = () => {
    if (document.hidden) stop();
  };
  function choose(pair: Pair) {
    if (pair === selected) return;
    stop();
    selected = pair;
    names.forEach((b, i) => b.setAttribute("aria-pressed", String(pairs[i] === pair)));
    words.textContent = read(pair.words);
    exercise.textContent = read(pair.paper);
    reading.textContent = read(pair.reading);
    views = [];
    spread.replaceChildren();
    play.disabled = seek.disabled = true;
    timer.value = "…";
    for (const side of pair.sides) {
      const work = works.find((w) => w.id === side.work)!;
      const panel = make("section", "ls-side");
      const caption = make("div", "ls-caption");
      const canvas = make("canvas");
      canvas.width = 640;
      canvas.height = 320;
      canvas.setAttribute("role", "img");
      canvas.setAttribute("aria-label", read(side.verb) + " · " + read(side.try));
      const head = make("h3", "", read(side.verb));
      head.append(make("span", "", read(work.place)));
      caption.append(
        head,
        make("p", "", read(side.look)),
        make("p", "ls-do", read(side.try)),
        source(work),
      );
      panel.append(canvas, caption);
      spread.append(panel);
    }
    // Show the words before preparing the two independent ink maps.
    requestAnimationFrame(() => {
      if (!dialog.open || selected !== pair || views.length) return;
      views = Array.from(spread.querySelectorAll("canvas"), (c, i) =>
        AtelierLessonInk.prepare(c, pair.sides[i].gesture),
      );
      length = Math.max(...views.map((v) => v.duration));
      seek.max = String(length);
      show(length);
      play.disabled = seek.disabled = false;
    });
  }
  document.addEventListener("visibilitychange", hidden);
  dialog.onclose = () => {
    stop();
    document.removeEventListener("visibilitychange", hidden);
    dialog.remove();
  };
  document.body.append(dialog);
  choose(pairs[0]);
  dialog.showModal();
}
export default { open };
