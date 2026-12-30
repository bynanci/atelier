import {
  type Artwork, type StudyReference, compatibilities, descriptionError, emotions, findArtwork,
  findResonance, formatCSS, formatCitation, formatDTCG, formatMarkdown, formatResonance, getFormats,
  hardLimit, languages, loadCanon, matchesSearch, noResults, pickBalanced, regions, validDescription,
} from "../cli/query.js";
import { buildProcessProvenance, formatTactileCSS, profileJSON } from "../cli/study.js";
import { reference } from "../core/files.js";
import { appWork, uiWorks } from "./apps.js";
import { resourceFiles, serverInfo, tokenFormats, tools } from "./catalog.js";
import { integer, type Params, repr } from "./wire.js";

export const serverMeta = () => ({ "io.modelcontextprotocol/serverInfo": { ...serverInfo } });

function textResult(text: string, works?: StudyReference[], isError = false) {
  return {
    resultType: "complete",
    content: [{ type: "text", text }],
    _meta: { ...serverMeta(), ...(works ? { [uiWorks]: works.slice(0, hardLimit).map(appWork) } : {}) },
    ...(isError ? { isError } : {}),
  };
}
const fail = (text: string) => textResult(text, undefined, true);
const member = (value: unknown, choices: string[]): value is string =>
  typeof value === "string" && choices.includes(value);
const invalid = (key: string, value: unknown, choices: string[]) =>
  fail(`Invalid ${key}: ${repr(value)} (must be one of ${choices.join(", ")}).`);

function pairings(emotion?: string) {
  const full = reference("curatorial-pairings.md");
  if (!emotion) return full;
  const section = full.split("\n## ").slice(1).find(s => s.split("\n", 1)[0].includes(`\`${emotion}\``));
  return section ? "## " + section.trim() : null;
}

function query(args: Params, ui: boolean) {
  const { limit = 2, lang = "both", emotion, region, search, description } = args;
  if (!integer(limit) || limit < 1) return fail("limit must be an integer >= 1.");
  if (!member(lang, languages)) return invalid("lang", lang, languages);
  if (emotion !== undefined && !member(emotion, emotions)) return fail(`Invalid emotion_group: ${repr(emotion)}`);
  if (region !== undefined && !member(region, regions)) return fail(`Invalid region: ${repr(region)}`);
  if (search !== undefined && typeof search !== "string") return fail("search must be a string.");

  const filtered = loadCanon().filter(item =>
    (!emotion || item.emotion_group === emotion) && (!region || item.region === region) &&
    (!search?.trim() || matchesSearch(item, search)));
  if (description !== undefined) {
    if (!validDescription(description)) return fail(descriptionError);
    const match = findResonance(filtered, description);
    return textResult(formatResonance(match, lang), ui ? (match ? [match] : []) : undefined);
  }
  if (!filtered.length) return fail(noResults);
  const capped = limit > hardLimit ? hardLimit : Number(limit);
  const note = limit > hardLimit ? `<!-- Note: limit capped from ${limit} to ${hardLimit} (Atelier 1-3 rule) -->\n\n` : "";
  const selected = region ? filtered.slice(0, capped) : pickBalanced(filtered, capped);
  return textResult(note + formatMarkdown(selected, lang), ui ? selected : undefined);
}

function tokenText(item: Artwork, format: string, compat = "2025.10") {
  switch (format) {
    case "dtcg": return formatDTCG([item], compat);
    case "tactile-css": return formatTactileCSS(item);
    case "tactile-json": return profileJSON(item);
    case "process-provenance": return JSON.stringify(buildProcessProvenance(item), null, 2);
    default: return formatCSS([item], format === "tailwind");
  }
}

export function callTool(tool: typeof tools[number], args: Params, ui: boolean) {
  const allowed = Object.keys(tool.inputSchema.properties).sort();
  const unknown = Object.keys(args).filter(key => !allowed.includes(key)).sort();
  if (unknown.length) {
    return fail(`Unknown argument(s) for ${tool.name}: ${unknown.join(", ")}. Allowed: ${allowed.join(", ")}.`);
  }
  if (tool.name === "atelier_query_canon") return query(args, ui);
  if (tool.name === "atelier_list_pairings") {
    const { emotion } = args;
    if (emotion !== undefined && !member(emotion, emotions)) return fail(`Invalid emotion_group: ${repr(emotion)}`);
    const section = pairings(emotion);
    return section ? textResult(section) : fail(`No pairings section found for emotion_group=${repr(emotion)}.`);
  }
  const { id, lang = "both", dtcg_compat: compat = "2025.10" } = args;
  if (typeof id !== "string" || !id.trim()) return fail("Required string argument 'id' is missing.");
  const get = tool.name === "atelier_get_artwork";
  const { format = get ? "markdown" : "css" } = args;
  const choices = get ? getFormats : tokenFormats;
  if (!member(format, choices)) return invalid("format", format, choices);
  if (!member(lang, languages)) return invalid("lang", lang, languages);
  if (!member(compat, compatibilities)) return invalid("dtcg_compat", compat, compatibilities);
  if (compat !== "2025.10" && format !== "dtcg") {
    return fail("Argument 'dtcg_compat' can only be set to 'hex' when format='dtcg'.");
  }
  const item = findArtwork(id);
  if (!item) return fail(`Unknown artwork id: ${repr(id)}`);
  if (!get) return textResult(tokenText(item, format, compat), ui ? [item] : undefined);
  if (format === "json") return textResult(JSON.stringify(item, null, 2));
  return textResult(format === "citation" ? formatCitation(item) : formatMarkdown([item], lang));
}

// User-controlled parts select IDs and emotion groups only. No URI becomes a path.
export function readResource(uri: string) {
  if (Object.hasOwn(resourceFiles, uri)) {
    try {
      return { text: reference(resourceFiles[uri]), mimeType: "text/markdown" };
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw e;
    }
  }
  const emotion = /^atelier:\/\/pairings\/([a-z_]+)$/.exec(uri)?.[1];
  if (emotion && emotions.includes(emotion)) {
    const text = pairings(emotion);
    return text ? { text, mimeType: "text/markdown" } : null;
  }
  const match = /^atelier:\/\/artwork\/([a-z0-9-]+)(?:\/(tokens\.css|tokens\.dtcg\.json|tactility\.json))?$/.exec(uri);
  const item = match && findArtwork(match[1]);
  if (!match || !item) return null;
  switch (match[2]) {
    case "tokens.css": return { text: tokenText(item, "css"), mimeType: "text/css" };
    case "tokens.dtcg.json": return { text: tokenText(item, "dtcg"), mimeType: "application/design-tokens+json" };
    case "tactility.json": return { text: tokenText(item, "tactile-json"), mimeType: "application/json" };
    default: return { text: JSON.stringify(item, null, 2), mimeType: "application/json" };
  }
}
