/** Bilingual canon queries and deterministic Mode B token exports. */

import { canon, reference } from "../core/files.js";
import { channels, round, srgbLinearMix } from "./physics.js";
import { reader } from "../core/resonance.js";
import gesture from "../web/gesture.js";

const { parseArgs } = process.getBuiltinModule?.("util") ?? await import("node:util");
const reading = reader(gesture);

export const emotions = [
  "stillness_ma", "spaciousness_sanctuary", "solitude_distance",
  "vulnerability_dignity", "transience_tenderness", "awe_tension",
];
export const regions = ["east_asian", "western"];
export const languages = ["zh", "en", "both"];
export const getFormats = ["markdown", "json", "citation"];
export const compatibilities = ["2025.10", "hex"];
export const hardLimit = 3;
export const maxDescription = 4096;
export const noResults = "No matching artworks found in references/canon.json.";

interface RecordText {
  historical_moment: string;
  artist_thinking: { core_philosophy: string; primary_voice_or_text: string; lived_context_and_habit: string };
  physical_medium: { medium_preset?: string; support: string; pigment_and_binder: string; tactile_signature: string };
  anti_slop_note: string;
  vts_entry_question: string;
  emotional_tensions: string[];
  visual_grammar: {
    light_and_atmosphere: string;
    brushwork_and_edge: string;
    space_and_composition: string;
    color_restraint: string;
  };
}

export interface StudyReference {
  id: string;
  title: string;
  artist: string;
  artist_years: string;
  year: string;
  collection: string;
  rights: {
    status: string;
    object_id: string;
    source_url: string;
    iiif_manifest?: string;
    detail_crop_url?: string;
  };
  palette: { hex: string; name: string }[];
  region: string;
  emotion_group: string;
  note?: { zh: string; en: string };
}

export interface Artwork extends StudyReference, RecordText {
  tradition: string;
  physical_medium: RecordText["physical_medium"] & { medium_preset: string };
  en: RecordText;
}

// MCP runs many queries per process. Cache only the shipped public data.
// Never retain user descriptions, hit sets or output.
let works: Artwork[] | undefined;
type Note = { zh: string; en: string; cues: string[] };
let resonanceNotes: {
  works: Record<string, Note>;
  groups: Record<string, { anchor: string; cues: string[] }>;
} | undefined;
export const loadCanon = (): Artwork[] => works ??= canon();
export const findArtwork = (id: string) => loadCanon().find(item => item.id === id);

function fields(data: RecordText) {
  return [
    data.historical_moment,
    ...Object.values(data.artist_thinking),
    ...Object.values(data.physical_medium),
    data.anti_slop_note, data.vts_entry_question,
    ...data.emotional_tensions, ...Object.values(data.visual_grammar),
  ];
}

export function matchesSearch(item: Artwork, keyword: string) {
  return [
    item.id, item.title, item.artist, item.tradition, item.collection,
    ...fields(item), ...item.palette.map(s => s.name), ...fields(item.en),
  ].join(" ").toLowerCase().includes(keyword.toLowerCase());
}

export function pickBalanced(matches: Artwork[], limit: number) {
  const groups = regions.map(region => matches.filter(item => item.region === region));
  const selected: Artwork[] = [];
  for (let i = 0; i < limit && i < matches.length; ++i) {
    for (const group of groups) {
      if (selected.length < limit && group[i]) selected.push(group[i]);
    }
  }
  return selected;
}

export function validDescription(input: unknown): input is string {
  // Count Unicode code points, including astral characters, as in the catalogue CLI.
  return typeof input === "string" && input.length <= 2 * maxDescription &&
    input.trim().length > 0 && [...input].length <= maxDescription;
}
export const descriptionError = `description must contain 1–${maxDescription} characters and cannot be blank.`;

export function findResonance(matches: Artwork[], description: string): StudyReference | null {
  if (!validDescription(description)) throw new Error(descriptionError);
  const notes = resonanceNotes ??= JSON.parse(reference("emotions/resonances.json"));
  const hit = reading.reference<Artwork, Note>(description, matches, notes);
  if (!hit) return null;
  // Project only public catalogue data. A description is never included in the result.
  const { id, title, artist, artist_years, year, collection, rights, palette, region, emotion_group } = hit.work;
  const { zh, en } = hit.note;
  return { id, title, artist, artist_years, year, collection, rights, palette, region, emotion_group, note: { zh, en } };
}

export function formatCitation(item: StudyReference) {
  const { artist, artist_years, title, year, collection, rights } = item;
  const accession = rights.object_id ? ` (${rights.object_id})` : "";
  return `**${artist} (${artist_years})**, *${title}* (${year}). ${collection}${accession}. ${rights.status}. Source: ${rights.source_url}`;
}

