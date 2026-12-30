/** Statically declared public surface, shared by stdio and MCPB metadata. */
import { compatibilities, emotions, getFormats, hardLimit, languages, maxDescription, regions } from "../cli/query.js";
import { version } from "../core/files.js";

export const modernVersions = ["2026-07-28"];

export const legacyVersions = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];

export const serverInfo = { name: "atelier-canon", version };

export const instructions = "Atelier read-only public-domain art history canon (48 East Asian & Western masters, exact 4+4 per emotion group, all enriched with bilingual artist thinking & physical media). Filter 99% backstage and surface at most 1-3 artworks per turn; sketch directly without follow-up questions, avoid 1st- and 2nd-order AI slop and smooth photographic CGI, honor No-Beautification and full museum credit lines. Read curatorial documents via atelier:// resources, launch workflows via prompts, or call the 4 lean read-only tools directly in Tools-only clients.";

export const tokenFormats = ["css", "dtcg", "tailwind", "tactile-css", "tactile-json", "process-provenance"];

export const annotations = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

export const tools = [
  {
    name: "atelier_query_canon",
    title: "Query Atelier Canon",
    description: "Filter Atelier's 48-master public-domain canon with East/West interleaving (searches titles, philosophies, treatises, physical media, and visual grammar). Use description for a single optional studio note. General queries return at most three works.",
    annotations,
    inputSchema: {
      type: "object",
      properties: {
        description: {
          type: "string",
          minLength: 1,
          maxLength: maxDescription,
          description: "Free, even illogical fragments. Return one optional artist note without any questions. Overrides limit.",
        },
        emotion: { type: "string", enum: emotions },
        region: { type: "string", enum: regions },
        search: { type: "string", description: "Case-insensitive bilingual search term." },
        lang: { type: "string", enum: languages, default: "both" },
        limit: { type: "integer", minimum: 1, maximum: hardLimit, default: 2 },
      },
      additionalProperties: false,
    },
  },
  {
    name: "atelier_get_artwork",
    title: "Get Atelier Artwork",
    description: "Retrieve full metadata, artist thinking, physical medium, visual grammar, or museum citation for one artwork by exact ID.",
    annotations,
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Exact canon artwork ID." },
        lang: { type: "string", enum: languages, default: "both" },
        format: { type: "string", enum: getFormats, default: "markdown" },
      },
      required: ["id"],
      additionalProperties: false,
    },
  },
  {
    name: "atelier_export_css_tokens",
    title: "Export Atelier Design & Tactility Tokens",
    description: "Export luminance-sorted mineral palette tokens from an artwork as CSS custom properties (WCAG AA + APCA Lc), W3C DTCG 2025.10 OKLCH JSON (or Style Dictionary v4 hex compat), Tailwind CSS v4 @theme, or physical painting tactility tokens (tactile-css / tactile-json with 10-band spectral Kubelka-Munk mixes and paper/impasto parameters).",
    annotations,
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Exact canon artwork ID." },
        format: {
          type: "string",
          enum: tokenFormats,
          default: "css",
          description: "Token output format: css (default), dtcg, tailwind, tactile-css, or tactile-json.",
        },
        dtcg_compat: {
          type: "string",
          enum: compatibilities,
          default: "2025.10",
          description: "DTCG color/dimension encoding (only for format='dtcg'): '2025.10' or 'hex'.",
        },
      },
      required: ["id"],
      additionalProperties: false,
    },
  },
  {
    name: "atelier_list_pairings",
    title: "List Atelier Diptych Pairings",
    description: "List curated quiet East-West diptych pairings, optionally filtered by emotion_group.",
    annotations,
    inputSchema: {
      type: "object",
      properties: { emotion: { type: "string", enum: emotions } },
      additionalProperties: false,
    },
  },
];

export const resources = [
  {
    uri: "atelier://canon/index",
    name: "canon-index",
    title: "Atelier Canon Index (48 Masters)",
    description: "Fast-scan index of all 48 public-domain East Asian and Western masters (4+4 per emotion group).",
    mimeType: "text/markdown",
  },
  {
    uri: "atelier://canon/thinking",
    name: "canon-thinking",
    title: "Artist Thinking & Intellectual Lineages (48 Masters)",
    description: "Eight cross-cultural lineages covering core philosophies, primary treatises/letters, and studio habits across all 48 masters.",
    mimeType: "text/markdown",
  },
  {
    uri: "atelier://canon/pairings",
    name: "canon-pairings",
    title: "Curatorial East-West Diptych Pairings",
    description: "Sixteen quiet East-West diptych pairings across all 6 emotion groups.",
    mimeType: "text/markdown",
  },
  {
    uri: "atelier://canon/emotions",
    name: "canon-emotions",
    title: "Spoken Emotional Tensions Map",
    description: "Bilingual mapping of spoken everyday emotional tensions to canon artworks.",
    mimeType: "text/markdown",
  },
  {
    uri: "atelier://techniques/tactility",
    name: "techniques-tactility",
    title: "Physical Media, Hand-Painted Tactility & Procedural Algorithms",
    description: "Anti-photorealism painting methodology, 9 physical medium presets, and 5 procedural algorithms (spectral Kubelka-Munk, capillary ink, feibai, impasto relief, Kuwahara).",
    mimeType: "text/markdown",
  },
  {
    uri: "atelier://doctrine/anti-slop",
    name: "doctrine-anti-slop",
    title: "Anti-AI-Slop Doctrine (1st & 2nd Order)",
    description: "Guardrails against 1st-order keyword soup, 2nd-order AI slop, photorealistic over-polish, and the Pretty Picture Trap.",
    mimeType: "text/markdown",
  },
  {
    uri: "atelier://rights/citations",
    name: "rights-citations",
    title: "Public Domain & Moral Rights Citations Guide",
    description: "Default-deny public-domain cutoffs, Taiwan moral rights (Art. 18 & 43), and museum credit formats.",
    mimeType: "text/markdown",
  },
];

