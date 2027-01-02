import AtelierChronicle, { type Sample } from "../core/chronicle.js";
import AtelierGestureView from "./gesture-view.js";
import AtelierJournal from "./journal.js";
import AtelierLessons from "./lessons.js";
import AtelierMaterials from "./materials.js";
import AtelierMedia from "./media.js";
import { keepMoment } from "./moment.js";
import AtelierPrint from "./paint.js";
import AtelierReading from "./reading.js";
import AtelierReplay from "./replay.js";
import AtelierScale from "./scale.js";
import { COMPARE_GROUPS, populateArtistSelect, renderCompareGrid } from "./studio-compare.js";
import {
  STUDIO_COPY,
  STUDIO_EXAMPLES,
  bothText,
  buildStudioNotesText,
  describeDraft,
  mediaAutoLabel,
  mediaSummaryText,
  trLabel,
  type Description,
  type Locale,
  type Media,
  type StudioLabel,
} from "./studio-copy.js";
import { trialColour } from "./trial-colour.js";
import AtelierVoice from "./voice.js";

type Reader = typeof AtelierReading;
type Reading = ReturnType<Reader["compose"]>;
type Frame = ReturnType<Reader["frames"]>[number] & { pause?: boolean };
type Notes = Parameters<Reader["compose"]>[2];
type Point = [number, number];
type InkStroke = {
  id: number;
  colour: string;
  points: Point[];
  startMs?: number;
  samples?: Sample[];
};
type Work = AtelierCanvasWork;
type Draft = Reading & {
  link: { work: Work; note: Notes["works"][string] } | null;
  media?: Media;
  explicitArtist?: boolean;
  autoCaption?: boolean;
  voice?: number[] | null;
};

type StudioPage =
  Record<"home" | "collection" | "archive" | "source", HTMLElementTagNameMap["a"]> &
  Record<"artist", HTMLElementTagNameMap["aside"]> &
  Record<"original" | "excerpt", HTMLElementTagNameMap["blockquote"]> &
  Record<
    | "lessons-open"
    | "about"
    | "zh"
    | "en"
    | "resume"
    | "sample"
    | "clear"
    | "speak"
    | "text-only"
    | "pick-image"
    | "pick-video"
    | "pick-audio"
    | "clear-media"
    | "make"
    | "revise"
    | "start"
    | "rewrite"
    | "restore"
    | "apply"
    | "process"
    | "gesture"
    | "saveNote"
    | "copy"
    | "enlarge"
    | "prev"
    | "next"
    | "chronicle"
    | "open-scale"
    | "edition"
    | "compare-styles"
    | "pen"
    | "undo"
    | "redo"
    | "done"
    | "download"
    | "how"
    | "earlier"
    | "later"
    | "compare-more",
    HTMLElementTagNameMap["button"]
  > &
  Record<"print" | "marks" | "proof" | "zoomed", HTMLElementTagNameMap["canvas"]> &
  Record<"alternative" | "material", HTMLElementTagNameMap["details"]> &
  Record<"info" | "story" | "compare" | "zoom", HTMLElementTagNameMap["dialog"]> &
  Record<
    "media-chip" | "revision" | "examples" | "prior" | "tools" | "alternates" | "brush" | "compare-grid" | "toast",
    HTMLElementTagNameMap["div"]
  > &
  Record<"piece", HTMLElementTagNameMap["figure"]> &
  Record<"compose", HTMLElementTagNameMap["form"]> &
  Record<"noteTitle" | "infoTitle" | "compareTitle", HTMLElementTagNameMap["h2"]> &
  Record<"image-file" | "video-file" | "audio-file", HTMLElementTagNameMap["input"]> &
  Record<"studio", HTMLElementTagNameMap["main"]> &
  Record<
    "perspective" | "autoNote" | "decisions" | "surface" | "note" | "passage" | "compare-sub" | "live",
    HTMLElementTagNameMap["p"]
  > &
  Record<"write" | "reading", HTMLElementTagNameMap["section"]> &
  Record<"artist-select", HTMLElementTagNameMap["select"]> &
  Record<
    "counter" | "voice-status" | "media-summary" | "privacy" | "museum" | "art-title" | "storyTitle" | "stage-count",
    HTMLElementTagNameMap["span"]
  > &
  Record<"words" | "comment", HTMLElementTagNameMap["textarea"]>;

