// A silent, typeset study using the very same contact maps as the offline studio.
async () => {
  const surface = (w, h) => {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    return c;
  };
  const film = surface(1440, 810);
  const ctx = film.getContext("2d", { alpha: false, willReadFrequently: true });
  const paper = "#F9F7F0", ink = "#183538", quiet = "#506361", red = "#9D3824", rule = "#C7C6B6";
  const raw = "兩筆，第一筆重，第二筆很輕。第二筆停在一半，別補完。";
  const model = AtelierReading.compose(raw, ATELIER_CANON, ATELIER_NOTES);
  const sheet = AtelierPrint.draw(surface(1500, 1620), model, 0, 1500);
  const hand = await AtelierGestureView.prepare({ model, sheet, edition: 0 });
  const live = surface(1500, 1620).getContext("2d");
  const pairs = ATELIER_LESSONS.pairs.map((pair) => {
    const views = pair.sides.map(({ gesture, verb }) => {
      const canvas = surface(640, 320);
      return { ...AtelierLessonInk.prepare(canvas, gesture), canvas, verb };
    });
    return { pair, views, duration: Math.max(...views.map((v) => v.duration)) };
  });
  function box(x, y, w, h, color) {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  }
  function text(x, y, value, size, color = ink, style = "serif", align = "left") {
    ctx.textAlign = align;
    ctx.fillStyle = color;
    const serif = '"Noto Serif CJK TC", "Songti TC", serif';
    const sans = '"Noto Sans CJK TC", "PingFang TC", sans-serif';
    ctx.font = style === "italic" ? "italic " + size + "px Georgia, serif"
      : size + "px " + (style === "serif" ? serif : sans);
    ctx.fillText(value, x, y);
  }
  function clock(x, width, progress) {
    box(x, 704, width, 2, rule);
    box(x, 704, Math.floor(progress * width), 2, red);
  }
  function page(ms, index) {
    box(0, 0, 1440, 810, paper);
    text(64, 71, "atelier", 42, red, "italic");
    text(197, 69, "／  紙上課     4.0", 21, quiet, "sans");
    const names = ["兩筆之間", "亮處怎麼留下來", "重量往哪裡走"];
    text(1376, 69, "0" + (index + 1) + "    " + names[index], 22, red, "sans", "right");
    box(64, 100, 1312, 1, rule);
    if (index === 0) {
      const t = Math.max(0, Math.min(hand.duration, (ms - 480) / 2));
      hand.draw(live, t);
      ctx.drawImage(live.canvas, 221, 243, 1004, 1004, 768, 136, 608, 608);
      text(64, 212, "兩筆，", 60);
      text(64, 297, "第一筆重，第二筆很輕。", 51);
      text(64, 386, "第二筆停在一半，", 51);
      text(64, 474, "別補完。", 55, red);
      text(64, 594, "看這一筆  ·  純文字草稿局部", 24, quiet, "sans");
      text(64, 638, "Two strokes. Stop the second halfway.", 29, ink, "italic");
      clock(64, 610, t / hand.duration);
      text(64, 749, "半速  /  0.5×", 21, quiet, "sans");
    } else {
      const { pair, views, duration } = pairs[index - 1];
      const t = Math.max(0, Math.min(duration, ms - 480));
      const quote = pair.words.zh.split("。").slice(0, index === 1 ? 2 : 1).join("。") + "。";
      text(64, 194, quote, 46);
      views.forEach(({ draw, canvas, verb }, i) => {
        const x = 64 + i * 672;
        draw(t);
        ctx.drawImage(canvas, x, 254);
        text(x, 639, verb.zh, 34);
        text(x + 640, 639, verb.en, 25, quiet, "italic", "right");
      });
      clock(64, 1312, t / duration);
      text(64, 749, "並排播放  /  1×", 21, quiet, "sans");
      text(1376, 749, "原創材料練習   ·   " + pair.title.en, 21, quiet, "sans", "right");
    }
    return film.toDataURL().split(",")[1];
  }
  window.renderSheet = page;
  return [2 * hand.duration, ...pairs.map((s) => s.duration)];
}
