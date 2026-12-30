import { createHash } from "node:crypto";
import { asset, version } from "../core/files.js";
import { findArtwork, loadCanon, paletteTokens, type StudyReference } from "../cli/query.js";
import { studyPacket, type StudyPacket } from "../cli/study.js";
import { annotations, tools } from "./catalog.js";
import { object, type Params } from "./wire.js";

export const uiExtension = "io.modelcontextprotocol/ui";
export const uiMime = "text/html;profile=mcp-app";
export const uiProtocol = "2026-01-26";
export const uiWorks = "dev.bynanci.atelier/works";
export const uiStudio = "ui://atelier/studio";
const uiPalette = "ui://atelier/palette/current";
const links = new Map([
  ["atelier_query_canon", uiStudio],
  ["atelier_export_css_tokens", uiPalette],
]);
export const uiPage = {
  name: "atelier_studio_page",
  description: "Open one public study in the app by page number.",
  inputSchema: {
    type: "object", required: ["page"], additionalProperties: false,
    properties: { page: { type: "integer", minimum: 1, maximum: 48 } },
  },
  annotations,
  _meta: { ui: { visibility: ["app"] } },
};
const csp = { connectDomains: [], resourceDomains: [], frameDomains: [], baseUriDomains: [] };
export const uiMeta = { ui: { csp, permissions: {} } };
export const uiResources = [
  { uri: uiStudio, name: "Quiet Studio", mimeType: uiMime, _meta: uiMeta },
  { uri: uiPalette, name: "Current mineral palette", mimeType: uiMime, _meta: uiMeta },
];
export const uiTemplate = {
  uriTemplate: "ui://atelier/palette/{id}", name: "Mineral palette by artwork ID", mimeType: uiMime, _meta: uiMeta,
};
export const appTools = [
  ...tools.map(tool => {
    const resourceUri = links.get(tool.name);
    return resourceUri ? { ...tool, _meta: { ui: { resourceUri } } } : tool;
  }),
  uiPage,
];

export function acceptsUI(caps: Params) {
  const ui = object(caps.extensions) ? caps.extensions[uiExtension] : null;
  return object(ui) && Array.isArray(ui.mimeTypes) && ui.mimeTypes.includes(uiMime);
}

// The Studio bundle may include a Wasm renderer. MCP Apps use a dedicated
// static program that runs under script-src with no Wasm execution grant.
function appProgram() {
  try {
    return asset("mcp/ui/brush.js");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
    return asset("gallery/brush.js");
  }
}

export function uiAssets() {
  try {
    return {
      page: asset("mcp/ui/studio.html"),
      style: asset("gallery/brush.css"),
      program: appProgram(),
    };
  } catch {
    // A text-only distribution may omit the optional view.
    return null;
  }
}

// Compute the study exclusively from the local record. Cache the serialized
// packet so a response never shares mutable brush arrays with a later request.
const studies = new Map<string, string>();
export function appWork(item: StudyReference) {
  const { surface, ink, ratio } = paletteTokens(item);
  const record = findArtwork(item.id);
  let study: StudyPacket | undefined;
  if (record) {
    const key = JSON.stringify(record);
    let packet = studies.get(key);
    if (!packet) {
      packet = JSON.stringify(studyPacket(record));
      if (studies.size >= 48) studies.delete(studies.keys().next().value!);
      studies.set(key, packet);
    }
    study = JSON.parse(packet);
  }
  return {
    study, title: item.title, artist: item.artist, year: item.year, collection: item.collection,
    id: item.id, palette: item.palette, accession: item.rights.object_id, rights: item.rights.status,
    note: item.note ?? null, surface, ink, contrast: Number(ratio.toFixed(2)),
  };
}

export function appHTML(uri: string, files: NonNullable<ReturnType<typeof uiAssets>>) {
  const works = [];
  if (uri !== uiStudio && uri !== uiPalette) {
    const match = /^ui:\/\/atelier\/palette\/([a-z0-9-]+)$/.exec(uri);
    const item = match && findArtwork(match[1]);
    if (!item) return null;
    works.push(appWork(item));
  }
  const data = JSON.stringify({
    works, mode: uri === uiStudio ? "studio" : "palette",
    catalogue: loadCanon().map(entry => entry.id), appVersion: version, protocolVersion: uiProtocol,
  }).replaceAll("<", "\\u003c").replaceAll("&", "\\u0026");

  // Only the static inline script is executable. Boot data has no effect on its hash.
  const template = files.page.replace("%%BRUSH_STYLE%%", () => files.style)
    .replace("%%BRUSH_PROGRAM%%", () => files.program);
  const script = template.split("<script>")[1].split("</script>")[0];
  const digest = createHash("sha256").update(script, "utf8").digest("base64");
  return template.replace("%%SCRIPT_HASH%%", digest).replace("%%BOOT%%", () => data);
}