export function formatResonance(item: StudyReference | null, lang: string) {
  const note = item?.note ?? {
    zh: "暫不引畫。把原話裡的間隔、重複和斷點直接留在紙上。",
    en: "No close reference. Keep the gaps, repetitions and breaks of the original on the page.",
  };
  const parts = [];
  if (lang !== "en") parts.push(note.zh);
  if (lang !== "zh") parts.push(note.en);
  if (item) parts.push(formatCitation(item));
  return parts.join("\n\n");
}

function renderBlock(data: RecordText, heading?: string) {
  const { artist_thinking: at, physical_medium: pm, visual_grammar: vg } = data;
  const preset = pm.medium_preset ? ` (\`${pm.medium_preset}\`)` : "";
  return [
    ...(heading ? [`#### ${heading}`] : []),
    `- **Historical Moment**: ${data.historical_moment}`,
    "- **Artist Thinking & Studio Practice**:",
    `  - Core Philosophy: ${at.core_philosophy}`,
    `  - Primary Voice / Text: ${at.primary_voice_or_text}`,
    `  - Lived Context & Habit: ${at.lived_context_and_habit}`,
    `- **Physical Medium & Hand-Painted Tactility${preset}**:`,
    `  - Support: ${pm.support}`,
    `  - Pigment & Binder: ${pm.pigment_and_binder}`,
    `  - Tactile Signature: ${pm.tactile_signature}`,
    `- **Emotional Tensions**: ${data.emotional_tensions.join(" / ")}`,
    "- **Visual Grammar**:",
    `  - Light & Atmosphere: ${vg.light_and_atmosphere}`,
    `  - Brushwork & Edge: ${vg.brushwork_and_edge}`,
    `  - Space & Composition: ${vg.space_and_composition}`,
    `  - Color Restraint: ${vg.color_restraint}`,
    `- **Anti-Slop Note**: ${data.anti_slop_note}`,
    `- **VTS Entry Question**: ${data.vts_entry_question}`,
  ];
}

