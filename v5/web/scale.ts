// Physical size is a choice about a print. Never infer it from the screen's
// pixel ratio, scanner DPI or an ancestor painting. Keep calibration in memory.
import plate from "./plate.js";

type Crop = ReturnType<typeof crop>;
type Translate = (tw: string, en: string) => string;
type Label = { zh: string; en: string };
interface Lesson { title: Label; size_cm: { width: number; extent: Label } }
declare const ATELIER_LESSONS: { works: Lesson[] };
interface Options { source: HTMLCanvasElement; zh: boolean; save: (blob: Blob, name: string) => void }

const unit = (n: number) => Math.max(0, Math.min(1, n));
function calibrate(cssPixels: number, measuredMm: number) {
  if (
    !Number.isFinite(measuredMm) ||
    measuredMm < 10 ||
    measuredMm > 180 ||
    !Number.isFinite(cssPixels) ||
    cssPixels <= 0
  )
    throw RangeError("Check the measured length");
  return cssPixels / measuredMm;
}

// Snap the crop to existing pixel boundaries. Both the print and the
// inspector use these exact bounds. No off-crop content enters the print.
function crop(w: number, h: number, widthCm: number, pixelsPerMm: number,
  availableW: number, availableH: number, u: number, v: number) {
  plate.dimensions(widthCm, w, h);
  if (
    ![pixelsPerMm, availableW, availableH].every((x) => Number.isFinite(x) && x > 0) ||
    ![u, v].every(Number.isFinite)
  )
    throw RangeError("Check the viewing area");
  const mm = (widthCm * 10) / w;
  const sw = Math.max(1, Math.min(w, Math.floor(Math.min(150, availableW / pixelsPerMm) / mm)));
  const sh = Math.max(1, Math.min(h, Math.floor(Math.min(155, availableH / pixelsPerMm) / mm)));
  const x = Math.round(unit(u) * (w - sw)),
    y = Math.round(unit(v) * (h - sh));
  return { x, y, sw, sh, mm, width: sw * mm, height: sh * mm };
}
function clip(source: HTMLCanvasElement, area: Crop) {
  const piece = document.createElement("canvas");
  piece.width = area.sw;
  piece.height = area.sh;
  const ctx = piece.getContext("2d")!;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(source, -area.x, -area.y);
  return piece;
}
function printPiece(source: HTMLCanvasElement, area: Crop, tr: Translate) {
  const page = document.createElement("section");
  page.className = "sc-printing";
  const title = document.createElement("h1"),
    caption = document.createElement("p");
  const line = document.createElement("div");
  title.textContent = tr("局部 · 紙上尺度", "Detail · print size");
  const c = clip(source, area);
  c.style.width = area.width + "mm";
  c.style.height = area.height + "mm";
  caption.textContent = area.width.toFixed(2) + " × " + area.height.toFixed(2) + " mm";
  line.textContent = "50 mm";
  page.append(title, c, caption, line);
  document.body.classList.add("sc-print");
  document.body.append(page);
  const clear = () => {
    window.removeEventListener("afterprint", clear);
    document.body.classList.remove("sc-print");
    page.remove();
  };
  window.addEventListener("afterprint", clear);
  try {
    window.print();
  } finally {
    if (!matchMedia("print").matches) clear();
  }
}
function ruler(canvas: HTMLCanvasElement, offset: number, mm: number, ppm: number, vertical: boolean) {
  const px = mm * ppm,
    cross = 26,
    dpr = Math.max(1, Math.min(3, window.devicePixelRatio || 1));
  const w = vertical ? cross : px,
    h = vertical ? px : cross;
  canvas.style.width = w + "px";
  canvas.style.height = h + "px";
  canvas.width = Math.ceil(w * dpr);
  canvas.height = Math.ceil(h * dpr);
  const ctx = canvas.getContext("2d")!;
  ctx.scale(canvas.width / w, canvas.height / h);
  ctx.fillStyle = "#344c47";
  ctx.font = "11px system-ui, sans-serif";
  ctx.textAlign = "center";
  for (let i = Math.ceil(offset); i <= offset + mm; i++) {
    const p = (i - offset) * ppm;
    const tick = i % 10 === 0 ? 9 : i % 5 === 0 ? 6 : 3;
    if (ppm < 2 && i % 5) continue;
    if (vertical) ctx.fillRect(cross - tick, p - 0.5, tick, 1);
    else ctx.fillRect(p - 0.5, cross - tick, 1, tick);
    if (i % (ppm < 2 ? 40 : ppm < 3.5 ? 20 : 10) || p < 9 || px - p < 9) continue;
    if (vertical) ctx.fillText(String(i / 10), 9, p + 3, 16);
    else ctx.fillText(String(i / 10), p, 13, 22);
  }
}
function open({ source, zh, save }: Options) {
  const tr: Translate = (tw, en) => (zh ? tw : en);
  const dialog = document.createElement("dialog");
  dialog.id = "scale-view";
  dialog.setAttribute("aria-labelledby", "sc-title");
  // Only local UI strings enter the template. The source canvas carries no
  // title, filename, input text, trajectory or original image metadata.
  dialog.innerHTML = `
      <div class="sc-bar"><h2 id="sc-title">${tr("紙上尺度", "Print size")}</h2>
        <button class="sc-close">${tr("關閉", "Close")}</button></div>
      <div class="sc-layout">
        <div class="sc-left">
          <label>${tr("整幅寬度", "Full width")} <input class="sc-width" type="number" min="1" max="500" step="any" value="30" required> cm</label>
          <p class="sc-dim"></p>
          <select class="sc-example" aria-label="${tr("借用參照作品的寬度", "Use a reference width")}"></select>
          <p>${tr("只取整幅寬度。高度依自己的畫面比例。", "Only the width is borrowed. The height follows your own sheet.")}</p>
          <div class="sc-map"><span></span></div>
          <p>${tr("在小圖上點選位置，或移動下方的尺。", "Tap the small sheet or use the sliders.")}</p>
          <label>${tr("左右", "Across")} <input class="sc-x" type="range" min="0" max="1000" value="500"></label>
          <label>${tr("上下", "Down")} <input class="sc-y" type="range" min="0" max="1000" value="500"></label>
        </div>
        <div class="sc-right">
          <div class="sc-check">
            <p>${tr(
              "用實體尺量兩端刻線之間的長度，輸入實際毫米數。縮放或換螢幕後請重測。",
              "Measure between the end ticks with a real ruler. Enter millimetres. Measure again after zooming or changing displays.",
            )}</p>
            <div class="sc-measure">
              <span class="sc-line" aria-hidden="true"></span>
              <label>${tr("實測", "Measured")} <input class="sc-mm" type="number" step="any" min="10" max="180" placeholder="—"> mm</label>
            </div>
            <p class="sc-status" role="status"></p>
          </div>
          <div class="sc-window">
            <span>cm</span><canvas aria-hidden="true"></canvas><canvas aria-hidden="true"></canvas>
            <canvas class="sc-detail" role="img" aria-label="${tr("選取的原畫局部", "Selected detail of the sheet")}"></canvas>
          </div>
          <p class="sc-range"></p>
          <button class="sc-print-button">${tr("列印這個局部", "Print this detail")}</button>
          <p>${tr("A4，實際大小或 100%，關閉頁首頁尾。印後確認對照線為 50 mm。", "A4 at actual size or 100%, headers and footers off. Check that the printed bar measures 50 mm.")}</p>
        </div>
      </div>
      <details class="sc-export"><summary>${tr("將整張畫帶到空間裡", "Take the full sheet into a room")}</summary>
        <p>${tr("本機模型會包含整張可見畫面與手繪層。以公尺記錄尺寸，外部檢視器可能另行縮放。", "Local models include the full visible sheet and hand marks. Dimensions are in metres. Viewers may rescale the model.")}</p>
        <button data-model="usdz">USDZ</button><button data-model="glb">GLB</button>
        <p class="sc-message" role="status"></p>
      </details>`;
  const el = <T extends HTMLElement = HTMLElement>(cls: string) => dialog.querySelector<T>(".sc-" + cls)!;
  const width = el<HTMLInputElement>("width"),
    measured = el<HTMLInputElement>("mm"),
    map = el("map"),
    box = map.querySelector("span")!;
  const [horizontal, vertical, detail] = el("window").querySelectorAll("canvas");
  const modelButtons = [...dialog.querySelectorAll<HTMLButtonElement>("[data-model]")];
  const across = el<HTMLInputElement>("x"),
    down = el<HTMLInputElement>("y"),
    examples = el<HTMLSelectElement>("example");
  let area: Crop | null = null,
    slide: number | null = null,
    exporting = false;
  const { width: w, height: h } = source;
  map.prepend(source);
  source.setAttribute("aria-hidden", "true");
  examples.add(new Option(tr("參照作品的寬度…", "Reference widths…"), ""));
  for (const item of ATELIER_LESSONS.works) {
    const lang = zh ? "zh" : "en",
      size = item.size_cm;
    examples.add(
      new Option(size.width + " cm · " + item.title[lang] + " (" + size.extent[lang] + ")", String(size.width)),
    );
  }
  function redraw() {
    if (!dialog.open) return;
    const valid = width.validity.valid;
    for (const b of [el<HTMLButtonElement>("print-button"), ...modelButtons]) b.disabled = !valid || exporting;
    for (const b of [el("window"), box, el("range")]) b.hidden = !valid;
    across.disabled = down.disabled = !valid;
    area = null;
    if (!valid) {
      el("dim").textContent = tr("請輸入 1 到 500 公分。", "Enter 1 to 500 cm.");
      return;
    }
    const cm = width.valueAsNumber;
    const size = plate.dimensions(cm, w, h);
    el("dim").textContent =
      cm.toFixed(2) + " × " + size.heightCm.toFixed(2) + " cm · " + w + " × " + h + " px";
    const ready = measured.value !== "" && measured.validity.valid;
    const ppm = ready
      ? calibrate(el("line").getBoundingClientRect().width, measured.valueAsNumber)
      : 96 / 25.4;
    el("status").textContent = ready
      ? tr("依實測顯示 · 1:1", "Calibrated · 1:1")
      : measured.validity.valid
        ? tr("預覽 · 尚未校正螢幕", "Preview · screen uncalibrated")
        : tr("請輸入 10 至 180 mm。螢幕尚未校正。", "Enter 10 to 180 mm. Screen uncalibrated.");
    const available = Math.max(1, el("right").clientWidth - 28);
    area = crop(
      w,
      h,
      cm,
      ppm,
      available,
      Math.max(205, Math.min(475, innerHeight * 0.45)),
      across.valueAsNumber / 1000,
      down.valueAsNumber / 1000,
    );
    const { x, y, sw, sh, mm } = area;
    box.style.left = (x / w) * 100 + "%";
    box.style.top = (y / h) * 100 + "%";
    box.style.width = (sw / w) * 100 + "%";
    box.style.height = (sh / h) * 100 + "%";
    across.disabled = sw === w;
    down.disabled = sh === h;
    ruler(horizontal, x * mm, area.width, ppm, false);
    ruler(vertical, y * mm, area.height, ppm, true);
    detail.style.width = horizontal.style.width;
    detail.style.height = vertical.style.height;
    if (detail.width !== sw) detail.width = sw;
    if (detail.height !== sh) detail.height = sh;
    const ctx = detail.getContext("2d")!;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, sw, sh);
    ctx.drawImage(source, -x, -y);
    el("range").textContent =
      tr("局部 ", "Detail ") +
      (area.width / 10).toFixed(2) +
      " × " +
      (area.height / 10).toFixed(2) +
      " cm · " +
      tr("左上角", "Top left") +
      " (" +
      ((x * mm) / 10).toFixed(2) +
      ", " +
      ((y * mm) / 10).toFixed(2) +
      ") cm";
  }
  examples.onchange = () => {
    if (!examples.value) return;
    width.value = examples.value;
    redraw();
  };
  width.oninput = () => {
    examples.value = "";
    redraw();
  };
  measured.oninput = across.oninput = down.oninput = redraw;
  function point(e: PointerEvent) {
    if (!area || e.pointerId !== slide) return;
    const r = map.getBoundingClientRect();
    const x = (w * (e.clientX - r.left)) / r.width,
      y = (h * (e.clientY - r.top)) / r.height;
    if (w > area.sw) across.value = String(1000 * unit((x - area.sw / 2) / (w - area.sw)));
    if (h > area.sh) down.value = String(1000 * unit((y - area.sh / 2) / (h - area.sh)));
    redraw();
  }
  map.onpointerdown = (e) => {
    if (e.button !== 0 || slide !== null) return;
    slide = e.pointerId;
    map.setPointerCapture(slide);
    point(e);
  };
  map.onpointermove = point;
  map.onlostpointercapture = (e) => {
    if (slide === e.pointerId) slide = null;
  };
  el("print-button").onclick = () => {
    if (area) printPiece(source, area, tr);
  };
  for (const b of modelButtons)
    b.onclick = async () => {
      if (!area || exporting) return;
      exporting = true;
      const cm = width.valueAsNumber,
        format = b.dataset.model;
      el("message").textContent = tr("正在封裝…", "Packing…");
      redraw();
      try {
        const blob = await new Promise<Blob | null>((resolve) => source.toBlob(resolve, "image/png"));
        if (!blob || (format !== "glb" && format !== "usdz")) throw Error("Invalid model export");
        const model = plate[format](new Uint8Array(await blob.arrayBuffer()), cm);
        if (dialog.open) save(model, "atelier-" + cm + "cm." + format);
        el("message").textContent = tr("已建立 ", "Created ") + format.toUpperCase() + " · " + cm + " cm";
      } catch {
        el("message").textContent = tr(
          "這個裝置無法匯出模型。",
          "Model export unavailable on this device.",
        );
      } finally {
        exporting = false;
        redraw();
      }
    };
  const scale = () => devicePixelRatio * (window.visualViewport?.scale || 1);
  let current = scale();
  const resize = () => {
    if (scale() !== current) {
      measured.value = "";
      current = scale();
    }
    redraw();
  };
  el("close").onclick = () => dialog.close();
  dialog.onclose = () => {
    window.removeEventListener("resize", resize);
    window.visualViewport?.removeEventListener("resize", resize);
    dialog.remove();
  };
  document.body.append(dialog);
  dialog.showModal();
  window.addEventListener("resize", resize);
  window.visualViewport?.addEventListener("resize", resize);
  redraw();
}
export default { open, calibrate, crop };
