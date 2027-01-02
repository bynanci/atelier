/** Pure color-space, contrast, design-token, and citation formatters for Collection. */
import { mix as kubelkaMunkMix } from "../core/engine.js";

export type Artwork = AtelierCanvasWork;

export function hexToSrgb(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  return [
    parseInt(h.slice(0, 2), 16) / 255,
    parseInt(h.slice(2, 4), 16) / 255,
    parseInt(h.slice(4, 6), 16) / 255,
  ];
}

export function lum(hex: string): number {
  const rgb = hexToSrgb(hex).map((c) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)));
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}

export function hexToOklch(hex: string): [number, number, number | null] {
  const [r, g, b] = hexToSrgb(hex).map((c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)));
  const l = 0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b;
  const m = 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b;
  const s = 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b;
  const l_ = Math.cbrt(l), m_ = Math.cbrt(m), s_ = Math.cbrt(s);
  const L = Math.round(Math.max(0, Math.min(1, 0.2104542553 * l_ + 0.7936177850 * m_ - 0.0040720468 * s_)) * 10000) / 10000;
  const a = 1.9779984951 * l_ - 2.4285922050 * m_ + 0.4505937099 * s_;
  const bLab = 0.0259040371 * l_ + 0.7827717662 * m_ - 0.8086757660 * s_;
  const C = Math.hypot(a, bLab);
  if (C < 1e-6) return [L, 0, null];
  let H = Math.round((((Math.atan2(bLab, a) * 180) / Math.PI) % 360 + 360) % 360 * 100) / 100;
  if (H >= 360) H = 0;
  return [L, Math.round(C * 10000) / 10000, H];
}

export function formatOklchCss(hex: string): string {
  const [L, C, H] = hexToOklch(hex);
  return `oklch(${L.toFixed(4)} ${C.toFixed(4)} ${(H === null ? 0 : H).toFixed(2)})`;
}

export function apcaContrast(textHex: string, bgHex: string): number {
  const yApca = (hex: string) => {
    const [r, g, b] = hexToSrgb(hex);
    let y = 0.2126729 * Math.pow(r, 2.4) + 0.7151522 * Math.pow(g, 2.4) + 0.0721750 * Math.pow(b, 2.4);
    if (y < 0.022) y += Math.pow(0.022 - y, 1.414);
    return y;
  };
  const yt = yApca(textHex), yb = yApca(bgHex);
  if (Math.abs(yb - yt) < 0.0005) return 0;
  if (yb > yt) {
    const sapc = (Math.pow(yb, 0.56) - Math.pow(yt, 0.57)) * 1.14;
    return sapc < 0.1 ? 0 : Math.round((sapc - 0.027) * 10000) / 100;
  }
  const sapc = (Math.pow(yb, 0.65) - Math.pow(yt, 0.62)) * 1.14;
  return sapc > -0.1 ? 0 : Math.round((sapc + 0.027) * 10000) / 100;
}

export function apcaBand(absLc: number): string {
  if (absLc >= 90) return "fluent body text";
  if (absLc >= 75) return "body text";
  if (absLc >= 60) return "large/content text";
  if (absLc >= 45) return "headings/UI only";
  return "decorative/non-text";
}

export function mixHex(a: string, b: string, w: number): string {
  const ha = a.replace("#", ""), hb = b.replace("#", "");
  return "#" + [0, 2, 4].map((i) => {
    const v = Math.round(parseInt(ha.slice(i, i + 2), 16) * w + parseInt(hb.slice(i, i + 2), 16) * (1 - w));
    return v.toString(16).padStart(2, "0").toUpperCase();
  }).join("");
}