export const resourceFiles: Record<string, string> = {
  "atelier://canon/index": "canon-index.md",
  "atelier://canon/thinking": "artists-and-thinking.md",
  "atelier://canon/pairings": "curatorial-pairings.md",
  "atelier://canon/emotions": "emotions/emotion-tensions.md",
  "atelier://techniques/tactility": "techniques/physical-media-and-tactility.md",
  "atelier://doctrine/anti-slop": "anti-slop-doctrine.md",
  "atelier://rights/citations": "rights-and-citations.md",
};

export const resourceTemplates = [
  {
    uriTemplate: "atelier://artwork/{id}",
    name: "artwork-json",
    title: "Canon Artwork Metadata (JSON)",
    description: "Structured bilingual metadata, artist thinking, physical medium, visual grammar, mineral palette, and museum provenance for one artwork ID.",
    mimeType: "application/json",
  },
  {
    uriTemplate: "atelier://artwork/{id}/tokens.css",
    name: "artwork-css-tokens",
    title: "Canon Artwork Mode B CSS Tokens",
    description: "Luminance-sorted WCAG AA/AAA :root CSS custom properties derived from one artwork's mineral palette.",
    mimeType: "text/css",
  },
  {
    uriTemplate: "atelier://artwork/{id}/tokens.dtcg.json",
    name: "artwork-dtcg-tokens",
    title: "Canon Artwork W3C DTCG 2025.10 Tokens",
    description: "W3C Design Tokens 2025.10 OKLCH + hex fallback JSON (application/design-tokens+json) with WCAG/APCA contrast metadata.",
    mimeType: "application/design-tokens+json",
  },
  {
    uriTemplate: "atelier://artwork/{id}/tactility.json",
    name: "artwork-tactility-json",
    title: "Canon Artwork Physical Media & Procedural Tactility Profile",
    description: "Physical medium preset, 10-band spectral Kubelka-Munk pigment mixes, and capillary/feibai/impasto algorithm parameters for one artwork ID.",
    mimeType: "application/json",
  },
  {
    uriTemplate: "atelier://pairings/{emotion}",
    name: "emotion-pairings",
    title: "Curatorial Pairings by Emotion Group",
    description: "Curated East-West diptych pairings for a single valid emotion_group slug.",
    mimeType: "text/markdown",
  },
];

export const prompts = [
  {
    name: "atelier_spoken_mirror",
    title: "Spoken Inner Expression Mirror (Mode A)",
    description: "Create a provisional sketch directly from everyday or impossible fragments, with a studio note tracing the speaker's perspective to a visible choice. No interview.",
    arguments: [
      {
        name: "feeling",
        description: "The speaker’s words, even abstract fragments or invented syllables (zh-TW or en).",
        required: true,
      },
      {
        name: "lang",
        description: "Output language preference: zh, en, or both (default: both).",
        required: false,
      },
    ],
  },
  {
    name: "atelier_visual_direction",
    title: "Anti-AI-Slop Visual Direction (Mode B)",
    description: "Translate a creative brief into light & contrast, Ma/space, mineral palette tokens, unpolished texture, and explicit 2nd-order anti-slop guardrails.",
    arguments: [
      {
        name: "brief",
        description: "Creative brief, target medium, and desired emotional temperature.",
        required: true,
      },
      {
        name: "emotion",
        description: "Optional emotion_group slug to anchor canon selection.",
        required: false,
      },
    ],
  },
  {
    name: "atelier_anti_slop_audit",
    title: "Anti-AI-Slop & Pretty Picture Trap Audit",
    description: "Audit a draft prompt, critique, UI palette, or copy against 1st- and 2nd-order AI slop, Hard No-Beautification, tentative voice, and PD citations.",
    arguments: [
      {
        name: "draft",
        description: "Draft prompt, text, or visual direction to audit.",
        required: true,
      },
    ],
  },
];
