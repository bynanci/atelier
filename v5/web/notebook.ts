// Attachments remain opaque. No stored image or text is inserted into the DOM.
import type {Session,archive} from '../core/archive.js'
import AtelierChronicle,{type Log} from '../core/chronicle.js'
import AtelierReplay from './replay.js'
type Controls = {dialog:HTMLDialogElement,zh:boolean,active:()=>{log:Log},show:(l:Log,s:unknown)=>void,
 currentSurface:()=>Promise<string|null>|null}
export function notebook(A:ReturnType<typeof archive>){
function zoned(value:string) {
  const date = new Date(value);
  const offset = -date.getTimezoneOffset(), minutes = Math.abs(offset);
  const local = new Date(date.getTime()+offset*60000).toISOString().slice(0,19);
  if (!value || (value.length === 16 ? value + ":00" : value) !== local) throw Error("Invalid local time");
  const n = (v:number) => String(v).padStart(2,"0");
  return local + (offset < 0 ? "-" : "+") + n(Math.floor(minutes/60)) + ":" + n(minutes%60);
}
async function printBook(sessions:Session[], zh:boolean) {
  const book = document.createElement("section");
  book.className = "at-book";
  const t = (tw:string,en:string) => zh ? tw : en;
  for (const [i,session] of sessions.entries()) {
    const {log} = await A.validate(session);
    const page = document.createElement("article");
    const heading = document.createElement("h1"), caption = document.createElement("p");
    const art = document.createElement("canvas");
    const { header } = log;
    art.width = header.width;
    art.height = header.height;
    const clock = AtelierChronicle.timeline(log);
    AtelierReplay.renderer(log)(art.getContext("2d")!, clock.at(clock.duration));
    // Keep only the flattened plate per page, never the rest of the host UI.
    const pic = new Image();
    pic.src = art.toDataURL("image/png");
    art.width = 1;
    await pic.decode();
    heading.textContent = t("第 "+(i+1)+" 回", "Sitting "+(i+1));
    const reference = window.ATELIER_CANON?.find(w => w.id === header.work);
    const label = reference ? reference.artist + " · " + reference.title : header.work;
    caption.textContent = session.start.replace("T"," ") + " — " + session.end.replace("T"," ") + "\n" +
      (header.track === "studio" ? t("手繪層 · 不含草稿", "Hand layer · base excluded")
        : t("材料研習 · 參照", "Simulated study after") + " " + label);
    page.append(heading, pic, caption);
    book.append(page);
  }
  document.body.append(book);
  document.body.classList.add("at-printing");
  const clear = () => {
    window.removeEventListener("afterprint", clear);
    document.body.classList.remove("at-printing");
    book.remove();
  };
  window.addEventListener("afterprint", clear);
  try { window.print(); } finally { if (!matchMedia("print").matches) clear(); }
}

function mount({ dialog, zh, active, show, currentSurface }:Controls) {
  const t = (tw:string,en:string) => zh ? tw : en;
  const box = document.createElement("details");
  box.className = "at-shelf";
  box.innerHTML = `
    <summary>${t("跨日畫冊 · .atelier","Notebook · .atelier")}</summary>
    <p>${t("只加入目前的筆跡與紙面事件。請按實際情況填入本地時間。關閉視窗前記得另存。",
      "Add just the current strokes and paper events. Enter actual local times. Save before closing.")}</p>
    <div>
      <label>${t("開始","Start")} <input type="datetime-local" step="1" class="at-start"></label>
      <label>${t("結束","End")} <input type="datetime-local" step="1" class="at-end"></label>
      <button type="button" class="at-add">${t("加入這次","Add sitting")}</button>
    </div>
    <ol></ol>
    <div>
      <button type="button" class="at-open">${t("讀入畫冊","Open notebook")}</button>
      <input type="file" accept=".atelier" hidden>
      <button type="button" class="at-save">${t("另存畫冊","Save notebook")}</button>
      <button type="button" class="at-print">${t("列印各次末頁","Print plates")}</button>
    </div>
    <small>${t("如含舊有附件，另存時會原樣保留。列印僅含紀錄末圖與時間。", "Imported attachments stay in re-saved files. Print shows only final plates and times.")}</small>
    <p role="status" class="at-status"></p>`;
  dialog.append(box);
  const find = (name:string) => box.querySelector<HTMLInputElement|HTMLButtonElement>(".at-"+name)!;
  const status = find("status"), shelf = box.querySelector("ol")!, file = box.querySelector<HTMLInputElement>("[type=file]")!;
  let sessions:Session[] = [], pending = false;
  const buttons = () => {
    box.querySelectorAll("button").forEach(b => { b.disabled = pending; });
    find("save").disabled = find("print").disabled = pending || !sessions.length;
    find("add").disabled = pending || sessions.length >= A.maxSessions;
  };
  async function attempt(fn:()=>Promise<void>,failure:string) {
    if (pending) return;
    pending = true;
    buttons();
    status.textContent = "";
    try { await fn(); }
    catch { status.textContent = failure; }
    finally { pending = false; buttons(); }
  }
  const invalid = t("請檢查起訖、時區與檔案。時段不能重疊，最多 32 次、64 MiB。原畫冊未改動。",
    "Check dates, zones and files. Up to 32 non-overlapping sessions and 64 MiB. Notebook unchanged.");
  function draw() {
    shelf.replaceChildren();
    for (const [i, session] of sessions.entries()) {
      const li = document.createElement("li"), open = document.createElement("button");
      const remove = document.createElement("button");
      const names = Object.keys(session.files);
      const line = document.createElement("span");
      line.textContent = session.start + " — " + session.end + " · " + names.join(", ");
      open.type = remove.type = "button";
      open.textContent = t("回看", "Replay");
      open.onclick = () => attempt(async () => {
        const {log, surface} = await A.validate(session);
        if (dialog.open) {
          show(log, surface);
          dialog.scrollTop = 0;
        }
      }, invalid);
      remove.textContent = t("移出", "Remove");
      remove.onclick = () => {
        sessions.splice(i,1);
        draw();
      };
      li.append(line,open,remove);
      shelf.append(li);
    }
    buttons();
  }
  async function append(rows:Session[]) {
    const next = [...sessions, ...rows].sort((a,b) => A.timestamp(a.start) - A.timestamp(b.start));
    await A.pack(next);
    if (!dialog.open) return;
    sessions = next;
    draw();
    status.textContent = t("已加入，請另存畫冊。","Added. Save a copy to keep it.");
  }
  find("add").onclick = () => attempt(async () => {
    const start = zoned(find("start").value), end = zoned(find("end").value);
    const log = active().log;
    const [data, sidecar] = await Promise.all([AtelierChronicle.serialize(log), currentSurface()]);
    const files:Session["files"] = { "chronicle.jsonl": A.encode(data) };
    if (sidecar) files["surface.json"] = A.encode(sidecar);
    await append([{start,end,files}]);
    find("start").value = find("end").value = "";
  }, invalid);
  find("open").onclick = () => file.click();
  file.onchange = () => attempt(async () => {
    const selected = file.files?.[0];
    file.value = "";
    if (!selected) return;
    if (selected.size > A.limit) throw Error("Too large");
    await append(await A.verify(new Uint8Array(await selected.arrayBuffer())));
  }, invalid);
  find("save").onclick = () => attempt(async () => {
    const blob = await A.pack(sessions);
    if (dialog.open) AtelierReplay.download(blob,"notebook.atelier");
  }, t("無法儲存畫冊。","Cannot save notebook."));
  find("print").onclick = () => attempt(() => printBook(sessions, zh), t("無法列印。","Cannot print."));
  draw();
}
return {mount}
}