export function contrastRatio(a: string, b: string): number {
  const la = lum(a), lb = lum(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

export function ensureContrast(surface: string, ink: string, minRatio = 4.5): string {
  if (contrastRatio(surface, ink) >= minRatio) return ink;
  const target = lum(surface) >= 0.25 ? "#1C1B19" : "#F2EFE8";
  for (let step = 1; step <= 20; step++) {
    const cand = mixHex(target, ink, step / 20);
    if (contrastRatio(surface, cand) >= minRatio) return cand;
  }
  return target;
}

export function resolveTokens(item: Artwork) {
  const ordered = [...item.palette].sort((a, b) => lum(b.hex) - lum(a.hex));
  const secondLum = ordered[1] ? lum(ordered[1].hex) : 0;
  const isDark = lum(ordered[0].hex) < 0.25 || secondLum < 0.16;
  let surface: string, muted: string, accent: string, ink: string, hairline: string;
  if (isDark) {
    surface = ordered[ordered.length - 1].hex;
    muted = (ordered[ordered.length - 2] || ordered[0]).hex;
    accent = ordered[0].hex;
    ink = ensureContrast(surface, "#EAE5DA", 4.5);
    hairline = mixHex(surface, ink, 0.78);
  } else {
    surface = ordered[0].hex;
    muted = (ordered[1] || ordered[0]).hex;
    accent = ordered.at(-2)?.hex ?? muted;
    ink = ensureContrast(surface, ordered[ordered.length - 1].hex, 4.5);
    hairline = mixHex(surface, ink, 0.8);
  }
  const cr = contrastRatio(surface, ink);
  const tier = cr >= 7 ? "WCAG AAA" : "WCAG AA";
  const inkLc = apcaContrast(ink, surface);
  const accentLc = apcaContrast(accent, surface);
  return {
    surface, muted, accent, ink, hairline, isDark, cr, tier,
    inkLc, inkAbsLc: Math.abs(inkLc), inkBand: apcaBand(Math.abs(inkLc)),
    accentLc, accentAbsLc: Math.abs(accentLc), accentBand: apcaBand(Math.abs(accentLc)),
  };
}

export function buildCssSnippet(item: Artwork): string {
  const t = resolveTokens(item);
  const sign = (v: number) => (v >= 0 ? `+${v.toFixed(1)}` : v.toFixed(1));
  return [
    `/* ${item.artist} (${item.artist_years}), ${item.title} (${item.year}) */`,
    `/* Verified surface/ink contrast: ${t.cr.toFixed(2)}:1 (${t.tier}) | APCA ink Lc ${sign(t.inkLc)} (|Lc| ${t.inkAbsLc.toFixed(1)}, ${t.inkBand}), accent Lc ${sign(t.accentLc)} (${t.accentBand}) [informational] */`,
    `:root {`,
    `  --atelier-surface: ${t.surface}; /* ${formatOklchCss(t.surface)} */`,
    `  --atelier-muted: ${t.muted}; /* ${formatOklchCss(t.muted)} */`,
    `  --atelier-accent: ${t.accent}; /* ${formatOklchCss(t.accent)} */`,
    `  --atelier-ink: ${t.ink}; /* ${formatOklchCss(t.ink)} */`,
    `  --atelier-hairline: ${t.hairline}; /* ${formatOklchCss(t.hairline)} */`,
    `  --atelier-ma-section: clamp(4rem, 9vw, 7rem);`,
    `  --atelier-ma-gutter: clamp(1.5rem, 4vw, 3.5rem);`,
    `}`,
  ].join("\n");
}

export function buildTailwindSnippet(item: Artwork): string {
  const t = resolveTokens(item);
  const sign = (v: number) => (v >= 0 ? `+${v.toFixed(1)}` : v.toFixed(1));
  return [
    `/* atelier Tailwind v4 @theme — ${item.artist} (${item.artist_years}), ${item.title} (${item.year}) */`,
    `/* Verified surface/ink contrast: ${t.cr.toFixed(2)}:1 (${t.tier}) | APCA ink Lc ${sign(t.inkLc)} (|Lc| ${t.inkAbsLc.toFixed(1)}, ${t.inkBand}) [informational] */`,
    `@theme {`,
    `  --color-atelier-surface: ${formatOklchCss(t.surface)}; /* ${t.surface} */`,
    `  --color-atelier-muted: ${formatOklchCss(t.muted)}; /* ${t.muted} */`,
    `  --color-atelier-accent: ${formatOklchCss(t.accent)}; /* ${t.accent} */`,
    `  --color-atelier-ink: ${formatOklchCss(t.ink)}; /* ${t.ink} */`,
    `  --color-atelier-hairline: ${formatOklchCss(t.hairline)}; /* ${t.hairline} */`,
    `  --spacing-atelier-ma-section: clamp(4rem, 9vw, 7rem);`,
    `  --spacing-atelier-ma-gutter: clamp(1.5rem, 4vw, 3.5rem);`,
    `}`,
    ``,
    `@supports not (color: oklch(0 0 0)) {`,
    `  :root {`,
    `    --color-atelier-surface: ${t.surface};`,
    `    --color-atelier-muted: ${t.muted};`,
    `    --color-atelier-accent: ${t.accent};`,
    `    --color-atelier-ink: ${t.ink};`,
    `    --color-atelier-hairline: ${t.hairline};`,
    `  }`,
    `}`,
  ].join("\n");
}

export function buildDtcgSnippet(item: Artwork): string {
  const t = resolveTokens(item);
  const dtcgColor = (hex: string, desc: string) => {
    const [L, C, H] = hexToOklch(hex);
    return {
      $type: "color",
      $value: { colorSpace: "oklch", components: [L, C, H === null ? "none" : H], hex: hex.toLowerCase() },
      $description: desc,
    };
  };
  const paletteObj: Record<string, ReturnType<typeof dtcgColor>> = {};
  item.palette.forEach((p, idx) => {
    paletteObj[`swatch-${idx + 1}`] = dtcgColor(p.hex, `Mineral swatch: ${p.name}`);
  });
  return JSON.stringify({
    $description: `Atelier Mode B tokens — ${item.artist} (${item.artist_years}), ${item.title} (${item.year}). ${item.collection}. ${item.rights.status} (${item.rights.source_url})`,
    $extensions: {
      "dev.bynanci.atelier": {
        spec: "dtcg-2025.10",
        mediaType: "application/design-tokens+json",
        id: item.id,
        ground: t.isDark ? "dark" : "light",
        contrast: {
          wcag_ratio: Number(t.cr.toFixed(2)),
          wcag_tier: t.tier,
          apca_ink_lc: Number(t.inkLc.toFixed(1)),
          apca_accent_lc: Number(t.accentLc.toFixed(1)),
        },
      },
    },
    color: {
      $type: "color",
      atelier: {
        surface: dtcgColor(t.surface, "Primary matte mineral ground"),
        muted: dtcgColor(t.muted, "Secondary quiet mineral surface"),
        accent: dtcgColor(t.accent, "Restrained focal mineral accent"),
        ink: dtcgColor(t.ink, `Verified primary ink (${t.cr.toFixed(2)}:1 ${t.tier})`),
        hairline: dtcgColor(t.hairline, "Quiet 1px structural divider"),
      },
      palette: paletteObj,
    },
    spacing: {
      atelier: {
        "ma-section": { $type: "dimension", $value: { value: 4, unit: "rem" }, $extensions: { "dev.bynanci.atelier": { fluid: "clamp(4rem, 9vw, 7rem)" } } },
        "ma-gutter": { $type: "dimension", $value: { value: 1.5, unit: "rem" }, $extensions: { "dev.bynanci.atelier": { fluid: "clamp(1.5rem, 4vw, 3.5rem)" } } },
      },
    },
  }, null, 2);
}

export function buildTactileCssSnippet(item: Artwork): string {
  const presetId = (item.physical_medium && item.physical_medium.medium_preset) || "oil_impasto_glaze";
  const p = AtelierMaterialData.physical[presetId];
  const ground = item.palette[0].hex;
  const ink = item.palette[item.palette.length - 1].hex;
  const km25 = kubelkaMunkMix(ground, ink, 0.25);
  const km50 = kubelkaMunkMix(ground, ink, 0.50);
  const km75 = kubelkaMunkMix(ground, ink, 0.75);
  const grainSvg = `<svg xmlns='http://www.w3.org/2000/svg' width='220' height='220'><filter id='g'><feTurbulence type='fractalNoise' baseFrequency='${p.svg_turbulence_freq}' numOctaves='3' seed='${AtelierStudies[item.id].seed % 97 + 1}' stitchTiles='stitch'/><feColorMatrix type='saturate' values='0'/></filter><rect width='100%' height='100%' filter='url(#g)' opacity='${p.svg_grain_opacity.toFixed(2)}'/></svg>`;
  const uri = "data:image/svg+xml;utf8," + encodeURIComponent(grainSvg);
  return [
    `/* atelier Tactile Surface — ${item.artist} (${item.artist_years}), ${item.title} (${item.year}) */`,
    `/* Physical Medium Preset: ${presetId} | 38-band Spectral Kubelka-Munk K/S */`,
    `:root {`,
    `  --atelier-km-ground: ${ground};`,
    `  --atelier-km-wash-25: ${km25};`,
    `  --atelier-km-wash-50: ${km50};`,
    `  --atelier-km-wash-75: ${km75};`,
    `  --atelier-km-ink: ${ink};`,
    `  --atelier-tooth-grain: url("${uri}");`,
    `}`,
    `.atelier-tactile-surface { background-color: var(--atelier-km-ground); background-image: var(--atelier-tooth-grain); background-size: 220px 220px; color: var(--atelier-km-ink); }`,
  ].join("\n");
}

export function buildTokenSnippet(item: Artwork, fmt: string): string {
  if (fmt === "tailwind") return buildTailwindSnippet(item);
  if (fmt === "dtcg") return buildDtcgSnippet(item);
  if (fmt === "tactile-css") return buildTactileCssSnippet(item);
  return buildCssSnippet(item);
}

export function buildCitation(item: Artwork): string {
  const objSuffix = item.rights.object_id ? ` (${item.rights.object_id})` : "";
  return `**${item.artist} (${item.artist_years})**, *${item.title}* (${item.year}). ${item.collection}${objSuffix}. ${item.rights.status}. Source: ${item.rights.source_url}`;
}

export function escapeHtml(str: unknown): string {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function pickBalanced(list: Artwork[], cap: number): Artwork[] {
  const ea = list.filter((x) => x.region === "east_asian");
  const w = list.filter((x) => x.region === "western");
  const out: Artwork[] = [];
  let i = 0, j = 0;
  while (out.length < cap && (i < ea.length || j < w.length)) {
    if (i < ea.length) out.push(ea[i++]);
    if (out.length < cap && j < w.length) out.push(w[j++]);
  }
  return out;
}
