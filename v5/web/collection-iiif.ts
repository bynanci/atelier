/** Opt-in click-to-load IIIF detail crop inspector on allowlisted open-access hosts. */
import type { Artwork } from "./collection-tokens.js";

export type CropSlot = HTMLElement & { cancel?: (() => void) | null };

const cropHosts: Record<string, string> = {
  "digitalarchive.npm.gov.tw": "iiifod.npm.gov.tw",
  "www.rijksmuseum.nl": "iiif.micr.io",
  "www.nga.gov": "api.nga.gov",
  "www.artic.edu": "www.artic.edu",
};

export function cropFor(item: Artwork): URL | null {
  const rights = item.rights;
  if (!rights.detail_crop_url || !rights.iiif_attribution || !rights.iiif_license) return null;
  try {
    const source = new URL(rights.source_url);
    const url = new URL(rights.detail_crop_url);
    if (
      source.protocol !== "https:" ||
      url.protocol !== "https:" ||
      url.host !== cropHosts[source.host] ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      !url.pathname.endsWith("/800,/0/default.jpg")
    )
      return null;
    return url;
  } catch {
    return null;
  }
}

export function museumTerms(item: Artwork, zh: boolean): string {
  const host = new URL(item.rights.source_url).host;
  if (host === "digitalarchive.npm.gov.tw")
    return zh
      ? "臺北故宮開放資料 · 100 萬像素版 CC0，600 萬像素版 CC BY 4.0。此處依館方標示署名，縮放不改變授權。"
      : "Taipei NPM · 1 MP downloads are CC0. 6 MP downloads require CC BY 4.0 credit. Resizing a detail preserves its source terms.";
  if (host === "www.artic.edu")
    return zh
      ? "芝加哥藝術博物館 · 每分鐘上限 60 次。只在按下時載入 800 像素版，放大不再連線。"
      : "Art Institute of Chicago · Limit 60 requests/min. Load the 800 px image once and zoom locally.";
  return "";
}

function inspectCrop(img: HTMLImageElement, item: Artwork, zh: boolean): HTMLElement {
  const figure = document.createElement("figure");
  const viewport = document.createElement("div");
  const credit = document.createElement("figcaption");
  const label = document.createElement("label");
  const zoom = document.createElement("input");
  const scale = document.createElement("output");
  figure.className = "iiif-figure";
  viewport.className = "iiif-viewport";
  viewport.setAttribute("role", "region");
  viewport.setAttribute("aria-label", zh ? "筆觸細節，放大後可捲動" : "Brushstrokes, scroll to pan after zooming");
  viewport.tabIndex = 0;
  viewport.append(img);
  zoom.type = "range";
  zoom.min = "100";
  zoom.max = "400";
  zoom.step = "25";
  zoom.value = "100";
  zoom.setAttribute("aria-label", zh ? "局部放大" : "Detail zoom");
  scale.value = "100%";
  zoom.oninput = () => {
    const x = (viewport.scrollLeft + viewport.clientWidth / 2) / img.clientWidth;
    const y = (viewport.scrollTop + viewport.clientHeight / 2) / img.clientHeight;
    img.style.width = scale.value = zoom.value + "%";
    viewport.scrollLeft = x * img.clientWidth - viewport.clientWidth / 2;
    viewport.scrollTop = y * img.clientHeight - viewport.clientHeight / 2;
  };
  label.append(zh ? "放大" : "Zoom", zoom, scale);
  credit.className = "iiif-caption";
  credit.textContent = `${item.title} · ${item.rights.object_id} · ${item.rights.iiif_attribution}`;
  figure.append(viewport, label, credit);
  return figure;
}

export function createIiifCropLoader() {
  let lastChicago = -Infinity;
  return function attachIiifCropLoader(btn: HTMLButtonElement, item: Artwork, zh: boolean) {
    const found = btn.parentElement?.querySelector<CropSlot>(".iiif-slot");
    const url = cropFor(item);
    if (!found || !url) return;
    const slot = found;
    if (slot.dataset.open === "1") {
      slot.cancel?.();
      slot.replaceChildren();
      slot.dataset.open = "0";
      btn.setAttribute("aria-expanded", "false");
      btn.textContent = btn.dataset.original ?? "";
      return;
    }
    slot.dataset.open = "1";
    btn.dataset.original = btn.textContent ?? "";
    btn.textContent = zh ? "收起筆觸細節" : "Hide detail";
    btn.setAttribute("aria-expanded", "true");
    function fallback(rateLimited = false) {
      const message = document.createElement("div");
      message.className = "iiif-fallback";
      message.textContent = rateLimited
        ? (zh ? "請稍候再試，或直接查看館藏。" : "Please wait before retrying or open the record.")
        : (zh ? "目前離線或館方未允許跨站載入。" : "Offline or cross-origin access unavailable.");
      const link = document.createElement("a");
      link.href = item.rights.source_url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.referrerPolicy = "no-referrer";
      link.textContent = zh ? "查看原館藏 ↗" : "Museum record ↗";
      message.append(" ", link);
      slot.replaceChildren(message);
    }
    if (navigator.onLine === false) return fallback();
    if (url.host === "www.artic.edu") {
      // One anonymous image GET. AIC-User-Agent is set by check_links.py.
      // HTML image elements cannot set it. A scripted header would preflight.
      if (performance.now() - lastChicago < 1000) return fallback(true);
      lastChicago = performance.now();
    }
    slot.textContent = zh ? "正在載入筆觸細節…" : "Loading brushstrokes…";
    const img = document.createElement("img");
    img.crossOrigin = "anonymous";
    img.referrerPolicy = "no-referrer";
    img.decoding = "async";
    img.alt = item.rights.detail_crop_alt || item.title;
    const timer = setTimeout(() => finish(false), 8000);
    slot.cancel = () => {
      clearTimeout(timer);
      img.onload = img.onerror = null;
      img.removeAttribute("src");
      slot.cancel = null;
    };
    function finish(ok: boolean) {
      clearTimeout(timer);
      img.onload = img.onerror = null;
      if (!slot.isConnected || !slot.cancel) return;
      if (!ok || !img.naturalWidth) {
        slot.cancel();
        return fallback();
      }
      slot.replaceChildren(inspectCrop(img, item, zh));
    }
    img.onload = () => finish(true);
    img.onerror = () => finish(false);
    img.src = url.href;
  };
}
