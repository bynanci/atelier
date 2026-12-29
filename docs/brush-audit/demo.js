"use strict";
(() => {
  if (typeof AtelierReplay === "undefined" || typeof AtelierContact === "undefined") return;
  const el = id => document.getElementById(id);
  const { study, trace, paper } = AtelierContact;
  const names = ["底紙", "試筆", "主筆", "渲染", "點筆"];
  const media = {
    raw_xuan_ink: "生宣／韓紙水墨", sized_silk_ink: "熟絹水墨", oil_impasto_glaze: "厚塗油彩",
    chalk_matte_oil: "粉霧油彩", woodblock_bokashi: "木版漸層", silver_foil_tarashikomi: "銀箔垂込",
    lithograph_laid_paper: "石版畫", buon_fresco_plaster: "濕壁畫", plaster_bas_relief: "石膏淺浮雕",
  };
  const sec = ms => (ms / 1000).toFixed(3);
  const split = text => text.split(" (")[0];
  const artwork = el("art").getContext("2d", { willReadFrequently: true });
  const past = paper();
  const diff = el("change").getContext("2d");
  const patch = diff.createImageData(640, 288);
  const graph = el("graph");
  const cases = document.querySelectorAll(".examples button");
  let log, clock, traces, now, paint, before, frame = null, last = 0, refreshed = -Infinity;
  let until = null;
  for (const [region, description] of [["east_asian", "東亞"], ["western", "西方"]]) {
    const group = document.createElement("optgroup");
    group.label = description;
    for (const w of ATELIER_CANON.filter(w => w.region === region))
      group.append(new Option(split(w.artist) + " · " + split(w.title), w.id));
    el("work").append(group);
  }

  function drawGraph() {
    const ctx = graph.getContext("2d");
    const w = graph.clientWidth, h = graph.clientHeight;
    const x = t => w * t / clock.duration;
    graph.width = Math.round(w * 2);
    graph.height = h * 2;
    ctx.scale(2, 2);
    ctx.fillStyle = "#dddcd2";
    ctx.fillRect(0, 0, w, h);
    for (const { start, end, stage } of clock.items) {
      const width = x(end - start);
      ctx.fillStyle = now.stage === stage && !now.pause ? "#e1ebe4" : "#eeeee6";
      ctx.fillRect(x(start), 0, width, h);
      ctx.fillStyle = "#384e47";
      ctx.textAlign = "center";
      ctx.font = "12px system-ui, sans-serif";
      ctx.fillText(width >= 30 ? names[stage] : String(stage + 1), x((start + end) / 2), 15);
      const path = traces[stage];
      if (!path) continue;
      ctx.beginPath();
      for (const p of path.points) {
        if (p.hairs) {
          ctx.fillStyle = "#a3462c";
          ctx.fillRect(x(start + p.t - p.dt), h - 6, x(p.dt) + 0.2, 4);
        }
        ctx.lineTo(x(start + p.t), h - 10 - (h - 33) * p.pressure / 255);
      }
      ctx.strokeStyle = "#175950";
      ctx.lineWidth = 1.8;
      ctx.stroke();
    }
    ctx.fillStyle = "#292922";
    ctx.fillRect(Math.min(w - 2, x(now.time)), 19, 1.8, h - 19);
    ctx.beginPath();
    ctx.arc(x(now.time), h - 5, 4, 0, Math.PI * 2);
    ctx.fill();
  }

  // Use two independent painters so checking the recent past cannot rewind the visible brush.
  function difference() {
    const t = Math.max(0, now.time - 120);
    before(past, clock.at(t));
    const a = artwork.getImageData(0, 0, 640, 288).data;
    const b = past.getImageData(0, 0, 640, 288).data;
    let pixels = 0;
    for (let k = 0; k < a.length; k += 4) {
      const d = Math.max(Math.abs(a[k] - b[k]), Math.abs(a[k+1] - b[k+1]), Math.abs(a[k+2] - b[k+2]));
      const hit = d >= 8;
      pixels += hit;
      patch.data[k] = hit ? 19 : 229;
      patch.data[k+1] = hit ? 87 : 235;
      patch.data[k+2] = hit ? 76 : 227;
      patch.data[k+3] = 255;
    }
    diff.putImageData(patch, 0, 0);
    el("pixels").textContent = pixels.toLocaleString("zh-TW");
    el("change").setAttribute("aria-label", "最近 120 毫秒有 " + pixels + " 個像素達到差分門檻");
  }

  function refresh(m) {
    now = m;
    paint(artwork, m);
    const label = m.pause ? "筆間停頓" : names[m.stage];
    const at = sec(m.time) + " / " + sec(clock.duration) + " s";
    el("time").textContent = at;
    el("seek").value = Math.round(m.time);
    el("seek").setAttribute("aria-valuetext", label + " " + at);
    el("phase").textContent = label + " · " + (m.pause ? "餘 " + sec(m.pause.start - m.time) : sec(m.elapsed)) + " s";
    const gesture = !m.pause && traces[m.stage];
    el("back").disabled = m.time <= 0;
    el("next").disabled = m.time >= clock.duration;
    el("play").textContent = frame !== null ? "暫停" : m.time >= clock.duration ? "重播" : "播放";
    if (gesture) {
      const a = gesture.points[m.visible - 1];
      const b = gesture.points[m.visible] || a;
      const count = (m.blend ? b : a).hairs;
      const press = Math.round(a.pressure + (b.pressure - a.pressure) * m.blend);
      el("pressure").textContent = Math.round(press / 255 * 100) + "%";
      el("hairs").textContent = count + " / " + m.stroke.strands.length;
      el("state").textContent =
        m.elapsed <= gesture.first.t ? "筆鋒即將觸紙。按 +1 幀，看下個瞬間。" :
        m.elapsed > gesture.last.t ? "筆毛已經離紙。殘留的濕墨仍可能變化。" :
        count ? "筆毛正在觸紙。墨色的深淺可能比施力晚一步改變。" :
        "此刻沒有連續接觸的筆毛。保留這一段飛白。";
    } else {
      el("pressure").textContent = el("hairs").textContent = "—";
      el("state").textContent = m.pause ? "等待下一段運筆，保留前一層的畫面。" :
        m.stage === 3 ? "水色沿主筆的接觸位置擴散。" : "紙紋逐漸顯現。";
    }
    if (frame === null || performance.now() - refreshed >= 100) {
      difference();
      refreshed = performance.now();
    }
    drawGraph();
  }

  function stop() {
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
  }
  function seek(t, through) {
    stop();
    until = null;
    refresh(clock.at(t, through));
  }
  function schedule() {
    // A callback already queued before a pause must not restart the clock.
    const pending = requestAnimationFrame(ts => {
      if (frame === pending) tick(ts);
    });
    frame = pending;
  }
  function tick(ts) {
    const time = now.time + Math.max(0, ts - last) * Number(el("speed").value);
    last = ts;
    const end = until?.end ?? clock.duration;
    if (time < end) schedule();
    else frame = null;
    refresh(clock.at(Math.min(end, time), until?.index));
    if (frame === null) until = null;
    if (now.pause?.stage < 5) {
      paint.prepare(now.pause.stage);
      before.prepare(now.pause.stage);
    }
  }
  function describe() {
    const i = Number(el("which").value);
    const { turn, first, last } = traces[i];
    const { start, end } = clock.items[i];
    el("explain").textContent = names[i] + "從 " + sec(start + first.t) + " 秒接觸紙面，到 " +
      sec(start + last.t) + " 秒離紙。最大頓點在 " + sec(start + turn.t) + " 秒，這段 " +
      turn.dt + " ms 包含 " + turn.dwell + " ms 的模擬停留，筆心仍移動 " +
      turn.distance.toFixed(1) + " px。最後接觸到段末還有 " + (end - start - last.t) + " ms。";
  }
  function jump(where) {
    const i = Number(el("which").value);
    const { first, last, turn } = traces[i];
    const { start, end } = clock.items[i];
    const t = { open: start + first.t, turn: start + turn.t, lift: start + last.t, end };
    seek(t[where], i);
    describe();
  }
  function setClock() {
    clock = AtelierChronicle.timeline(log, Number(el("ma").value));
    el("seek").max = clock.duration;
  }
  function load(work, stage, where) {
    stop();
    el("work").value = work.id;
    el("which").value = stage;
    const { view, packet } = study(work);
    log = view;
    setClock();
    traces = view.strokes.map(s => s.strands ? trace(s) : null);
    paint = AtelierReplay.renderer(view);
    before = AtelierReplay.renderer(view);
    el("medium").textContent = media[packet.preset] || packet.preset;
    el("credit").textContent = split(work.artist) + "《" + split(work.title) + "》· " + work.collection;
    el("art").setAttribute("aria-label", el("credit").textContent + " 材料研習");
    for (const b of cases) b.setAttribute("aria-pressed", String(work.id.startsWith(b.dataset.work)));
    jump(where);
  }

  function start() {
    last = performance.now();
    schedule();
    el("play").textContent = "暫停";
  }
  el("single").onclick = () => {
    const item = clock.items[Number(el("which").value)];
    seek(item.start, item.index);
    // Pause, including tab suspension, keeps the end of the selected stroke.
    until = item;
    start();
  };
  el("play").onclick = () => {
    if (frame !== null) {
      stop();
      refresh(now);
      return;
    }
    if (now.time >= clock.duration) seek(0);
    start();
  };
  el("ma").onchange = () => {
    const item = now.index;
    const part = now.pause ? (now.time - now.end) / now.pause.wait : 0;
    setClock();
    const { start, end } = clock.items[item];
    seek(part ? end + part * clock.items[item+1].wait : start + now.elapsed, part ? undefined : item);
    describe();
  };
  el("work").onchange = e => load(ATELIER_CANON.find(w => w.id === e.target.value), el("which").value, "turn");
  el("which").onchange = () => jump("turn");
  for (const key of ["open", "turn", "lift", "end"]) el(key).onclick = () => jump(key);
  for (const b of cases) b.onclick = () =>
    load(ATELIER_CANON.find(w => w.id.startsWith(b.dataset.work)), b.dataset.stage, b.dataset.at);
  el("home").onclick = () => seek(0);
  el("back").onclick = () => seek((Math.ceil(now.time * 0.03 - 1e-7) - 1) * 1000 / 30);
  el("next").onclick = () => seek((Math.floor(now.time * 0.03 + 1e-7) + 1) * 1000 / 30);
  el("seek").oninput = e => seek(+e.target.value);
  el("seek").onkeydown = e => {
    if (!["ArrowLeft", "ArrowDown", "ArrowRight", "ArrowUp"].includes(e.key)) return;
    e.preventDefault();
    el(["ArrowLeft","ArrowDown"].includes(e.key) ? "back" : "next").click();
  };
  window.addEventListener("resize", () => { if (now) drawGraph(); });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && frame !== null) {
      stop();
      refresh(now);
    }
  });
  el("experiment").hidden = false;
  load(ATELIER_CANON.find(w => w.id.startsWith("fan-kuan")), 2, "turn");
  el("missing").hidden = true;
})();
