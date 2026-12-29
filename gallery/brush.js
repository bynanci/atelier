// Local viewer for tactile_paint.study_packet. No model or host receives pen input.
"use strict";
const AtelierBrush = (() => {
  const W = 640,
    H = 288,
    floor = Math.floor;
  const array = (a, len, predicate) => Array.isArray(a) && a.length === len && a.every(predicate);
  const byte = (n) => Number.isInteger(n) && n >= 0 && n <= 255;
  const bounded = (n) => Number.isInteger(n) && Math.abs(n) <= 768;
  // A tool-result is an untrusted message, even for a previously known artwork.
  function valid(packet) {
    const lines = (a, n, length) =>
      array(a, n, (line) =>
        array(line, length, (v, i) =>
          i % 3 === 2 ? byte(v) : bounded(v) && (i < 3 || Math.abs(v - line[i - 3]) <= 96),
        ),
      );
    return (
      packet?.size?.[0] === W &&
      packet.size[1] === H &&
      packet.field === 32 &&
      Number.isInteger(packet.seed) &&
      packet.seed >= 0 &&
      packet.seed < 11000000 &&
      Number.isFinite(packet.grain) &&
      packet.grain >= 0 &&
      packet.grain <= 1 &&
      byte(packet.dry) &&
      byte(packet.smudge) &&
      byte(packet.rough) &&
      byte(packet.glaze) &&
      array(packet.colors, 4, (v) => typeof v === "string" && /^#[a-fA-F0-9]{6}$/.test(v)) &&
      array(packet.wash, 1024, byte) &&
      array(packet.washBox, 4, bounded) &&
      array(packet.radii, 2, (r) => Number.isFinite(r) && r > 0 && r <= 6) &&
      lines(packet.ghost, 3, 48) &&
      lines(packet.broad, 9, 216) &&
      lines(packet.fine, 5, 96) &&
      ["zh", "en"].every((lang) =>
        array(packet.notes?.[lang], 4, (n) => typeof n === "string" && n.length < 800),
      )
    );
  }
  // Match Python's coverage plane, including the zero-contact breaks and rounding.
  // Never alpha-over two passes through the same pixel within a single gesture.
  function maxInkMask(lines, w, h, radius, contact = null) {
    if (
      !Number.isInteger(w) ||
      !Number.isInteger(h) ||
      w < 1 ||
      w > 4096 ||
      h < 1 ||
      h > 4096 ||
      !(radius > 0 && radius <= 128)
    )
      throw new RangeError("Invalid mask dimensions or radius");
    const pixels = new Uint8Array(w * h),
      r = Math.ceil(radius + 0.5);
    for (const line of lines)
      for (let j = 3; j < line.length; j += 3) {
        const [x0, y0, a, x1, y1, b] = line.slice(j - 3, j + 3);
        if (!a || !b) continue;
        const dx = x1 - x0,
          dy = y1 - y0,
          den = dx * dx + dy * dy || 1;
        const left = Math.max(0, Math.min(x0, x1) - r),
          right = Math.min(w, Math.max(x0, x1) + r + 1);
        const top = Math.max(0, Math.min(y0, y1) - r),
          bottom = Math.min(h, Math.max(y0, y1) + r + 1);
        for (let y = top; y < bottom; y++)
          for (let x = left; x < right; x++) {
            const t = Math.min(1, Math.max(0, ((x - x0) * dx + (y - y0) * dy) / den));
            const d = Math.sqrt((x - x0 - dx * t) ** 2 + (y - y0 - dy * t) ** 2);
            const ink = a + t * (b - a),
              fringe = radius * (0.45 + (0.55 * ink) / 255) + 0.5 - d;
            if (fringe <= 0) continue;
            const k = y * w + x;
            const amount = floor(ink * Math.min(1, fringe) + 0.5);
            // The player needs all contacts, including an earlier, lighter
            // crossing of the same pixel. The still only needs their maximum.
            if (contact && amount) contact(k, amount, j / 3, t, d);
            pixels[k] = Math.max(pixels[k], amount);
          }
      }
    return pixels;
  }
  function hash(x, y, seed) {
    let n = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041)) | 0;
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
  }
  const SMUDGE_RINGS = [
    [[-1,0],[1,0],[0,-1],[0,1],[-1,-1],[1,-1],[-1,1],[1,1]],
    [[-2,0],[2,0],[0,-2],[0,2],[-2,-1],[2,1],[-1,2],[1,-2]],
    [[-3,0],[3,0],[0,-3],[0,3],[-3,1],[3,-1]],
  ];
  function studyMask(p, name) {
    const radius = p.radii[name === "broad" ? 0 : 1];
    const a = maxInkMask(p[name], W, H, radius);
    if (name === "broad" && p.ghost) {
      const ghost = maxInkMask(p.ghost, W, H, Math.max(0.85, radius * 0.5));
      for (let i = 0; i < ghost.length; i++) if (ghost[i] > a[i]) a[i] = ghost[i];
    }
    return texture(p, a);
  }
  // Texture the raw coverage, never a previous textured frame. Include the
  // incoming dust halo when updating a small rectangle during playback.
  function texture(p, base, a = new Uint8Array(W * H), left = 0, top = 0, right = W, bottom = H) {
    const seed = p.seed, dry = p.dry, smudge = p.smudge || 0, rough = p.rough || 0;
    for (let y = top; y < bottom; y++)
      a.set(base.subarray(y * W + left, y * W + right), y * W + left);
    if (smudge > 0) {
      const rings = 1 + (smudge > 80 ? 1 : 0) + (smudge > 165 ? 1 : 0);
      const dustCut = 135 - floor(smudge / 3);
      const x0 = Math.max(0, left - rings), x1 = Math.min(W, right + rings);
      const y0 = Math.max(0, top - rings), y1 = Math.min(H, bottom + rings);
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
        const i = y * W + x;
        const v = base[i];
        if (v <= 20) continue;
        if (x && x < W - 1 && y && y < H - 1 && base[i - 1] >= v && base[i + 1] >= v && base[i - W] >= v && base[i + W] >= v)
          continue;
        const vs = v * smudge;
        for (let d = 0; d < rings; d++) {
          const denom = 510 * 255 * (d + 2);
          for (const [dx, dy] of SMUDGE_RINGS[d]) {
            const nx = x + dx, ny = y + dy;
            if (nx >= left && nx < right && ny >= top && ny < bottom) {
              const nk = ny * W + nx;
              if (base[nk] < v) {
                const dust = floor(255 * hash(nx, ny, seed + 19));
                if (dust > dustCut) {
                  const powder = floor((vs * (dust + floor(255 * hash(nx >> 1, ny >> 1, seed + 43)))) / denom);
                  if (powder > a[nk]) a[nk] = powder;
                }
              }
            }
          }
        }
      }
    }
    for (let y = top; y < bottom; y++) for (let x = left; x < right; x++) {
      const i = y * W + x;
      const v = a[i];
      if (!v) continue;
      const bite = floor((floor(255 * hash(x, y, seed)) * dry * (305 - v)) / 76000);
      const edgeBite = rough && v < 235 ? floor((floor(255 * hash(x >> 1, y >> 2, seed + 7)) * rough * (235 - v)) / 62000) : 0;
      a[i] = Math.max(0, v - bite - edgeBite);
    }
    return a;
  }
  function surface(w = W, h = H) {
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    return canvas.getContext("2d");
  }
  function layer(alpha, color, w = W, h = H) {
    const c = surface(w, h),
      image = c.createImageData(w, h),
      rgb = parseInt(color.slice(1), 16);
    for (let i = 0; i < alpha.length; i++) {
      image.data[4 * i] = rgb >> 16;
      image.data[4 * i + 1] = (rgb >> 8) & 255;
      image.data[4 * i + 2] = rgb & 255;
      image.data[4 * i + 3] = alpha[i];
    }
    c.putImageData(image, 0, 0);
    return c.canvas;
  }
  function layers(p) {
    const c = surface(),
      [ground, wash, ink, accent] = p.colors;
    c.fillStyle = ground;
    c.fillRect(0, 0, W, H);
    const paper = c.getImageData(0, 0, W, H);
    for (let i = 0; i < W * H; i++) {
      const grain = p.grain * (hash(i % W, floor(i / W), p.seed) - 0.5) * 145;
      for (let k = i * 4; k < i * 4 + 3; k++) paper.data[k] += grain;
    }
    c.putImageData(paper, 0, 0);
    const broad = surface(),
      [x, y, rx, ry] = p.washBox;
    broad.drawImage(layer(p.wash, wash, p.field, p.field), x - rx, y - ry, 2 * rx, 2 * ry);
    const stack = [c.canvas, broad.canvas, layer(studyMask(p, "broad"), ink), layer(studyMask(p, "fine"), accent)];
    stack.glaze = p.glaze || 0;
    return stack;
  }
  function compose(ctx, stack, step) {
    ctx.drawImage(stack[0], 0, 0);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, W * 0.9, H);
    ctx.clip();
    for (let i = 1; i < step; i++) {
      if (i === 3 && (stack.glaze || 0) >= 100) {
        ctx.save();
        ctx.globalCompositeOperation = "multiply";
        ctx.drawImage(stack[i], 0, 0);
        ctx.restore();
      } else {
        ctx.drawImage(stack[i], 0, 0);
      }
    }
    ctx.restore();
  }
  // Six-layer replay. The searching marks share a max-coverage plane with
  // the body. The wash enters underneath it so the last frame stays exact.
  function drawStudy(ctx, stack, p, stage, progress) {
    const partial = stack.slice();
    partial.glaze = stack.glaze;
    if (stage < 4) {
      const wash = surface();
      if (stage === 3) {
        wash.beginPath();
        wash.rect(0, 0, p.washBox[0] + (2 * progress - 1) * p.washBox[2], H);
        wash.clip();
        wash.drawImage(stack[1], 0, 0);
      }
      partial[1] = wash.canvas;
    }
    if (stage === 1 || stage === 2)
      partial[2] = layer(studyMask(p, "broad"), p.colors[2]);
    if (stage === 4 && progress < 1)
      partial[3] = layer(studyMask(p, "fine"), p.colors[3]);
    compose(ctx, partial, stage === 0 ? 1 : stage < 4 ? 3 : 4);
  }
  // The top sheet has no grain, resampling, smoothing or generated strokes.
  function drawMark(ctx, points, ink) {
    if (!points.length) return;
    ctx.lineWidth = 3;
    ctx.lineCap = ctx.lineJoin = "round";
    ctx.strokeStyle = ctx.fillStyle = ink;
    ctx.beginPath();
    ctx.moveTo(...points[0]);
    if (points.length === 1) {
      ctx.arc(...points[0], 1.5, 0, Math.PI * 2);
      ctx.fill();
    } else {
      for (let i = 1; i < points.length; i++) ctx.lineTo(...points[i]);
      ctx.stroke();
    }
  }
  function mount(slot, p, zh, state = {}, fileControls = null) {
    if (!valid(p)) return null;
    const tr = (en, tw) => (zh ? tw : en);
    const stack = layers(p),
      view = surface(),
      draft = surface(),
      sheet = surface(),
      canvas = view.canvas;
    state.step ??= 1;
    state.marks ??= [];
    state.redo ??= [];
    const ink = p.colors[2];
    function add(parent, tag, content = "", cls = "") {
      const el = document.createElement(tag);
      el.className = cls;
      el.textContent = content;
      parent.append(el);
      return el;
    }
    function button(parent, text, action) {
      const b = add(parent, "button", text);
      b.type = "button";
      b.onclick = action;
      return b;
    }
    slot.replaceChildren();
    const wrap = add(slot, "div", "", "brush-study");
    const stages = add(wrap, "div", "", "brush-steps");
    stages.setAttribute("role", "group");
    stages.setAttribute("aria-label", tr("Stroke study", "試筆的四個步驟"));
    const names = zh ? ["底紙", "鋪色", "定邊", "收手"] : ["Paper", "Wash", "Edge", "Lift"];
    const steps = names.map((name, i) =>
      button(stages, `${i + 1}  ${name}`, () => {
        state.step = i + 1;
        paint();
      }),
    );
    const frame = add(wrap, "div", "", "brush-paper");
    frame.append(canvas);
    const note = add(wrap, "p", "", "brush-note");
    note.setAttribute("role", "status");
    const actions = add(wrap, "div", "", "brush-actions");
    const pen = button(actions, tr("Add a mark", "自己添一筆"), () => {
      state.edit = !state.edit;
      finish();
      paint();
    });
    const undo = button(actions, tr("Undo", "復原"), () => {
      finish();
      if (state.marks.length) state.redo.push(state.marks.pop());
      paint();
    });
    const redo = button(actions, tr("Redo", "重做"), () => {
      finish();
      if (state.redo.length) state.marks.push(state.redo.pop());
      paint();
    });
    const hint = add(
      wrap,
      "small",
      tr(
        "Simulated study · The last tenth stays open. Your marks stay here until you save them.",
        "推演習作 · 右邊一成留白，手繪在儲存前只留在這一頁。",
      ),
      "brush-hint",
    );
    let active = null,
      points = [];
    function paint() {
      const label = names[state.step - 1];
      wrap.dataset.stage = String(state.step);
      steps.forEach((b, i) => b.setAttribute("aria-pressed", String(state.step === i + 1)));
      pen.setAttribute("aria-pressed", String(!!state.edit));
      pen.textContent = state.edit ? tr("Put down pen", "放下筆") : tr("Add a mark", "自己添一筆");
      canvas.setAttribute("aria-label", label + " · " + hint.textContent);
      canvas.classList.toggle("brush-writing", !!state.edit);
      note.textContent = p.notes[zh ? "zh" : "en"][state.step - 1];
      undo.disabled = !state.marks.length;
      redo.disabled = !state.redo.length;
      sheet.clearRect(0, 0, W, H);
      for (const mark of state.marks) drawMark(sheet, mark, ink);
      preview();
    }
    function preview() {
      const original = state.original;
      // Expand the generated background instead of scaling the attached handwriting.
      const unit = original ? Math.ceil(Math.max(W / 20, original.width / 18, original.height / 8)) : W / 20;
      if (canvas.width !== unit * 20) {
        canvas.width = unit * 20;
        canvas.height = unit * 9;
      }
      compose(draft, stack, state.step);
      draft.drawImage(sheet.canvas, 0, 0);
      if (active !== null) drawMark(draft, points, ink);
      view.drawImage(draft.canvas, 0, 0, canvas.width, canvas.height);
      if (original) {
        // Blit once at the source resolution, above every generated layer and pen mark.
        const left = floor((canvas.width - original.width) / 2),
          top = floor((canvas.height - original.height) / 2);
        view.drawImage(original, left, top);
      }
    }
    function record(e) {
      const box = canvas.getBoundingClientRect();
      if (!box.width || !box.height) return;
      const events = e.getCoalescedEvents?.();
      for (const pt of events?.length ? events : [e]) {
        const x = ((pt.clientX - box.left) * W) / box.width,
          y = ((pt.clientY - box.top) * H) / box.height;
        if (typeof AtelierChronicle !== "undefined") AtelierChronicle.capture(points, pt, [x, y]);
        const last = points[points.length - 1];
        if (!last || last[0] !== x || last[1] !== y) points.push([x, y]);
      }
    }
    function finish(e) {
      if (active === null || (e && active !== e.pointerId)) return;
      if (e?.type === "pointerup") record(e);
      if (points.length) {
        state.marks.push(points);
        state.redo = [];
      }
      points = [];
      active = null;
      paint();
    }
    canvas.onpointerdown = (e) => {
      if (!state.edit || active !== null || e.button !== 0) return;
      active = e.pointerId;
      canvas.setPointerCapture(active);
      record(e);
      preview();
    };
    canvas.onpointermove = (e) => {
      if (active === e.pointerId) {
        record(e);
        preview();
      }
    };
    canvas.onpointerup = canvas.onpointercancel = canvas.onlostpointercapture = finish;
    if (fileControls) fileControls({ wrap, actions, button, add, tr, canvas, state, paint, seed: p.seed });
    paint();
    return { canvas, sheet: sheet.canvas };
  }
  return { maxInkMask, studyMask, texture, valid, layers, compose, drawStudy, drawMark, mount, layer };
})();
if (typeof module !== "undefined" && module.exports) module.exports = AtelierBrush;