export default function mountStudio() {
  function $<K extends keyof StudioPage>(id: K): StudioPage[K] {
    const element = document.getElementById(id);
    if (!element) throw Error("Missing Studio element " + id);
    return element as StudioPage[K];
  }
  const sheet = $("print");
  const overlay = $("marks");
  const words = $("words");
  const swatches = Array.from(document.querySelectorAll<HTMLButtonElement>(".swatch"));
  const brushes = swatches.map((b) => b.style.getPropertyValue("--colour"));
  let lang: Locale = location.hash === "#en" ? "en" : "zh";
  const both = (zh: string, en: string) => bothText(lang, zh, en);
  const tr = (key: StudioLabel) => trLabel(lang, key);
  const describe = (m: Description) => describeDraft(m, lang, AtelierReading.pigments);
  const sample = () => STUDIO_EXAMPLES[example].lines[lang === "zh" ? 0 : 1];
  const trial = trialColour($("brush"), $("undo"), () => lang === "zh");
  let example = 0,
    edition = 0,
    busy = false,
    timer: number | undefined;
  let current: Draft | null = null,
    revised: string | null = null;
  let pen = false,
    ink = 0,
    drag: InkStroke | null = null,
    strokes: InkStroke[] = [],
    undone: InkStroke[] = [];
  let selectedArtistId = "",
    attachedMedia: Media | null = null,
    compareGroup = 0;

  function updateMediaChip() {
    $("media-chip").hidden = !attachedMedia;
    $("media-summary").textContent = mediaSummaryText(attachedMedia, lang);
  }
  function populateArtists() {
    populateArtistSelect($("artist-select"), window.ATELIER_CANON, selectedArtistId, lang);
  }
  const voice = AtelierVoice.attach({
    button: $("speak"),
    status: $("voice-status"),
    reset: $("text-only"),
    words,
    language: () => lang,
    change: changeText,
  });
  const isResult = () => !$("reading").hidden;
  function feedback(message: string) {
    clearTimeout(timer);
    $("live").textContent = message;
    $("toast").textContent = message;
    $("toast").hidden = false;
    timer = window.setTimeout(() => ($("toast").hidden = true), 3200);
  }

  function updateEntry() {
    const empty = !words.value.trim() && !attachedMedia;
    $("counter").textContent = words.value.length + " / " + words.maxLength;
    $("sample").hidden = !words.value.trim() ? false : true;
    $("clear").hidden = !words.value;
    $("resume").hidden = !current;
    words.placeholder = sample();
    $("make").querySelector("span")!.textContent = tr(empty ? "blank" : "make");
    updateMediaChip();
  }
  function label(el: HTMLElement, text: string) {
    el.setAttribute("aria-label", text);
    el.title = text;
  }
  function translate() {
    document.documentElement.lang = both("zh-Hant", "en");
    document.title = tr("pageTitle");
    trial.refresh();
    voice.refresh();
    for (const el of document.querySelectorAll<HTMLElement>("[data-i]")) el.textContent = tr(el.dataset.i as StudioLabel);
    for (const id of ["zh", "en"] as const) $(id).setAttribute("aria-pressed", String(id === lang));
    for (const id of ["prev", "next", "undo", "redo", "enlarge", "earlier", "later"] as const) label($(id), tr(id));
    for (const el of document.querySelectorAll<HTMLElement>(".close")) label(el, tr("close"));
    swatches.forEach((b, i) => label(b, STUDIO_COPY.swatches[lang === "zh" ? 0 : 1][i]));
    populateArtists();
    $("collection").href = collectionUrl();
    updateEntry();
    if (current) writeNote();
    if (current && (isResult() || isRevising())) sheet.setAttribute("aria-label", current.raw.trim() || tr("paperReady"));
    else exampleCaption();
  }
  function collectionUrl(id = "") {
    return (
      (window.ATELIER_COLLECTION || "./collection.html") + "#" + lang + (id ? "/" + encodeURIComponent(id) : "")
    );
  }
  function exampleCaption() {
    $("art-title").textContent = STUDIO_EXAMPLES[example].title[lang === "zh" ? 0 : 1];
    document.querySelector(".index")!.textContent = "No. " + String(example + 1).padStart(2, "0");
    sheet.setAttribute("aria-label", tr("sampleLabel") + " · " + sample());
  }
  function compose(raw: string, opts: { media?: Media | null; artistId?: string; autoCaption?: boolean } = {}): Draft {
    // compose returns a reference to a complete member of the supplied canon.
    const base = AtelierReading.compose(raw, window.ATELIER_CANON, window.ATELIER_NOTES) as Draft;
    const media = "media" in opts ? opts.media : attachedMedia;
    if (base.bare) return media ? { ...base, media } : base;
    const artistId = "artistId" in opts ? opts.artistId : selectedArtistId;
    if (!media && !artistId) return base;
    let link = base.link;
    let material = base.material;
    let explicitArtist = false;
    if (artistId) {
      const work = window.ATELIER_CANON.find((w) => w.id === artistId);
      if (work) {
        link = { work, note: window.ATELIER_NOTES.works[work.id] };
        explicitArtist = true;
        if (!AtelierMaterials.read(base.sceneText, null)) {
          material = AtelierMaterials.profile(work.physical_medium.medium_preset, work.id);
        }
      }
    } else if (media) {
      const matched = AtelierMedia.matchMaster(media, window.ATELIER_CANON, window.ATELIER_NOTES);
      if (matched?.work) {
        link = { work: matched.work, note: matched.note! };
        if (!AtelierMaterials.read(base.sceneText, null)) {
          material = AtelierMaterials.profile(matched.work.physical_medium.medium_preset, matched.work.id);
        }
      }
    }
    return {
      ...base,
      link,
      material,
      ...(media ? { media } : {}),
      ...(explicitArtist ? { explicitArtist: true } : {}),
      ...(opts.autoCaption ? { autoCaption: true } : {}),
    };
  }

  // The author can read the picture or start a rewrite without being shown
  // an interpretation first. Move the existing nodes, keeping one note and
  // the same labels, event handlers and private text export.
  const noteBody = document.createElement("div");
  noteBody.id = "studio-note";
  const title = $("noteTitle");
  const noteToggle = document.createElement("button");
  noteToggle.type = "button";
  noteToggle.setAttribute("aria-controls", noteBody.id);
  delete title.dataset.i; // writeNote chooses the author or studio label.
  title.replaceChildren(noteToggle);
  title.parentElement!.after(noteBody);
  const paperActions = $("process").parentElement!;
  // Museum credit and the source remain accessible with the note folded.
  const credit = $("archive").parentElement!;
  $("artist").after(credit);
  noteBody.append($("perspective"), $("alternative"), $("revision"), paperActions.querySelector("h2")!, $("decisions"), $("artist"));
  paperActions.append($("gesture"));
  function showNote(open: boolean) {
    noteBody.hidden = !open;
    noteToggle.setAttribute("aria-expanded", String(open));
  }
  showNote(false);
  noteToggle.onclick = () => showNote(noteBody.hidden);

  function writeNote() {
    if (!current) return;
    const { raw, link } = current;
    $("original").textContent = raw;
    $("gesture").hidden = !AtelierGestureView.available(current);
    $("process").hidden = AtelierReading.frames(current).length < 2 && !strokes.length;
    $("original").classList.toggle("long", raw.length > 96 || raw.split("\n").length > 4);
    noteToggle.textContent = tr(revised === null ? "perspective" : "personal");
    const interpretation = AtelierJournal.read(current, lang);
    $("perspective").textContent = revised ?? interpretation;
    $("alternative").hidden = revised === null || !$("revision").hidden;
    $("autoNote").textContent = interpretation;
    const handoff = current.boundary?.type === "hand";
    $("pen").querySelector("span")!.textContent = tr(handoff ? "takeOver" : "pen");
    $("edition").hidden = $("compare-styles").hidden = current.bare;
    const ending = handoff && !current.bare
      ? both("  後面留給你。", " The rest is yours.")
      : current.voice && !current.boundary && !current.bare
        ? both("", " ") + tr("cadence")
        : "";
    $("decisions").textContent =
      current.bare && current.boundary
        ? both("這一處不落筆，只留紙紋。", "Keep the paper grain, without a wash or a stroke.")
        : describe(current) + ending;
    $("material").hidden = !current.material;
    $("surface").textContent = current.material ? AtelierMaterials.note(current.material, lang) : "";
    $("artist").hidden = credit.hidden = !link;
    if (link) {
      const { work } = link;
      $("note").textContent = AtelierJournal.artistNote(current, lang);
      $("archive").textContent = work.artist + " · " + work.title + " · " + work.year;
      $("archive").href = collectionUrl(work.id);
      $("museum").textContent = work.collection + " (" + work.rights.object_id + ") · " + work.rights.status;
      $("source").href = work.rights.source_url;
    }
    $("rewrite").querySelector("span")!.textContent = tr($("revision").hidden ? "rewrite" : "cancel");
  }
  function editing(value: boolean) {
    $("perspective").hidden = value;
    $("revision").hidden = !value;
    $("alternative").hidden = value || revised === null;
    $("rewrite").setAttribute("aria-expanded", String(value));
    $("rewrite").querySelector("span")!.textContent = tr(value ? "cancel" : "rewrite");
    noteToggle.disabled = value;
    if (value) {
      showNote(true);
      $("comment").value = $("perspective").textContent ?? "";
      $("comment").focus();
    } else $("comment").value = "";
  }
  function keepNote() {
    if ($("revision").hidden) return;
    revised = $("comment").value === $("autoNote").textContent ? null : $("comment").value;
    editing(false);
    writeNote();
  }
  $("rewrite").onclick = () => editing($("revision").hidden);
  $("apply").onclick = () => {
    keepNote();
    $("rewrite").focus();
  };
  $("restore").onclick = () => {
    $("comment").value = $("autoNote").textContent ?? "";
    $("comment").focus();
  };
  $("comment").onkeydown = (e) => {
    if (e.key === "Escape" && !e.isComposing) {
      editing(false);
      $("rewrite").focus();
    }
  };

  function setPage(result: boolean) {
    setPen(false);
    $("studio").classList.toggle("result", result);
    $("write").hidden = result;
    $("reading").hidden = !result;
    const prior = !result && isRevising();
    $("examples").hidden = result || prior;
    $("prior").hidden = !prior;
    $("tools").hidden = !result;
    $("artist-select").hidden = result && !!current?.bare;
    overlay.hidden = !result && !prior;
    if (result && current) {
      writeNote();
      sheet.setAttribute("aria-label", current.raw.trim() || tr("paperReady"));
    } else {
      updateEntry();
      if (prior && current) {
        $("prior").querySelector(".index")!.textContent = tr("draft") + " " + (edition + 1);
        sheet.setAttribute("aria-label", current.raw.trim() || tr("paperReady"));
      } else exampleCaption();
    }
  }
  function pending(yes: boolean) {
    busy = yes;
    for (const id of [
      "make",
      "edition",
      "prev",
      "next",
      "pen",
      "enlarge",
      "download",
      "revise",
      "resume",
      "start",
      "zh",
      "en",
      "sample",
      "speak",
      "text-only",
      "clear",
      "artist-select",
      "pick-image",
      "pick-video",
      "pick-audio",
      "clear-media",
      "compare-styles",
      "process",
      "gesture",
      "chronicle",
      "lessons-open",
      "open-scale",
    ] as const)
      $(id).disabled = yes;
    document.querySelector<HTMLElement>(".loader")!.hidden = !yes;
    $("piece").setAttribute("aria-busy", String(yes));
  }
  function newSurface(model: Draft, index: number, width: number) {
    // Paint off screen. Failure leaves the last complete edition untouched.
    return AtelierPrint.draw(document.createElement("canvas"), model, index, width);
  }
  function show(surface: HTMLCanvasElement) {
    sheet.dataset.renderer = surface.dataset.renderer;
    sheet.dataset.medium = surface.dataset.medium;
    if (surface.dataset.artist) sheet.dataset.artist = surface.dataset.artist;
    else delete sheet.dataset.artist;
    if (surface.dataset.grammar) sheet.dataset.grammar = surface.dataset.grammar;
    else delete sheet.dataset.grammar;
    sheet.width = surface.width;
    sheet.height = surface.height;
    sheet.getContext("2d")!.drawImage(surface, 0, 0);
  }
  function showSample() {
    show(newSurface(compose(sample()), 0, 940));
    exampleCaption();
  }
  async function render(raw: string | null, index = 0, resume = false, autoCaption = false) {
    if (busy) return;
    voice.cancel();
    pending(true);
    words.readOnly = true;
    try {
      await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
      const result = raw !== null;
      if (!result && current && isRevising()) {
        show(await AtelierPrint.drawTactile(document.createElement("canvas"), current, edition, overlay.width));
      } else if (!result) showSample();
      else {
        const cadence = voice.cadence();
        const changed =
          raw !== current?.raw ||
          cadence !== current?.voice ||
          attachedMedia !== (current?.media || null) ||
          selectedArtistId !== (current?.explicitArtist ? current?.link?.work?.id || "" : "");
        const next = changed || !current ? { ...compose(raw, { autoCaption }), voice: cadence } : current;
        const surface = await AtelierPrint.drawTactile(
          document.createElement("canvas"),
          next,
          index,
          overlay.width,
        );
        if (!resume) {
          revised = null;
          strokes = [];
          undone = [];
          replay();
        }
        if (!resume || (changed && revised === null)) showNote(false);
        if (changed) $("alternative").open = false;
        current = next;
        fresh = false;
        edition = index;
        show(surface);
      }
      const entering = result && !isResult();
      setPage(result);
      if (entering) {
        $("reading").focus({ preventScroll: true });
        window.scrollTo(0, 0);
      }
      $("live").textContent =
        result && current ? tr(current.bare ? "paperReady" : "painted") : isRevising() ? tr("prior") : sample();
    } catch (error) {
      feedback(tr("generationFailed"));
      console.error(error);
    } finally {
      words.readOnly = false;
      pending(false);
    }
  }
  function revise(start = false) {
    if (busy || !isResult() || !current) return;
    keepNote();
    words.value = start ? "" : current.raw;
    if (start) {
      attachedMedia = null;
      selectedArtistId = "";
      $("artist-select").value = "";
      updateMediaChip();
    }
    voice.restore(start ? null : current.voice);
    fresh = start;
    if (!start) {
      setPage(false);
      words.focus({ preventScroll: true });
      window.scrollTo(0, 0);
      return;
    }
    render(null).then(() => {
      words.focus({ preventScroll: true });
      window.scrollTo(0, 0);
    });
  }
  $("next").onclick = () => {
    example = (example + 1) % STUDIO_EXAMPLES.length;
    updateEntry();
    render(null);
  };
  $("prev").onclick = () => {
    example = (example - 1 + STUDIO_EXAMPLES.length) % STUDIO_EXAMPLES.length;
    updateEntry();
    render(null);
  };
  $("home").onclick = (e) => {
    e.preventDefault();
    if (isResult()) revise();
    else words.focus();
  };
  $("revise").onclick = () => revise();
  $("start").onclick = () => revise(true);
  $("resume").onclick = () => {
    if (!current) return;
    fresh = false;
    words.value = current.raw;
    voice.restore(current.voice);
    render(current.raw, edition, true, !!current.autoCaption);
  };
  $("sample").onclick = () => {
    voice.restore();
    words.value = sample();
    updateEntry();
    words.focus();
    $("live").textContent = tr("sampleReady");
  };
  let fresh = true;
  function isRevising() {
    return !!current && !fresh;
  }
  function changeText() {
    // Erasing the words while editing must not erase the author's pen layer.
    updateEntry();
  }
  $("clear").onclick = () => {
    voice.restore();
    words.value = "";
    changeText();
    words.focus();
  };
  words.oninput = changeText;
  words.onkeydown = (e) => {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !e.isComposing) {
      e.preventDefault();
      $("compose").requestSubmit();
    }
  };
  $("compose").onsubmit = (e) => {
    e.preventDefault();
    if (busy) return;
    if (voice.listening()) {
      voice.cancel();
      words.focus();
      return;
    }
    let autoCaption = false;
    let raw = words.value;
    if (!raw.trim() && attachedMedia) {
      raw = mediaAutoLabel(attachedMedia, lang);
      autoCaption = true;
    }
    const same = !fresh && raw === current?.raw;
    render(raw, same ? edition : 0, !fresh, autoCaption);
  };
  $("edition").onclick = () => {
    if (!current) return;
    keepNote();
    render(current.raw, edition + 1, true, !!current.autoCaption);
  };
  $("artist-select").onchange = () => {
    selectedArtistId = $("artist-select").value;
    if (isResult() && current) {
      keepNote();
      render(current.raw, edition, true, !!current.autoCaption);
    } else if (!isRevising()) {
      showSample();
    }
  };
  async function attachFile(input: HTMLInputElement, loader: (file: File) => Promise<Media>) {
    const file = input.files?.[0];
    input.value = "";
    if (!file || busy) return;
    pending(true);
    $("media-chip").hidden = false;
    $("media-summary").textContent = tr("mediaLoading");
    try {
      attachedMedia = await loader(file);
      updateMediaChip();
      feedback(mediaSummaryText(attachedMedia, lang));
    } catch (err) {
      attachedMedia = null;
      updateMediaChip();
      feedback(tr("mediaError"));
      console.error(err);
    } finally {
      pending(false);
    }
  }
  $("pick-image").onclick = () => $("image-file").click();
  $("pick-video").onclick = () => $("video-file").click();
  $("pick-audio").onclick = () => $("audio-file").click();
  $("image-file").onchange = () => attachFile($("image-file"), AtelierMedia.loadImageFile);
  $("video-file").onchange = () => attachFile($("video-file"), AtelierMedia.loadVideoFile);
  $("audio-file").onchange = () => attachFile($("audio-file"), AtelierMedia.loadAudioFile);
  $("clear-media").onclick = () => {
    attachedMedia = null;
    updateMediaChip();
    updateEntry();
  };
  for (const locale of ["zh", "en"] as const)
    $(locale).onclick = () => {
      if (locale === lang || busy) return;
      keepNote();
      voice.cancel();
      lang = locale;
      translate();
      if (!isResult() && !isRevising()) render(null);
    };

  // User marks live on their own surface. Reprinting never filters their paths.
  // Repeated export/readback can migrate a GPU canvas to another rasterizer.
  // Start the independent pen layer in readback mode so undo keeps its edges.
  const hand = overlay.getContext("2d", { willReadFrequently: true })!;
  function setPen(value: boolean) {
    pen = value;
    $("piece").classList.toggle("drawing", value);
    $("pen").setAttribute("aria-pressed", String(value));
    $("brush").hidden = !value;
    $("alternates").hidden = value;
    historyButtons();
  }
  function point(e: PointerEvent): Point {
    const rect = overlay.getBoundingClientRect();
    return [
      ((e.clientX - rect.left) * overlay.width) / rect.width,
      ((e.clientY - rect.top) * overlay.height) / rect.height,
    ];
  }
  function segment(colour: string, start: Point, end?: Point) {
    hand.beginPath();
    hand.strokeStyle = hand.fillStyle = colour;
    hand.lineCap = "round";
    hand.lineWidth = 6;
    if (end) {
      hand.moveTo(...start);
      hand.lineTo(...end);
      hand.stroke();
    } else {
      hand.arc(...start, 3, 0, Math.PI * 2);
      hand.fill();
    }
  }
  function historyButtons() {
    $("undo").disabled = !strokes.length;
    $("redo").disabled = !undone.length;
    if (current) $("process").hidden = AtelierReading.frames(current).length < 2 && !strokes.length;
  }
  function replay() {
    hand.clearRect(0, 0, overlay.width, overlay.height);
    for (const s of strokes) {
      segment(s.colour, s.points[0]);
      for (let i = 1; i < s.points.length; i++) segment(s.colour, s.points[i - 1], s.points[i]);
    }
    historyButtons();
  }
  overlay.onpointerdown = (e) => {
    if (!pen || drag || e.button !== 0) return;
    e.preventDefault();
    overlay.setPointerCapture(e.pointerId);
    drag = { id: e.pointerId, colour: trial.active() || brushes[ink], points: [point(e)] };
    AtelierChronicle.capture(drag, e, drag.points[0]);
    segment(drag.colour, drag.points[0]);
  };
  overlay.onpointermove = (e) => {
    if (drag?.id !== e.pointerId) return;
    const batch = e.getCoalescedEvents?.();
    for (const p of batch?.length ? batch : [e]) {
      const next = point(p);
      AtelierChronicle.capture(drag, p, next);
      segment(drag.colour, drag.points.at(-1)!, next);
      drag.points.push(next);
    }
  };
  overlay.onpointerup =
    overlay.onpointercancel =
    overlay.onlostpointercapture =
      (e) => {
        if (drag?.id !== e.pointerId) return;
        if (e.type === "pointerup") overlay.onpointermove?.(e);
        strokes.push(drag);
        drag = null;
        undone = [];
        historyButtons();
      };
  swatches.forEach(
    (el, i) =>
      (el.onclick = () => {
        trial.clear();
        ink = i;
        swatches.forEach((b, j) => b.setAttribute("aria-pressed", String(i === j)));
      }),
  );
  $("undo").onclick = () => {
    if (strokes.length) undone.push(strokes.pop()!);
    replay();
  };
  $("redo").onclick = () => {
    if (undone.length) strokes.push(undone.pop()!);
    replay();
  };
  $("pen").onclick = () => {
    setPen(true);
    feedback(tr("penTip"));
    (trial.active() ? trial.open : swatches[ink]).focus({ preventScroll: true });
  };
  $("gesture").onclick = () => {
    if (!drag && current && AtelierGestureView.available(current))
      AtelierGestureView.open({ model: current, edition, sheet, overlay, zh: lang === "zh" });
  };
  $("lessons-open").onclick = () => {
    const empty = () => !busy && !isResult() && !words.value && !attachedMedia;
    AtelierLessons.open({
      zh: lang === "zh",
      useWords: empty()
        ? (text) => {
            if (!empty()) return;
            voice.restore();
            words.value = text;
            updateEntry();
            words.focus();
            $("live").textContent = tr("sampleReady");
          }
        : null,
    });
  };
  $("chronicle").onclick = () => {
    if (drag) return;
    const works = window.ATELIER_CANON;
    const active = isResult() && current ? current : compose(sample());
    const work = active.link?.work || works.find((w) => w.physical_medium.medium_preset === sheet.dataset.medium) || works[0];
    AtelierReplay.open({
      zh: lang === "zh",
      work,
      marks: isResult() ? strokes : [],
      base: sheet,
      originalHand: overlay,
      draw: isResult() ? () => $("pen").click() : null,
    });
  };
  $("done").onclick = () => {
    setPen(false);
    $("pen").focus({ preventScroll: true });
  };
  document.addEventListener("keydown", (e) => {
    if (!pen || e.isComposing || document.querySelector("dialog[open]") || e.target instanceof HTMLTextAreaElement)
      return;
    if (e.key === "Escape") $("done").click();
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
      e.preventDefault();
      $(e.shiftKey ? "redo" : "undo").click();
    }
  });
  function merged(target: HTMLCanvasElement) {
    target.width = sheet.width;
    target.height = sheet.height;
    const ctx = target.getContext("2d")!;
    ctx.drawImage(sheet, 0, 0);
    if (!overlay.hidden) ctx.drawImage(overlay, 0, 0);
    return target;
  }
  function save(blob: Blob, name: string) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
  const saveText = (text: string, name: string) =>
    save(new Blob([text], { type: "text/plain;charset=utf-8" }), name + ".txt");
  $("download").onclick = () => {
    const name = "atelier-" + String(edition + 1).padStart(2, "0") + ".png";
    merged(document.createElement("canvas")).toBlob((blob) => {
      if (blob) {
        save(blob, name);
        feedback(tr("downloaded"));
      } else feedback(tr("saveError"));
    }, "image/png");
  };
  $("saveNote").onclick = () => {
    if (!current) return;
    keepNote();
    const { raw, link } = current;
    const steps = passageSteps().map((s) => ({ title: stageTitle(s), caption: stageCaption(s) }));
    const text = buildStudioNotesText({
      lang,
      edition,
      raw,
      noteTitle: $("noteTitle").textContent ?? "",
      perspective: $("perspective").textContent ?? "",
      decisions: $("decisions").textContent ?? "",
      hasGesture: AtelierGestureView.available(current),
      surface: current.material ? ($("surface").textContent ?? "") : null,
      steps,
      strokeCount: strokes.length,
      artist: link
        ? {
            note: AtelierJournal.artistNote(current, lang),
            artist: link.work.artist,
            artistYears: link.work.artist_years,
            title: link.work.title,
            year: link.work.year,
            museum: $("museum").textContent ?? "",
            sourceUrl: link.work.rights.source_url,
          }
        : null,
    });
    saveText(text, "atelier-notes");
    feedback(tr("noteSaved"));
  };
  $("copy").onclick = async () => {
    if (!current) return;
    const text = [current.raw, $("decisions").textContent, $("surface").textContent].filter(Boolean).join("\n\n");
    try {
      await navigator.clipboard.writeText(text);
      feedback(tr("copied"));
    } catch {
      saveText(text, "atelier-description");
      feedback(tr("saveFallback"));
    }
  };
  // An explanatory view of the words, in their original order. The saved
  // full-resolution work and the hand-drawn layer are never changed here.
  // A spoken pause holds the same paper until the reader advances. Preserve
  // the actual gap rather than manufacturing a duration or another object.
  function passageSteps(): Frame[] {
    const result: Frame[] = [];
    if (!current) return result;
    for (const frame of AtelierReading.frames(current)) {
      const previous = result.at(-1);
      if (previous && frame.relation?.type === "tentative") {
        const gap = current.raw.slice(previous.pieces.at(-1)!.end, frame.pieces[0].start);
        if (/…|\.{2,}|\n/.test(gap))
          result.push({ ...previous, pause: true, raw: gap.trim() || both("換行", "Line break") });
      }
      result.push(frame);
    }
    return result;
  }
  const stageTitle = (stage: Frame) => stage.raw;
  const stageCaption = (stage: Frame) =>
    stage.pause
      ? both("筆先停在這裡，紙面不動。", "The brush pauses here. The paper stays still.")
      : describe({ pieces: stage.pieces, marks: stage.focus, relations: stage.relation ? [stage.relation] : [] });
  let step = 0;
  let proofBusy = false;
  const keep = document.createElement("button");
  keep.type = "button";
  keep.className = "keep-moment";
  keep.dataset.i = "keepMoment";
  keep.setAttribute("aria-haspopup", "dialog");
  keep.onclick = () => {
    if (!proofBusy && $("story").open) void keepMoment([$("proof")], lang === "zh");
  };
  $("story").querySelector(".story-text")!.append(keep);
  async function showStep(index: number) {
    if (proofBusy || !current) return;
    const stages = passageSteps();
    const count = stages.length + (strokes.length ? 1 : 0);
    const next = Math.max(0, Math.min(count - 1, index));
    const stage = stages[next];
    const canvas = $("proof");
    const hold =
      $("story").open &&
      ((stage?.pause && step === next - 1) || (stages[step]?.pause && step === next + 1) || next === step);
    if (!stage) {
      merged(canvas);
      $("excerpt").textContent = tr("added");
      $("passage").textContent = tr("handNote");
    } else {
      // Leave the canvas untouched during a hold. For a changed detail,
      // match the final paper's renderer and size so the grain stays put.
      if (!hold) {
        keep.disabled = proofBusy = true;
        const model = current;
        const open = $("story").open;
        const version = edition;
        try {
          let source = sheet;
          if (next !== stages.length - 1) {
            const prefix = { ...model, marks: [...stage.marks] };
            const match = !!model.boundary || model.relations.length > 0;
            source =
              match && sheet.dataset.renderer !== "canvas2d"
                ? await AtelierPrint.drawTactile(document.createElement("canvas"), prefix, version, sheet.width)
                : newSurface(prefix, version, match ? sheet.width : 760);
            if (match && source.dataset.renderer !== sheet.dataset.renderer) throw Error("Paper changed");
          }
          if (model !== current || version !== edition || open !== $("story").open || !isResult()) return;
          canvas.width = source.width;
          canvas.height = source.height;
          canvas.getContext("2d")!.drawImage(source, 0, 0);
        } catch {
          $("story").close();
          feedback(tr("generationFailed"));
          return;
        } finally {
          keep.disabled = proofBusy = false;
        }
      }
      $("excerpt").textContent = stageTitle(stage);
      $("passage").textContent = stageCaption(stage);
    }
    step = next;
    $("excerpt").classList.toggle("long", ($("excerpt").textContent ?? "").length > 65);
    canvas.setAttribute("aria-label", $("excerpt").textContent ?? "");
    $("stage-count").textContent = String(step + 1).padStart(2, "0") + "  /  " + String(count).padStart(2, "0");
    const focused = document.activeElement as HTMLElement | null;
    $("earlier").disabled = step === 0;
    $("later").disabled = step === count - 1;
    if (focused === $("later") && $("later").disabled) $("earlier").focus();
    if (focused === $("earlier") && $("earlier").disabled) $("later").focus();
    if (!$("story").open) $("story").showModal();
  }
  $("process").onclick = () => showStep(0);
  $("earlier").onclick = () => showStep(step - 1);
  $("later").onclick = () => showStep(step + 1);
  $("story").onkeydown = (e) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    showStep(step + (e.key === "ArrowLeft" ? -1 : 1));
  };
  function renderCompare() {
    renderCompareGrid({
      grid: $("compare-grid"),
      works: window.ATELIER_CANON,
      groupIndex: compareGroup,
      baseRaw: current?.raw || words.value.trim() || sample(),
      baseMedia: current?.media || attachedMedia || null,
      autoCaption: !!current?.autoCaption,
      edition,
      lang,
      compose,
      draw: (canvas, model, ed, w) => AtelierPrint.draw(canvas, model, ed, w),
      onApply: (artistId) => {
        selectedArtistId = artistId;
        $("artist-select").value = artistId;
        $("compare").close();
        if (current) render(current.raw, edition, true, !!current.autoCaption);
      },
    });
  }
  $("compare-styles").onclick = () => {
    renderCompare();
    $("compare").showModal();
  };
  $("compare-more").onclick = () => {
    compareGroup = (compareGroup + 1) % COMPARE_GROUPS.length;
    renderCompare();
  };
  $("open-scale").onclick = () => {
    if (!busy) AtelierScale.open({ source: merged(document.createElement("canvas")), zh: lang === "zh", save });
  };
  $("enlarge").onclick = () => {
    const alt = sheet.getAttribute("aria-label") ?? "";
    merged($("zoomed")).setAttribute("aria-label", alt);
    $("zoom").setAttribute("aria-label", tr("enlarge"));
    $("zoom").showModal();
  };
  $("about").onclick = $("how").onclick = () => $("info").showModal();
  for (const dialog of document.querySelectorAll("dialog")) {
    dialog.querySelector<HTMLButtonElement>(".close")!.onclick = () => dialog.close();
    dialog.onclick = (e) => {
      const r = dialog.getBoundingClientRect();
      if (
        e.target === dialog &&
        (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
      )
        dialog.close();
    };
  }
  translate();
  setPage(false);
  showSample();
}
