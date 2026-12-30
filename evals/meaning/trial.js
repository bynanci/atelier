// Meaning study v1. No data from the studio or its hand layer enters this page.
"use strict";
const AtelierMeaningTrial = (() => {
  const reading = typeof module !== "undefined" && module.exports
    ? require("../../gallery/reading.js") : AtelierReading;
  const classes = ["correction", "tentative", "coexistence"];
  const subjects = ["moon", "circle", "block"];
  const slots = classes.flatMap(type => subjects.map(kind => ({ type, kind })));
  const schema = "atelier/meaning-trial/v1";
  const outcomes = ["matched", "reversed", "bothA", "bothB", "both", "neither", "uncertain", "pending"];
  const fields = (keys, f) => Object.fromEntries(keys.map(key => [key, f(key)]));

  // Freeze the single authored scene. In the foil only the relationship of
  // its two pigments changes. Never recompose a different prompt or seed.
  function control(model, slot, palette) {
    if (model.marks.length !== 1 || model.relations?.length !== 1) return null;
    // In particular, never draw an explicitly excluded pigment as a foil.
    // Bare “No,” can signal a correction. “No red” is ineligible.
    const words = model.raw.normalize("NFKC").replace(/’/g, "'");
    if (/不是|並非|不要|別|不用|不能|沒有|不想|不必|去掉|拿掉|排除|取消|不畫|\b(?:not|never|isn't|wasn't|don't|without|omit|exclude|remove)\b/i.test(words) ||
        /\bno\s+[a-z]/i.test(words)) return null;
    const [m] = model.marks;
    const [r] = model.relations;
    if (!m.id || r.target !== m.id || r.type !== slot.type || r.attribute !== "colour" ||
        m.kind !== slot.kind || m.count !== 1 || m.inside || m.veil || m.strokes ||
        !Object.hasOwn(palette, r.before) || !Object.hasOwn(palette, r.after) || r.before === r.after)
      return null;
    // The final mark alone can conceal an earlier, third pigment.
    const mentions = reading.pigmentMentions(words);
    if (mentions.length !== 2 || mentions[0] !== r.before || mentions[1] !== r.after) return null;
    const mark = type => ({
      colour: type === "correction" ? r.after : r.before,
      second: type === "coexistence" ? r.after : undefined,
      tentative: type === "tentative" ? r.after : undefined,
    });
    if (Object.entries(mark(r.type)).some(([key, value]) => (m[key] ?? undefined) !== value)) return null;
    const alternate = classes[(classes.indexOf(r.type) + 1) % classes.length];
    return { ...model, marks: [{ ...m, ...mark(alternate) }] };
  }

  function shuffle(items, seed) {
    const order = items.slice();
    for (let i = order.length - 1; i > 0; --i) {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
      const j = Math.floor((seed / 4294967296) * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    return order;
  }

  function rounds(indices) {
    const left = new Set(shuffle(indices, 41017).slice(0, Math.ceil(indices.length / 2)));
    const deal = (order, swap) => order.map(index => ({ index, target: left.has(index) !== swap ? "A" : "B" }));
    const first = shuffle(indices, 41033), second = shuffle(indices, 41057);
    if (second.length > 1 && first.every((v, i) => v === second[i])) second.push(second.shift());
    return [deal(first, false), deal(second, true)];
  }

  // Resolve one outcome per authored sentence. A non-choice can never earn
  // credit. Each completed article always contributes three cases per class.
  function result(answers) {
    const counts = fields(classes, () => fields(outcomes, () => 0));
    slots.forEach(({ type }, i) => {
      const pair = answers[i] || [];
      let outcome = "pending";
      if (pair.length === 2) {
        const [a, b] = pair;
        if (a.target === b.target) throw Error("Missing side reversal");
        outcome = ["uncertain", "neither", "both"].find(v => pair.some(p => p.pick === v));
        if (!outcome) {
          if (!pair.every(p => ["A", "B"].includes(p.pick))) throw Error("Invalid choice");
          if (a.pick === b.pick) outcome = a.pick === "A" ? "bothA" : "bothB";
          else outcome = a.pick === a.target ? "matched" : "reversed";
        }
      }
      counts[type][outcome]++;
    });
    return { schema, counts };
  }
  return { classes, subjects, slots, schema, outcomes, control, rounds, result };
})();
if (typeof module !== "undefined" && module.exports) module.exports = AtelierMeaningTrial;
else (() => {
  const trial = AtelierMeaningTrial;
  const id = key => document.getElementById(key);
  const buttons = Array.from(document.querySelectorAll("[data-pick]"));
  const inputs = [];
  const panes = ["write", "working", "ready", "look", "rest", "done", "closed"];
  let english = false, sheet = "write", cases = [], decks = [], answers = [], summary = null;
  let round = 0, index = 0, choice = null, exposed = false, readyFrame = 0;
  const lang = (zh, en) => english ? en : zh;
  const n = () => decks[0]?.length ?? 0;
  const current = () => decks[round][index];
  function setLanguage() {
    document.documentElement.lang = english ? "en" : "zh-Hant";
    document.title = lang("認出自己的畫意", "Your words, seen again") + " · Atelier";
    id("locale").textContent = lang("English", "繁中");
    id("locale").lang = english ? "zh-Hant" : "en";
    for (const el of document.querySelectorAll("[data-en]"))
      el.textContent = lang(el.dataset.zh, el.dataset.en);
    if (sheet === "working")
      id("built").textContent = lang("本機準備中", "Preparing locally") + "　·　" + cases.length + " / 9";
    if (sheet === "ready")
      id("coverage").textContent = lang(
        "每輪 " + n() + " 題，另有 " + (9 - n()) + " 題待測。未能辨識單一主體或區分畫面的題目不進入比較。",
        n() + " pairs per round. " + (9 - n()) + " pending. Cases without a single subject or a distinct pair stay out.");
    if (sheet === "look")
      id("progress").textContent = lang("第 " + (round + 1) + " 輪", "Round " + (round + 1)) +
        "　·　" + (index + 1) + " / " + n();
  }

  function show(pane) {
    sheet = pane;
    for (const p of panes) id(p).hidden = p !== pane;
    setLanguage();
    document.querySelector("section:not([hidden]) h1")?.focus();
  }
  const prompts = [
    ["改口", "A correction", "先說一種顏色，然後明確改成另一種。", "Start with one colour, then clearly change it to another."],
    ["猶豫", "A possibility", "說一種顏色，再讓另一種顏色停在可能之中。", "Name one colour and leave a second one undecided."],
    ["兩者都在", "Both at once", "同一件東西，兩種顏色都要留下。", "Let both colours belong to the very same thing."],
  ];
  const kinds = [["月亮", "Moon"], ["圓形", "Circle"], ["方塊", "Square"]];
  function translated(tag, zh, en) {
    const el = document.createElement(tag);
    el.textContent = zh;
    el.dataset.en = en;
    return el;
  }
  prompts.forEach(([zh, en, hint, guide]) => {
    const section = document.createElement("article");
    const fields = document.createElement("div");
    fields.className = "fields";
    const heading = translated("h2", zh, en);
    heading.id = "block-" + inputs.length;
    section.append(heading, translated("p", hint, guide), fields);
    for (const names of kinds) {
      const label = document.createElement("label");
      const input = document.createElement("textarea");
      input.autocomplete = "off";
      input.setAttribute("aria-describedby", heading.id);
      input.spellcheck = false;
      input.setAttribute("autocorrect", "off");
      input.maxLength = 240;
      input.rows = 3;
      label.append(translated("span", ...names), input);
      fields.append(label);
      inputs.push(input);
    }
    id("slots").append(section);
  });
  for (const el of document.querySelectorAll("[data-en]")) el.dataset.zh = el.textContent;
  id("locale").onclick = () => { english = !english; setLanguage(); };

  function render(model) {
    const canvas = document.createElement("canvas");
    AtelierPrint.draw(canvas, model, 0, 480);
    return canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height);
  }
  function makeCase(raw, slot) {
    if (!raw.trim()) return null;
    const model = AtelierReading.compose(raw, window.ATELIER_CANON, window.ATELIER_NOTES);
    const foil = trial.control(model, slot, AtelierReading.pigments);
    if (!foil) return null;
    const own = render(model), other = render(foil);
    if (own.width !== other.width || own.height !== other.height ||
        !own.data.some((v, i) => v !== other.data[i])) return null;
    return { raw, own, other };
  }
  function clearPage() {
    cancelAnimationFrame(readyFrame);
    exposed = false;
    choice = null;
    id("next").disabled = true;
    id("words").textContent = "";
    for (const button of buttons) {
      button.disabled = true;
      button.setAttribute("aria-pressed", "false");
    }
    for (const name of ["left", "right"]) id(name).width = 0;
  }
  function clearSession() {
    clearPage();
    for (const input of inputs) input.value = "";
    cases = [];
    decks = [];
    answers = [];
  }
  function exit() {
    clearSession();
    summary = null;
    id("exit").hidden = true;
    id("status").hidden = true;
    show("closed");
  }
  id("exit").onclick = exit;
  window.addEventListener("pagehide", exit);

  function recall() {
    clearPage();
    id("remember").hidden = false;
    id("compare").hidden = true;
    id("words").textContent = cases[current().index].raw;
    show("look");
  }
  id("prepare").onclick = async () => {
    if (sheet !== "write") return;
    try {
      show("working");
      for (let i = 0; i < inputs.length; i++) {
        // Let the browser repaint, process an exit and discard work in progress.
        await new Promise(resolve => requestAnimationFrame(resolve));
        if (sheet !== "working") return;
        cases.push(makeCase(inputs[i].value, trial.slots[i]));
        setLanguage();
      }
      decks = trial.rounds(cases.flatMap((c, i) => c ? [i] : []));
      id("start").disabled = !n();
      show("ready");
    } catch {
      clearSession();
      show("write");
      id("prepare").disabled = true;
      id("status").hidden = false;
    }
  };
  id("edit").onclick = () => {
    cases = [];
    decks = [];
    show("write");
  };
  id("start").onclick = () => {
    if (sheet !== "ready" || !n()) return;
    for (const input of inputs) input.value = "";
    recall();
  };
  id("resume").onclick = () => {
    if (sheet !== "rest") return;
    round = 1;
    index = 0;
    recall();
  };
  id("show").onclick = () => {
    if (sheet !== "look" || id("remember").hidden || document.hidden) return;
    const item = current(), pair = cases[item.index];
    id("words").textContent = "";
    id("remember").hidden = true;
    id("compare").hidden = false;
    for (const [side, position] of [["A", "left"], ["B", "right"]]) {
      const canvas = id(position);
      const frame = side === item.target ? pair.own : pair.other;
      canvas.width = frame.width;
      canvas.height = frame.height;
      canvas.getContext("2d").putImageData(frame, 0, 0);
    }
    id("compare").querySelector("h1").focus();
    readyFrame = requestAnimationFrame(() => {
      readyFrame = requestAnimationFrame(() => {
        if (document.hidden) return recall();
        exposed = true;
        buttons.forEach(b => { b.disabled = false; });
      });
    });
  };
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && sheet === "look" && !id("compare").hidden) recall();
  });
  for (const button of buttons) button.onclick = () => {
    if (!exposed) return;
    choice = button.dataset.pick;
    buttons.forEach(b => b.setAttribute("aria-pressed", String(b === button)));
    id("next").disabled = false;
  };
  id("next").onclick = () => {
    if (!exposed || !choice || document.hidden) return;
    const item = current();
    (answers[item.index] ??= []).push({ pick: choice, target: item.target });
    clearPage();
    index++;
    if (index < n()) return recall();
    if (!round) return show("rest");
    summary = trial.result(answers);
    clearSession();
    show("done");
  };
  id("save").onclick = () => {
    if (sheet !== "done" || !summary) return;
    const blob = new Blob([JSON.stringify(summary) + "\n"], { type: "application/json" });
    const link = document.createElement("a");
    link.download = "atelier-meaning-counts.json";
    link.href = URL.createObjectURL(blob);
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1500);
  };
  if (typeof AtelierReading !== "undefined" && typeof AtelierMeaning !== "undefined" &&
      typeof AtelierPrint !== "undefined" &&
      window.ATELIER_CANON && window.ATELIER_NOTES) {
    id("status").hidden = true;
    id("prepare").disabled = false;
  }
})();