export function formatMarkdown(items: Artwork[], lang: string) {
  return items.map(item => [
    `### ${item.title} — ${item.artist} (${item.artist_years})`,
    `- **ID / Year / Region**: \`${item.id}\` · ${item.year} · \`${item.region}\` · \`${item.emotion_group}\``,
    ...lang === "en" ? [] : renderBlock(item, lang === "both" ? "繁體中文 (zh-TW)" : undefined),
    ...lang === "zh" ? [] : renderBlock(item.en, lang === "both" ? "English (en)" : undefined),
    `- **Mineral Palette**: ${item.palette.map(s => `${s.name} \`${s.hex}\``).join(", ")}`,
    `- **Credit Line**: ${formatCitation(item)}`,
  ].join("\n")).join("\n\n---\n\n");
}

function linearRGB(hex: string, threshold: number) {
  return channels(hex).map(value => {
    const c = value / 255;
    return c <= threshold ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
}

function luminance(hex: string) {
  const [r, g, b] = linearRGB(hex, 0.03928);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

// IEC 61966-2-1 to OKLab, then OKLCH. Achromatic colors have no hue.
function oklch(hex: string): [number, number, number | null] {
  const [r, g, b] = linearRGB(hex, 0.04045);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = round(Math.max(0, Math.min(1, 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s)), 4);
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const labB = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const C = Math.hypot(a, labB);
  if (C < 1e-6) return [L, 0, null];
  const h = round((Math.atan2(labB, a) * 180 / Math.PI + 360) % 360, 2);
  return [L, round(C, 4), h % 360];
}

function cssColor(hex: string) {
  const [l, c, h] = oklch(hex);
  return `oklch(${l.toFixed(4)} ${c.toFixed(4)} ${(h ?? 0).toFixed(2)})`;
}

function apcaY(hex: string) {
  const [r, g, b] = channels(hex).map(value => (value / 255) ** 2.4);
  const y = 0.2126729 * r + 0.7151522 * g + 0.072175 * b;
  return y < 0.022 ? y + (0.022 - y) ** 1.414 : y;
}

// APCA-W3 0.0.98G-4g is informational. WCAG 2.1 AA is the normative gate.
function apca(text: string, background: string) {
  const yt = apcaY(text), yb = apcaY(background);
  let lc = 0;
  if (Math.abs(yb - yt) >= 0.0005) {
    if (yb > yt) {
      const sapc = (yb ** 0.56 - yt ** 0.57) * 1.14;
      if (sapc >= 0.1) lc = round((sapc - 0.027) * 100, 2);
    } else {
      const sapc = (yb ** 0.65 - yt ** 0.62) * 1.14;
      if (sapc <= -0.1) lc = round((sapc + 0.027) * 100, 2);
    }
  }
  const abs = round(Math.abs(lc), 1);
  const band = abs >= 90 ? "fluent body text" : abs >= 75 ? "body text" :
    abs >= 60 ? "large/content text" : abs >= 45 ? "headings/UI only" : "decorative/non-text";
  return { lc, abs, band, signed: (lc < 0 ? "-" : "+") + abs.toFixed(1) };
}


function contrast(a: string, b: string) {
  const la = luminance(a), lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

function ensureContrast(surface: string, ink: string) {
  if (contrast(surface, ink) >= 4.5) return ink;
  const target = luminance(surface) >= 0.25 ? "#1C1B19" : "#F2EFE8";
  for (let i = 1; i <= 20; ++i) {
    const candidate = srgbLinearMix(ink, target, i / 20);
    if (contrast(surface, candidate) >= 4.5) return candidate;
  }
  return target;
}

export function paletteTokens(item: StudyReference) {
  const colors = item.palette.map(s => s.hex).sort((a, b) => luminance(b) - luminance(a));
  const dark = luminance(colors[0]) < 0.25 || !colors[1] || luminance(colors[1]) < 0.16;
  const last = colors[colors.length - 1], penultimate = colors[colors.length - 2];
  const surface = dark ? last : colors[0];
  const muted = (dark ? penultimate : colors[1]) ?? surface;
  const accent = dark ? colors[0] : colors.length > 2 ? penultimate : muted;
  const ink = ensureContrast(surface, dark ? "#EAE5DA" : last);
  const hairline = srgbLinearMix(ink, surface, dark ? 0.78 : 0.80);
  const ratio = contrast(surface, ink);
  return {
    surface, muted, accent, ink, hairline, dark, ratio,
    tier: ratio >= 7 ? "WCAG AAA" : "WCAG AA",
    inkLc: apca(ink, surface), accentLc: apca(accent, surface),
  };
}

const roles = ["surface", "muted", "accent", "ink", "hairline"] as const;
const section = "clamp(4rem, 9vw, 7rem)";
const gutter = "clamp(1.5rem, 4vw, 3.5rem)";

export function formatCSS(items: StudyReference[], tailwind = false) {
  return items.map(item => {
    const t = paletteTokens(item);
    const { inkLc: ink, accentLc: accent } = t;
    const mode = tailwind ? "Tailwind v4 @theme" : "Mode B tokens";
    const prefix = tailwind && items.length > 1 ? `atelier-${item.id}` : "atelier";
    const spacing = tailwind ? "spacing-" + prefix : prefix;
    const lines = [
      `/* atelier ${mode} — ${item.artist} (${item.artist_years}), ${item.title} (${item.year}) */`,
      `/* Collection: ${item.collection} | ${item.rights.source_url} */`,
      t.dark ? "/* Dark chiaroscuro/nocturne mineral ground (no neon/SaaS gradients) */"
        : "/* Matte mineral light ground (no glaring #FFFFFF / SaaS gradients) */",
      `/* Verified surface/ink contrast: ${t.ratio.toFixed(2)}:1 (${t.tier}) ` +
        `| APCA ink Lc ${ink.signed} (|Lc| ${ink.abs.toFixed(1)}, ${ink.band}), ` +
        `accent Lc ${accent.signed} (${accent.band}) [informational] */`,
      tailwind ? "@theme {" : ":root {",
      ...item.palette.map(s => `  /* ${s.name}: ${s.hex} (${cssColor(s.hex)}) */`),
      ...roles.map(role => tailwind
        ? `  --color-${prefix}-${role}: ${cssColor(t[role])}; /* ${t[role]} */`
        : `  --${prefix}-${role}: ${t[role]}; /* ${cssColor(t[role])} */`),
      `  --${spacing}-ma-section: ${section};`,
      `  --${spacing}-ma-gutter: ${gutter};`,
      "}",
    ];
    if (tailwind) lines.push(
      "", "@supports not (color: oklch(0 0 0)) {", "  :root {",
      ...roles.map(role => `    --color-${prefix}-${role}: ${t[role]};`),
      "  }", "}",
    );
    return lines.join("\n");
  }).join("\n\n");
}

const extensions = (data: object) => ({ "dev.bynanci.atelier": data });

// Use rawJSON when available to preserve the .0 suffix of integral DTCG color components.
class DecimalFallback {
  constructor(private readonly value: number) {}
  toJSON() { return `__ATELIER_DTCG_DECIMAL_${this.value.toFixed(1)}__`; }
}

function decimal(value: number) {
  if (!Number.isInteger(value)) return value;
  const rawJSON = (JSON as JSON & { rawJSON?: (token: string) => unknown }).rawJSON;
  return rawJSON ? rawJSON(value.toFixed(1)) : new DecimalFallback(value);
}

export function formatDTCG(items: StudyReference[], compat = "2025.10") {
  const metadata = {
    spec: compat === "hex" ? "dtcg-compat-hex" : "dtcg-2025.10",
    mediaType: "application/design-tokens+json", compat,
  };
  function color(hex: string, $description: string) {
    const components = oklch(hex).map(value => value == null ? "none" : decimal(value));
    const space = { colorSpace: "oklch", components };
    return {
      $type: "color", $value: compat === "hex" ? hex : { ...space, hex: hex.toLowerCase() }, $description,
      ...(compat === "hex" ? { $extensions: extensions({ oklch: space, css: cssColor(hex) }) } : {}),
    };
  }
  const dimension = (value: number, fluid: string, label: string) => ({
    $type: "dimension", $value: compat === "hex" ? `${value}rem` : { value, unit: "rem" },
    $description: `Minimum ${label} (fluid: ${fluid})`,
    $extensions: extensions({ fluid }),
  });
  function tokens(item: StudyReference) {
    const { id, artist, title, year, region, emotion_group, collection, rights } = item;
    const t = paletteTokens(item);
    const { inkLc: ink, accentLc: accent } = t;
    const contrast = {
      wcag_ratio: decimal(round(t.ratio, 2)), wcag_tier: t.tier,
      apca_ink_lc: decimal(round(ink.lc, 1)), apca_ink_abs_lc: decimal(ink.abs), apca_ink_band: ink.band,
      apca_accent_lc: decimal(round(accent.lc, 1)), apca_accent_abs_lc: decimal(accent.abs),
      apca_accent_band: accent.band, apca_polarity: ink.lc < 0 ? "WoB" : "BoW",
      normative: "WCAG 2.1 AA (>= 4.5:1); APCA-W3 0.0.98G-4g Lc is informational",
    };
    return {
      $description: `Atelier Mode B tokens — ${artist} (${item.artist_years}), ${title} (${year}). ` +
        `${collection}. ${rights.status} (${rights.source_url})`,
      $extensions: extensions({
        ...metadata, id, artist, title, year, region, emotion_group, collection,
        rights_status: rights.status, source_url: rights.source_url, ground: t.dark ? "dark" : "light", contrast,
        iiif_manifest: rights.iiif_manifest || undefined, detail_crop_url: rights.detail_crop_url || undefined,
      }),
      color: {
        $type: "color",
        atelier: {
          surface: color(t.surface, "Primary matte mineral ground"),
          muted: color(t.muted, "Secondary quiet mineral surface"),
          accent: color(t.accent, "Restrained focal mineral accent"),
          ink: color(t.ink, `Verified primary ink (${t.ratio.toFixed(2)}:1 ${t.tier}, APCA Lc ${ink.signed} / ${ink.band})`),
          hairline: color(t.hairline, "Quiet 1px structural divider"),
        },
        palette: Object.fromEntries(item.palette.map((s, i) => [`swatch-${i + 1}`, color(s.hex, `Mineral swatch: ${s.name}`)])),
      },
      spacing: {
        atelier: {
          "ma-section": dimension(4, section, "breathing space between sections"),
          "ma-gutter": dimension(1.5, gutter, "horizontal gutter"),
        },
      },
    };
  }
  const payload = items.length === 1 ? tokens(items[0]) : {
    $description: "Atelier Mode B multi-artwork W3C DTCG 2025.10 token bundle",
    $extensions: extensions({ ...metadata, count: items.length }),
    artworks: Object.fromEntries(items.map(item => [item.id, tokens(item)])),
  };
  const output = JSON.stringify(payload, null, 2);
  return typeof (JSON as JSON & { rawJSON?: unknown }).rawJSON === "function"
    ? output
    : output.replace(/"__ATELIER_DTCG_DECIMAL_(-?\d+\.\d)__"/g, "$1");
}

const formats = [...getFormats, "css", "dtcg", "tailwind"];
const help = `Filter Atelier's public-domain canon (one to three works).

  --describe TEXT       One optional artist note for a free description. Use - for stdin.
  --emotion GROUP       ${emotions.join(", ")}
  --region REGION       ${regions.join(", ")}
  --id ID               Exact artwork ID
  --search TERM         Case-insensitive bilingual search across canon fields
  --lang LANGUAGE       ${languages.join(", ")} (default zh)
  --limit INTEGER       Maximum artworks (default 2, capped at 3)
  --no-balance          Disable East Asian / Western interleaving
  --format FORMAT       ${formats.join(", ")} (default markdown)
  --dtcg-compat FORMAT  DTCG 2025.10 (default) or hex for Style Dictionary v4
  -h, --help            Show this help`;

function argumentsForQuery(args: string[]) {
  const string = { type: "string" } as const;
  // parseArgs interprets a negative number as a new flag unless it is bound
  // with "=". Pass it to the same integer validator as positive limits.
  const argv: string[] = [];
  for (const arg of args) {
    if (argv.at(-1) === "--limit" && /^-\d/.test(arg)) argv[argv.length - 1] += "=" + arg;
    else argv.push(arg);
  }
  const { values } = parseArgs({
    args: argv,
    options: {
      describe: string, emotion: string, region: string, id: string, search: string, limit: string,
      lang: { ...string, default: "zh" }, format: { ...string, default: "markdown" },
      "dtcg-compat": { ...string, default: "2025.10" }, "no-balance": { type: "boolean" },
    },
  });
  for (const [name, choices] of Object.entries({ emotion: emotions, region: regions, lang: languages,
    format: formats, "dtcg-compat": compatibilities })) {
    const value = values[name as keyof typeof values];
    if (typeof value === "string" && !choices.includes(value)) {
      throw new Error(`argument --${name}: invalid choice: '${value}' (choose from ${choices.join(", ")})`);
    }
  }
  if (values["dtcg-compat"] !== "2025.10" && values.format !== "dtcg") {
    throw new Error("--dtcg-compat can only be used with --format dtcg.");
  }
  const integer = values.limit?.trim() ?? "2";
  if (!/^[+-]?\d(?:_?\d)*$/.test(integer) || integer.replace(/\D/g, "").length > 4300) {
    throw new Error(`argument --limit: invalid int value: '${integer}'`);
  }
  const raw = BigInt(integer.replaceAll("_", ""));
  if (raw < 1) throw new Error("--limit must be >= 1.");
  if (raw > hardLimit) console.error(`Note: capping --limit from ${raw} to ${hardLimit} to honor Atelier's 1-3 artwork rule.`);
  return { ...values, limit: raw > hardLimit ? hardLimit : Number(raw) };
}

async function readDescription() {
  let text = "";
  process.stdin.setEncoding("utf8");
  for await (const chunk of process.stdin) {
    text += chunk;
    if (text.length > maxDescription && [...text].length > maxDescription) break;
  }
  return text;
}

export async function main(args: string[]): Promise<number> {
  if (args.includes("-h") || args.includes("--help")) {
    console.log(help);
    return 0;
  }
  let options: ReturnType<typeof argumentsForQuery>;
  try {
    options = argumentsForQuery(args);
  } catch (error) {
    console.error("ERROR:", error instanceof Error ? error.message : String(error));
    return 2;
  }
  const { describe, id, emotion, region, search, lang, format, limit } = options;
  const filtered = loadCanon().filter(item =>
    (!id || item.id === id) && (!emotion || item.emotion_group === emotion) &&
    (!region || item.region === region) && (!search || matchesSearch(item, search)));
  let selected: StudyReference[];
  if (describe !== undefined) {
    const input = describe === "-" ? await readDescription() : describe;
    if (!validDescription(input)) {
      console.error("ERROR:", descriptionError);
      return 2;
    }
    const choice = findResonance(filtered, input);
    if (format === "markdown") {
      console.log(formatResonance(choice, lang));
      return 0;
    }
    if (!choice && format !== "json") {
      console.error(formatResonance(null, lang));
      return 1;
    }
    selected = choice ? [choice] : [];
  } else {
    if (!filtered.length) {
      console.error(noResults);
      return 1;
    }
    const matches = options["no-balance"] || region || id ? filtered.slice(0, limit) : pickBalanced(filtered, limit);
    if (format === "markdown") {
      console.log(formatMarkdown(matches, lang));
      return 0;
    }
    selected = matches;
  }
  switch (format) {
    case "json": console.log(JSON.stringify(selected, null, 2)); break;
    case "citation": console.log(selected.map(formatCitation).join("\n")); break;
    case "dtcg": console.log(formatDTCG(selected, options["dtcg-compat"])); break;
    default: console.log(formatCSS(selected, format === "tailwind"));
  }
  return 0;
}
