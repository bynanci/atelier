import type { Artwork as CanonArtwork } from "../cli/query.js";
import { mix as kubelkaMunkMix } from "../core/engine.js";
import AtelierBrush from "./brush.js";
import AtelierReplay from "./replay.js";
import AtelierLessons from "./lessons.js";
import AtelierTrace from "./trace.js";

type Language = "zh" | "en";
interface Artwork extends CanonArtwork {
  region: "east_asian" | "western";
  rights: CanonArtwork["rights"] & {
    detail_crop_alt?: string;
    iiif_attribution?: string;
    iiif_license?: string;
  };
}
interface Physical {
  svg_turbulence_freq: number;
  svg_grain_opacity: number;
  label_zh: string;
  label_en: string;
  capillary_bleed: number;
  feibai_threshold: number;
  impasto_height: number;
}
type StudyState = NonNullable<Parameters<typeof AtelierBrush.mount>[3]>;
type CropSlot = HTMLElement & { cancel?: (() => void) | null };
declare const AtelierStudies: Record<string, { seed: number; preset: string }>;
declare const AtelierMaterialData: { physical: Record<string, Physical> };

// The standalone page and embedded collection provide distinct Studio links.
// Keep all state and access to the three static datasets inside the page.
export default function collection(updateLink: (isZh: boolean) => void) {
  const byId = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
  const DATA: Artwork[] = Array.isArray(window.ATELIER_CANON) ? window.ATELIER_CANON as Artwork[] : [];

  const EMOTIONS: Record<string, Record<Language, string>> = {
    all: { zh: "全部情緒", en: "All" },
    stillness_ma: { zh: "靜謐與留白", en: "Stillness & Ma" },
    spaciousness_sanctuary: { zh: "開闊與棲息", en: "Spaciousness" },
    solitude_distance: { zh: "孤獨與距離", en: "Solitude" },
    vulnerability_dignity: { zh: "脆弱與微光", en: "Vulnerability" },
    transience_tenderness: { zh: "無常與土地", en: "Transience" },
    awe_tension: { zh: "敬畏與張力", en: "Awe & Tension" }
  };

  const REGIONS = {
    all: { zh: "東西並列", en: "East & West" },
    east_asian: { zh: "東亞", en: "East Asian" },
    western: { zh: "西方", en: "Western" }
  };

  const PAIRINGS = [
    {
      group: "stillness_ma",
      zhTitle: "霧氣與空牆裡的靜默",
      enTitle: "Silence in mist & bare lime walls",
      pair: "tohaku-pine-trees-1595 × hammershoi-interior-sunlight-1906",
      zhNote: "同樣以極簡減法讓空白承載重量：長谷川等伯在戶外化紙面為霧，哈默肖伊在室內以斜光切開寂靜。",
      enNote: "Both entrust structural weight to emptiness—Tōhaku outdoors through drifting mist, Hammershøi indoors through slanting floor light."
    },
    {
      group: "stillness_ma",
      zhTitle: "林間秋步與閣樓灰牆的安靜篤定",
      enTitle: "Autumn saplings & matte-plaster poise",
      pair: "hishida-shunso-fallen-leaves-1909 × gwen-john-dorelia-black-dress-1904",
      zhNote: "同樣以粉質亞光色階守護不被催促的安靜：菱田春草讓樹幹淡入無地平線素紙，關・約翰在素牆前留下一本低語小書。",
      enNote: "Chalk-matte tonal restraint that asks nothing of the viewer: Hishida Shunsō dissolves trunks into horizonless paper; Gwen John protects private stillness against bare plaster."
    },
    {
      group: "spaciousness_sanctuary",
      zhTitle: "反覆凝視同一座真實的山",
      enTitle: "Returning to one beloved ridge",
      pair: "jeong-seon-inwang-jesaekdo-1751 × cezanne-mont-sainte-victoire-1904",
      zhNote: "鄭敾以雨後濕墨記錄仁王山吐氣的寬慰；塞尚以冷暖色塊構築普羅旺斯永恆的岩石秩序。",
      enNote: "Jeong Seon captures wet post-rain relief on Mount Inwang; Cézanne arranges cool blues and warm ochres into patient structure."
    },
    {
      group: "spaciousness_sanctuary",
      zhTitle: "晨霧裡的低對比棲息地",
      enTitle: "Pearl-grey mist over familiar ground",
      pair: "jeong-seon-inwang-jesaekdo-1751 × corot-ville-davray-1865",
      zhNote: "鄭敾以濃濕墨掃過雨後花崗岩；柯洛以珍珠灰霧氣讓白樺與池水融進呼吸。",
      enNote: "Jeong Seon sweeps wet black ink across granite peaks; Corot dissolves birches and pond water into pearl-grey calm."
    },
    {
      group: "spaciousness_sanctuary",
      zhTitle: "讓疲憊心神暫歇的雲帶與拱廊",
      enTitle: "Cloud harbor & monastery stair threshold",
      pair: "mi-youren-cloudy-mountains-1130 × fra-angelico-annunciation-san-marco-1443",
      zhNote: "兩者皆為暫時安頓心靈而生：米友仁用無輪廓濕墨橫點托起江南白雲，安傑利科修士以素白濕壁畫拱廊迎接上樓的人。",
      enNote: "Both built as quiet thresholds for rest: Mi Youren floats rain-soaked hills on bare silk mist; Fra Angelico opens matte lime-plaster vaults at the top of the stairs."
    },
    {
      group: "solitude_distance",
      zhTitle: "獨處是一道門檻還是庇護",
      enTitle: "Solitude as sanctuary vs. threshold",
      pair: "ma-yuan-angler-1195 × friedrich-wanderer-1818",
      zhNote: "馬遠退到一角守著平靜空白；弗里德里希站在霧海懸崖前，把未知的遠方留給觀者投射。",
      enNote: "Ma Yuan settles into a quiet off-center skiff; Friedrich places a turned back at the edge of an uncertain sea of fog."
    },
    {
      group: "solitude_distance",
      zhTitle: "拒絕討好的冷調清醒獨處",
      enTitle: "Unsentimental winter & night solitude",
      pair: "kim-jeong-hui-sehando-1844 × whistler-nocturne-battersea-1872",
      zhNote: "跳脫暖米色模板：金正喜以乾筆渴墨刻畫冬日韓紙上的骨氣；惠斯勒以霧啞靛藍薄釉安放深夜微光。",
      enNote: "Beyond warm beige defaults: Kim Jeong-hui drags dry pine soot across winter hanji; Whistler glazes the Thames in damp indigo and tiny gold sparks."
    },
    {
      group: "solitude_distance",
      zhTitle: "不逞強的步行與浩瀚季節秩序",
      enTitle: "Unhurried walking inside vast seasonal order",
      pair: "shen-zhou-walking-with-staff-1485 × bruegel-hunters-in-the-snow-1565",
      zhNote: "沈周在寬闊溪水間獨自拄杖微吟；布勒哲爾讓空手而歸的疲憊獵人踏雪走入安靜的冬日山谷。",
      enNote: "Shen Zhou's lone staff-bearer hums quietly across open river whitespace; Bruegel's tired hunters trudge downhill into an overcast winter valley."
    },
    {
      group: "vulnerability_dignity",
      zhTitle: "不修飾的墨痕與坦誠直視",
      enTitle: "Unpolished marks & honest endurance",
      pair: "sesshu-splashed-ink-1495 × kathe-kollwitz-self-portrait-1915",
      zhNote: "雪舟用破墨飛白放下完美主義；柯勒惠支以粗獷石版炭紋直視哀傷與尊嚴。",
      enNote: "Sesshū releases perfectionism in spilled ink; Kollwitz meets grief directly in raw lithographic charcoal."
    },
    {
      group: "vulnerability_dignity",
      zhTitle: "風雨裡彎腰卻未折斷的柔韌",
      enTitle: "Bending under weather without breaking",
      pair: "sakai-hoitsu-summer-autumn-grasses-1821 × kathe-kollwitz-self-portrait-1915",
      zhNote: "酒井抱一在氧化銀箔上讓雨打野草成為主角；柯勒惠支在粗糙紙紋裡安靜承接失落。",
      enNote: "Sakai Hōitsu centers rain-bent grasses on matte oxidized silver; Kollwitz faces grief without cosmetic smoothing."
    },
    {
      group: "vulnerability_dignity",
      zhTitle: "拒絕討好的粗礪質地與真誠直視",
      enTitle: "Raw bleeding ink & unsmiling earthen gaze",
      pair: "xu-wei-miscellaneous-flowers-1575 × paula-modersohn-becker-camellia-1907",
      zhNote: "徐渭任由生宣潑墨狂放暈滲；莫德松-貝克爾以刮擦泥土般厚實肌理與不微笑的清澈大眼握住一枝山茶。",
      enNote: "Xu Wei lets raw xuan ink puddle and surge unedited; Modersohn-Becker scrapes earthen oil paint around a steady, unsmiling gaze holding one camellia sprig."
    },
    {
      group: "transience_tenderness",
      zhTitle: "日常照顧的安靜儀式",
      enTitle: "Small domestic rituals without halos",
      pair: "uemura-shoen-mother-child-1934 × mary-cassatt-childs-bath-1893",
      zhNote: "兩位女性畫家不歌頌聖潔光環：上村松園在夏簾後留白呼吸；卡薩特俯身記下瓷盆洗腳的日常溫度。",
      enNote: "Neither adds sentimental halos: Uemura Shōen breathes cool stillness on summer silk; Cassatt lowers her gaze to warm ochre floorboards and a porcelain basin."
    },
    {
      group: "transience_tenderness",
      zhTitle: "短暫時光裡屏住呼吸的深情凝視",
      enTitle: "Wholehearted devotion to fleeting mortal time",
      pair: "huang-tu-shui-water-buffalo-1930 × chardin-soap-bubbles-1734",
      zhNote: "黃土水以溫厚淺浮雕光影雕出臺灣芭蕉與水牛的深情；夏爾丹拿掉道德說教，只靜看一顆即將破滅的透明肥皂泡。",
      enNote: "Huang Tu-shui models Taiwanese water buffaloes and banana leaves in monochrome relief light; Chardin holds silent breath around one trembling soap bubble."
    },
    {
      group: "awe_tension",
      zhTitle: "把風聲與岩骨安放在同一個框裡",
      enTitle: "Weather & rock as audible weight",
      pair: "li-tang-whispering-pines-1124 × turner-rain-steam-speed-1844",
      zhNote: "李唐以大斧劈皴與一條狹窄白霧對比松濤；透納讓大雨與鐵橋融進赭黃霧光之中。",
      enNote: "Li Tang chisels flinty rock walls behind a narrow mist band; Turner dissolves iron bridge and storm into luminous ochre rain."
    },
    {
      group: "awe_tension",
      zhTitle: "在同一個框裡安放對立力量",
      enTitle: "Holding opposites inside one calm frame",
      pair: "fan-kuan-travelers-1000 × hilma-af-klint-swan-17-1915",
      zhNote: "范寬以巨山與極小旅人對比敬畏；希爾瑪・阿夫・克林特以同心圓溫柔平衡黑白與冷暖。",
      enNote: "Fan Kuan pairs towering granite with tiny travelers; Hilma af Klint holds light and dark evenly inside hand-turned rings."
    },
    {
      group: "awe_tension",
      zhTitle: "八成留黑或大霧裡的微小定力",
      enTitle: "One calm anchor inside 80% mist or shadow",
      pair: "liang-kai-poet-marshy-bank-1205 × georges-de-la-tour-penitent-magdalen-1640",
      zhNote: "梁楷以數筆減筆把小小行吟者安放於巨崖與澤霧之間；拉圖爾在戰火黑夜裡只留一盞垂直燭光與鏡中倒影。",
      enNote: "Liang Kai places a tiny abbreviated-brush poet between towering cliff and boundless marsh fog; La Tour holds wartime darkness around one steady candle and its mirror flame."
    }
  ];

  const state = { lang: "zh" as Language, emotion: "all", region: "all", search: "", quiet: true, tokenFormat: "css" };

  function hexToSrgb(hex: string) {
    const h = hex.replace("#", "");
    return [
      parseInt(h.slice(0, 2), 16) / 255,
      parseInt(h.slice(2, 4), 16) / 255,
      parseInt(h.slice(4, 6), 16) / 255
    ];
  }

  function lum(hex: string) {
    const rgb = hexToSrgb(hex).map((c) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)));
    return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
  }

  function hexToOklch(hex: string): [number, number, number | null] {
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

  function formatOklchCss(hex: string) {
    const [L, C, H] = hexToOklch(hex);
    return `oklch(${L.toFixed(4)} ${C.toFixed(4)} ${(H === null ? 0 : H).toFixed(2)})`;
  }

  function apcaContrast(textHex: string, bgHex: string) {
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

  function apcaBand(absLc: number) {
    if (absLc >= 90) return "fluent body text";
    if (absLc >= 75) return "body text";
    if (absLc >= 60) return "large/content text";
    if (absLc >= 45) return "headings/UI only";
    return "decorative/non-text";
  }

  function mixHex(a: string, b: string, w: number) {
    const ha = a.replace("#", ""), hb = b.replace("#", "");
    return "#" + [0, 2, 4].map((i) => {
      const v = Math.round(parseInt(ha.slice(i, i + 2), 16) * w + parseInt(hb.slice(i, i + 2), 16) * (1 - w));
      return v.toString(16).padStart(2, "0").toUpperCase();
    }).join("");
  }

  function contrastRatio(a: string, b: string) {
    const la = lum(a), lb = lum(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
  }

  function ensureContrast(surface: string, ink: string, minRatio = 4.5) {
    if (contrastRatio(surface, ink) >= minRatio) return ink;
    const target = lum(surface) >= 0.25 ? "#1C1B19" : "#F2EFE8";
    for (let step = 1; step <= 20; step++) {
      const cand = mixHex(target, ink, step / 20);
      if (contrastRatio(surface, cand) >= minRatio) return cand;
    }
    return target;
  }

  function resolveTokens(item: Artwork) {
    const ordered = [...item.palette].sort((a, b) => lum(b.hex) - lum(a.hex));
    const secondLum = ordered[1] ? lum(ordered[1].hex) : 0;
    const isDark = lum(ordered[0].hex) < 0.25 || secondLum < 0.16;
    let surface, muted, accent, ink, hairline;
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
      accentLc, accentAbsLc: Math.abs(accentLc), accentBand: apcaBand(Math.abs(accentLc))
    };
  }

  function buildCssSnippet(item: Artwork) {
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
      `}`
    ].join("\n");
  }

  function buildTailwindSnippet(item: Artwork) {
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
      `}`
    ].join("\n");
  }

  function buildDtcgSnippet(item: Artwork) {
    const t = resolveTokens(item);
    const dtcgColor = (hex: string, desc: string) => {
      const [L, C, H] = hexToOklch(hex);
      return {
        $type: "color",
        $value: { colorSpace: "oklch", components: [L, C, H === null ? "none" : H], hex: hex.toLowerCase() },
        $description: desc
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
            apca_accent_lc: Number(t.accentLc.toFixed(1))
          }
        }
      },
      color: {
        $type: "color",
        atelier: {
          surface: dtcgColor(t.surface, "Primary matte mineral ground"),
          muted: dtcgColor(t.muted, "Secondary quiet mineral surface"),
          accent: dtcgColor(t.accent, "Restrained focal mineral accent"),
          ink: dtcgColor(t.ink, `Verified primary ink (${t.cr.toFixed(2)}:1 ${t.tier})`),
          hairline: dtcgColor(t.hairline, "Quiet 1px structural divider")
        },
        palette: paletteObj
      },
      spacing: {
        atelier: {
          "ma-section": { $type: "dimension", $value: { value: 4, unit: "rem" }, $extensions: { "dev.bynanci.atelier": { fluid: "clamp(4rem, 9vw, 7rem)" } } },
          "ma-gutter": { $type: "dimension", $value: { value: 1.5, unit: "rem" }, $extensions: { "dev.bynanci.atelier": { fluid: "clamp(1.5rem, 4vw, 3.5rem)" } } }
        }
      }
    }, null, 2);
  }

  // One private sketch per work, in memory until this page closes.
  const studies = new Map<string, StudyState>();

  function buildTactileCssSnippet(item: Artwork) {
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
      `/* Physical Medium Preset: ${presetId} | 10-band Spectral Kubelka-Munk K/S */`,
      `:root {`,
      `  --atelier-km-ground: ${ground};`,
      `  --atelier-km-wash-25: ${km25};`,
      `  --atelier-km-wash-50: ${km50};`,
      `  --atelier-km-wash-75: ${km75};`,
      `  --atelier-km-ink: ${ink};`,
      `  --atelier-tooth-grain: url("${uri}");`,
      `}`,
      `.atelier-tactile-surface { background-color: var(--atelier-km-ground); background-image: var(--atelier-tooth-grain); background-size: 220px 220px; color: var(--atelier-km-ink); }`
    ].join("\n");
  }

  function renderTactileCanvas(slot: HTMLElement, item: Artwork, isZh: boolean) {
    const packet = AtelierStudies[item.id];
    const presetId = packet.preset;
    const p = AtelierMaterialData.physical[presetId];
    if (!studies.has(item.id)) studies.set(item.id, {});
    const local = studies.get(item.id)!;
    AtelierBrush.mount(slot, packet, isZh, local, AtelierTrace);
    const watch = document.createElement("button");
    watch.type = "button";
    watch.className = "watch-study";
    watch.setAttribute("aria-haspopup", "dialog");
    watch.textContent = isZh ? "站在大師身旁 · 逐筆回看" : "Beside the artist · Replay strokes";
    watch.onclick = () => AtelierReplay.open({
      zh: isZh,
      work: { id: item.id, artist: item.artist, region: item.region, title: item.title },
      marks: local.marks, attached: !!local.original,
      draw() {
        const pen = slot.querySelector<HTMLButtonElement>(".brush-actions button")!;
        if (!local.edit) pen.click();
        pen.focus();
      },
    });
    slot.querySelector(".brush-study")!.append(watch);
    const ground = item.palette[0].hex;
    const ink = item.palette[item.palette.length - 1].hex;
    const [km25, km50, km75] = [0.25, 0.5, 0.75].map(t => kubelkaMunkMix(ground, ink, t));
    const strip = document.createElement("div");
    strip.className = "km-strip";
    [ground, km25, km50, km75, ink].forEach((hx) => {
      const sp = document.createElement("span");
      sp.style.background = hx;
      sp.title = `Kubelka-Munk K/S ${hx}`;
      strip.appendChild(sp);
    });
    slot.appendChild(strip);
    const meta = document.createElement("details");
    meta.className = "tactile-meta";
    const summary = document.createElement("summary");
    summary.textContent = isZh ? `${p.label_zh} · 混色和紙面參數` : `${p.label_en} · Pigment and surface`;
    const text = document.createElement("div");
    text.textContent = isZh
      ? `10 波段 Kubelka–Munk 混色 · 滲墨 ${p.capillary_bleed} · 飛白閾值 ${p.feibai_threshold} · 厚塗 ${p.impasto_height}`
      : `Ten-band Kubelka–Munk · Bleed ${p.capillary_bleed} · Dry threshold ${p.feibai_threshold} · Relief ${p.impasto_height}`;
    meta.append(summary, text);
    slot.appendChild(meta);
  }

  function buildTokenSnippet(item: Artwork, fmt: string) {
    if (fmt === "tailwind") return buildTailwindSnippet(item);
    if (fmt === "dtcg") return buildDtcgSnippet(item);
    if (fmt === "tactile-css") return buildTactileCssSnippet(item);
    return buildCssSnippet(item);
  }

  function buildCitation(item: Artwork) {
    const objSuffix = item.rights.object_id ? ` (${item.rights.object_id})` : "";
    return `**${item.artist} (${item.artist_years})**, *${item.title}* (${item.year}). ${item.collection}${objSuffix}. ${item.rights.status}. Source: ${item.rights.source_url}`;
  }

  function escapeHtml(str: unknown) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function pickBalanced(list: Artwork[], cap: number) {
    const ea = list.filter((x) => x.region === "east_asian");
    const w = list.filter((x) => x.region === "western");
    const out = [];
    let i = 0, j = 0;
    while (out.length < cap && (i < ea.length || j < w.length)) {
      if (i < ea.length) out.push(ea[i++]);
      if (out.length < cap && j < w.length) out.push(w[j++]);
    }
    return out;
  }

  function renderFilters() {
    const ef = byId("emotion-filters");
    ef.innerHTML = Object.entries(EMOTIONS).map(([key, labels]) =>
      `<button type="button" class="filter-btn ${state.emotion === key ? "active" : ""}" data-emotion="${key}">${labels[state.lang]}</button>`
    ).join("");
    ef.querySelectorAll("button").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.emotion = btn.dataset.emotion!;
        render();
      });
    });

    const rf = byId("region-filters");
    rf.innerHTML = Object.entries(REGIONS).map(([key, labels]) =>
      `<button type="button" class="filter-btn ${state.region === key ? "active" : ""}" data-region="${key}">${labels[state.lang]}</button>`
    ).join("");
    rf.querySelectorAll("button").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.region = btn.dataset.region!;
        render();
      });
    });
  }

  function renderPairings() {
    byId("pairings-heading").textContent =
      state.lang === "zh" ? "東西靜謐對照（Quiet Diptychs）" : "Quiet East–West Pairings";
    byId("pairings-sub").textContent =
      state.lang === "zh"
        ? "十六組跨文化雙聯對話——看見同樣的人類張力如何用不同筆墨、冷暖與光線呼吸。"
        : "Sixteen gentle cross-cultural diptychs showing how shared human tensions breathe through different pigments, temperatures, and space.";

    const grid = byId("pairing-grid");
    grid.innerHTML = PAIRINGS.map((p) => `
          <div class="pairing-item">
            <strong>${escapeHtml(state.lang === "zh" ? p.zhTitle : p.enTitle)}</strong>
            <div class="ids">${escapeHtml(p.pair)}</div>
            <p style="margin:0;color:var(--atelier-ink-soft)">${escapeHtml(state.lang === "zh" ? p.zhNote : p.enNote)}</p>
          </div>
        `).join("");
  }

  const cropHosts: Record<string, string> = {
    "digitalarchive.npm.gov.tw": "iiifod.npm.gov.tw",
    "www.rijksmuseum.nl": "iiif.micr.io",
    "www.nga.gov": "api.nga.gov",
    "www.artic.edu": "www.artic.edu"
  };
  let lastChicago = -Infinity;
  function cropFor(item: Artwork) {
    const rights = item.rights;
    if (!rights.detail_crop_url || !rights.iiif_attribution || !rights.iiif_license) return null;
    try {
      const source = new URL(rights.source_url);
      const url = new URL(rights.detail_crop_url);
      if (source.protocol !== "https:" || url.protocol !== "https:" ||
          url.host !== cropHosts[source.host] || url.username || url.password ||
          url.search || url.hash || !url.pathname.endsWith("/800,/0/default.jpg")) return null;
      return url;
    } catch { return null; }
  }

  function museumTerms(item: Artwork, zh: boolean) {
    const host = new URL(item.rights.source_url).host;
    if (host === "digitalarchive.npm.gov.tw") return zh
      ? "臺北故宮開放資料 · 100 萬像素版 CC0，600 萬像素版 CC BY 4.0。此處依館方標示署名，縮放不改變授權。"
      : "Taipei NPM · 1 MP downloads are CC0. 6 MP downloads require CC BY 4.0 credit. Resizing a detail preserves its source terms.";
    if (host === "www.artic.edu") return zh
      ? "芝加哥藝術博物館 · 每分鐘上限 60 次。只在按下時載入 800 像素版，放大不再連線。"
      : "Art Institute of Chicago · Limit 60 requests/min. Load the 800 px image once and zoom locally.";
    return "";
  }

  function inspectCrop(img: HTMLImageElement, item: Artwork, zh: boolean) {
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

  function attachIiifCropLoader(btn: HTMLButtonElement, item: Artwork, zh: boolean) {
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
  }

  function render() {
    document.querySelectorAll<CropSlot>(".iiif-slot").forEach((slot) => slot.cancel?.());
    const isZh = state.lang === "zh";
    document.documentElement.lang = isZh ? "zh-Hant" : "en";
    byId("studio-link").textContent = isZh ? "← 心裡的畫" : "← Paint in words";
    updateLink(isZh);
    byId("btn-zh").classList.toggle("active", isZh);
    byId("btn-en").classList.toggle("active", !isZh);
    byId("tagline").textContent = isZh
      ? "用最安靜的方式攔截 99% 的無謂選擇，只把帶著時間溫度與真實人味的最後 10% 留給生活。"
      : "Filter 99% of art-history noise quietly in the backstage—leaving the final 10% of lived human voice open.";

    const eaCount = DATA.filter((d) => d.region === "east_asian").length;
    const wCount = DATA.filter((d) => d.region === "western").length;
    byId("canon-stats").textContent =
      `${DATA.length} works · ${eaCount} East Asian / ${wCount} Western`;

    byId("lessons-open").textContent = isZh ? "紙上課 · 對讀兩件作品" : "Paper lessons · paired works";
    const qBtn = byId("quiet-toggle");
    qBtn.classList.toggle("active", state.quiet);
    qBtn.textContent = state.quiet
      ? (isZh ? "靜觀模式：1–3 幅" : "Quiet Mode: 1–3")
      : (isZh ? "瀏覽全部" : "Showing All");

    renderFilters();

    const q = state.search.trim().toLowerCase();
    const filtered = DATA.filter((item) => {
      if (state.emotion !== "all" && item.emotion_group !== state.emotion) return false;
      if (state.region !== "all" && item.region !== state.region) return false;
      if (!q) return true;
      const hay = [
        item.id, item.title, item.artist, item.tradition, item.collection,
        item.historical_moment, ...Object.values(item.artist_thinking || {}),
        ...Object.values(item.physical_medium || {}),
        item.anti_slop_note, item.vts_entry_question,
        ...item.emotional_tensions, ...Object.values(item.visual_grammar),
        item.en.historical_moment, ...Object.values(item.en.artist_thinking || {}),
        ...Object.values(item.en.physical_medium || {}),
        item.en.anti_slop_note, item.en.vts_entry_question,
        ...item.en.emotional_tensions, ...Object.values(item.en.visual_grammar)
      ].join(" ").toLowerCase();
      return hay.includes(q);
    });

    const totalMatches = filtered.length;
    const shown = state.quiet ? pickBalanced(filtered, 3) : filtered;

    byId("status-count").textContent = isZh
      ? `顯示 ${shown.length} / ${totalMatches} 幅（共 ${DATA.length} 幅全球公有領域典藏）`
      : `Showing ${shown.length} of ${totalMatches} matched (${DATA.length} public-domain works total)`;

    const entriesEl = byId("entries");
    if (!shown.length) {
      entriesEl.innerHTML = `<p style="padding:3rem 0;color:var(--atelier-ink-soft);">${isZh ? "找不到符合的畫作，試試換一個關鍵字或切換情緒。" : "No matching works—try another keyword or emotion tension."}</p>`;
      renderPairings();
      return;
    }

    entriesEl.innerHTML = shown.map((item) => {
      const langData = isZh ? item : item.en;
      const vg = langData.visual_grammar;
      const at = langData.artist_thinking || null;
      const pm = langData.physical_medium || null;
      const presetTag = item.physical_medium && item.physical_medium.medium_preset ? ` · ${item.physical_medium.medium_preset}` : "";
      const swatchesBar = item.palette.map((p) => `<span style="background:${p.hex}" title="${escapeHtml(p.name)} ${p.hex}"></span>`).join("");
      const swatchLegend = item.palette.map((p) => `<div>${escapeHtml(p.name)} · ${p.hex}</div>`).join("");
      const objSuffix = item.rights.object_id ? ` (${escapeHtml(item.rights.object_id)})` : "";
      const labels = isZh
        ? {
            thinkingHead: "藝術家思想與創作脈絡",
            philosophy: "核心心法",
            voice: "原典與自述",
            habit: "生命與畫室習慣",
            mediumHead: "物理媒材與手繪觸感",
            support: "載體底紋",
            binder: "顏料與介質",
            touch: "手繪觸感",
            tactileBtn: "看一筆怎麼畫 · 四步試筆",
            tactileHide: "收起試筆",
            light: "光線與空氣",
            brush: "筆觸與邊界",
            space: "空間與留白",
            color: "色調克制",
            anti: "反 AI 味提醒",
            vts: "VTS 留白提問",
            copy: "複製色票",
            cite: "複製館藏引註",
            catalog: "前往館藏頁面",
            iiifBtn: "載入館方筆觸細節（一次外部請求）",
            iiifNote: "點擊後館方會收到 IP 位址，不傳送來源頁。"
          }
        : {
            thinkingHead: "Artist Thinking & Studio Practice",
            philosophy: "Philosophy",
            voice: "Primary Voice",
            habit: "Studio & Life",
            mediumHead: "Physical Media & Hand-Painted Tactility",
            support: "Support",
            binder: "Pigment & Binder",
            touch: "Tactile Touch",
            tactileBtn: "Study a stroke in four steps",
            tactileHide: "Hide study",
            light: "Light & Atmosphere",
            brush: "Brushwork & Edge",
            space: "Space & Ma",
            color: "Color Restraint",
            anti: "Anti-Slop Guardrail",
            vts: "VTS Reflection",
            copy: "Copy Tokens",
            cite: "Copy Citation",
            catalog: "Museum Catalog",
            iiifBtn: "Load museum brushstroke detail (1 external request)",
            iiifNote: "On click the museum receives your IP address. No referrer is sent."
          };

      const thinkingBlock = at ? `
            <div class="thinking-box">
              <span class="thinking-label">${labels.thinkingHead}</span>
              <p><strong>${labels.philosophy}:</strong> ${escapeHtml(at.core_philosophy)}</p>
              <p><strong>${labels.voice}:</strong> ${escapeHtml(at.primary_voice_or_text)}</p>
              <p><strong>${labels.habit}:</strong> ${escapeHtml(at.lived_context_and_habit)}</p>
            </div>
          ` : "";

      const mediumBlock = pm ? `
            <div class="thinking-box">
              <span class="thinking-label">${labels.mediumHead}${escapeHtml(presetTag)}</span>
              <p><strong>${labels.support}:</strong> ${escapeHtml(pm.support)}</p>
              <p><strong>${labels.binder}:</strong> ${escapeHtml(pm.pigment_and_binder)}</p>
              <p><strong>${labels.touch}:</strong> ${escapeHtml(pm.tactile_signature)}</p>
            </div>
          ` : "";

      const hasCrop = Boolean(cropFor(item));
      const hasManifest = Boolean(item.rights.iiif_manifest);
      const iiifBlock = (hasCrop || hasManifest) ? `
            <div class="iiif-box">
              ${hasCrop ? `<button type="button" class="copy-css-btn iiif-load-btn" aria-expanded="false" aria-controls="iiif-${escapeHtml(item.id)}" data-id="${escapeHtml(item.id)}">${labels.iiifBtn}</button>` : ""}
              <div class="iiif-viewer-credit">${escapeHtml(item.rights.iiif_attribution)}<br>${museumTerms(item, isZh)}</div>
              <div class="iiif-note">${hasCrop ? labels.iiifNote : (isZh ? "僅提供館方清單" : "Manifest only")}${hasManifest ? ` · <a href="${escapeHtml(item.rights.iiif_manifest)}" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer" style="color:var(--atelier-accent);text-decoration:none;border-bottom:1px solid rgba(45,90,71,0.35);">IIIF Manifest ↗</a>` : ""}</div>
              <div class="iiif-slot" aria-live="polite" id="iiif-${escapeHtml(item.id)}" data-open="0"></div>
            </div>
          ` : `<div class="iiif-note">${isZh ? "此件僅提供原館藏連結。" : "Museum record only."}</div>`;

      return `
            <article class="work">
              <div>
                <div class="work-meta">${escapeHtml(item.id)} · ${escapeHtml(item.year)} · ${escapeHtml(EMOTIONS[item.emotion_group][state.lang])}</div>
                <h2>${escapeHtml(item.title)}</h2>
                <p class="work-artist">${escapeHtml(item.artist)} (${escapeHtml(item.artist_years)}) · ${escapeHtml(item.tradition)}</p>
                <div class="triad">
                  <p>${escapeHtml(langData.historical_moment)}</p>
                  <div class="tensions">${langData.emotional_tensions.map(escapeHtml).join(" · ")}</div>
                  ${thinkingBlock}
                  ${mediumBlock}
                  <ul class="grammar-list">
                    <li><strong>${labels.light}:</strong> ${escapeHtml(vg.light_and_atmosphere)}</li>
                    <li><strong>${labels.brush}:</strong> ${escapeHtml(vg.brushwork_and_edge)}</li>
                    <li><strong>${labels.space}:</strong> ${escapeHtml(vg.space_and_composition)}</li>
                    <li><strong>${labels.color}:</strong> ${escapeHtml(vg.color_restraint)}</li>
                    <li><strong>${labels.anti}:</strong> ${escapeHtml(langData.anti_slop_note)}</li>
                  </ul>
                </div>
              </div>
              <aside class="aside">
                <div>
                  <div class="swatch-bar">${swatchesBar}</div>
                  <div class="swatch-legend">${swatchLegend}</div>
                  <div class="token-actions">
                    <select class="token-format-select" aria-label="Token format">
                      <option value="css" ${state.tokenFormat === "css" ? "selected" : ""}>CSS</option>
                      <option value="tailwind" ${state.tokenFormat === "tailwind" ? "selected" : ""}>Tailwind v4</option>
                      <option value="dtcg" ${state.tokenFormat === "dtcg" ? "selected" : ""}>DTCG 2025.10</option>
                      <option value="tactile-css" ${state.tokenFormat === "tactile-css" ? "selected" : ""}>Tactile CSS</option>
                    </select>
                    <button type="button" class="copy-css-btn copy-token-btn" data-id="${escapeHtml(item.id)}">${labels.copy}</button>
                    <button type="button" class="copy-css-btn copy-cite-btn" data-id="${escapeHtml(item.id)}">${labels.cite}</button>
                  </div>
                </div>
                <div class="tactile-study-box">
                  <button type="button" class="copy-css-btn tactile-study-btn" aria-expanded="false" data-id="${escapeHtml(item.id)}">${labels.tactileBtn}</button>
                  <div class="tactile-canvas-slot" data-open="0"></div>
                </div>
                <div class="vts-box">
                  <span class="vts-label">${labels.vts}</span>
                  ${escapeHtml(langData.vts_entry_question)}
                </div>
                ${iiifBlock}
                <div class="credit">
                  ${escapeHtml(item.collection)}${objSuffix}<br />
                  ${escapeHtml(item.rights.status)}<br />
                  <a href="${escapeHtml(item.rights.source_url)}" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">${labels.catalog} ↗</a>
                </div>
              </aside>
            </article>
          `;
    }).join("");

    entriesEl.querySelectorAll<HTMLSelectElement>(".token-format-select").forEach((sel) => {
      sel.addEventListener("change", () => {
        state.tokenFormat = sel.value;
        entriesEl.querySelectorAll<HTMLSelectElement>(".token-format-select").forEach((other) => { other.value = state.tokenFormat; });
      });
    });

    entriesEl.querySelectorAll<HTMLButtonElement>(".tactile-study-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = DATA.find((x) => x.id === btn.dataset.id);
        const slot = btn.parentElement?.querySelector<HTMLElement>(".tactile-canvas-slot");
        if (!target || !slot) return;
        btn.setAttribute("aria-expanded", String(slot.dataset.open !== "1"));
        if (slot.dataset.open === "1") {
          slot.innerHTML = "";
          slot.dataset.open = "0";
          btn.textContent = isZh
            ? "看一筆怎麼畫 · 四步試筆"
            : "Study a stroke in four steps";
          return;
        }
        slot.dataset.open = "1";
        btn.textContent = isZh ? "收起試筆" : "Hide study";
        renderTactileCanvas(slot, target, isZh);
      });
    });

    entriesEl.querySelectorAll<HTMLButtonElement>(".copy-token-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const target = DATA.find((x) => x.id === btn.dataset.id);
        if (!target) return;
        const snippet = buildTokenSnippet(target, state.tokenFormat);
        const toast = byId("copy-toast");
        const fmtLabel = state.tokenFormat.toUpperCase();
        try {
          await navigator.clipboard.writeText(snippet);
          toast.textContent = isZh ? `已複製 ${target.id} ${fmtLabel} 色票` : `Copied ${fmtLabel} tokens for ${target.id}`;
        } catch {
          toast.textContent = snippet.replace(/\s+/g, " ").slice(0, 140) + "…";
        }
        setTimeout(() => { toast.textContent = ""; }, 2600);
      });
    });

    entriesEl.querySelectorAll<HTMLButtonElement>(".copy-cite-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const target = DATA.find((x) => x.id === btn.dataset.id);
        if (!target) return;
        const cite = buildCitation(target);
        const toast = byId("copy-toast");
        try {
          await navigator.clipboard.writeText(cite);
          toast.textContent = isZh ? `已複製 ${target.id} 館藏引註` : `Copied museum citation for ${target.id}`;
        } catch {
          toast.textContent = cite;
        }
        setTimeout(() => { toast.textContent = ""; }, 2600);
      });
    });

    entriesEl.querySelectorAll<HTMLButtonElement>(".iiif-load-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = DATA.find((x) => x.id === btn.dataset.id);
        if (target) attachIiifCropLoader(btn, target, isZh);
      });
    });

    renderPairings();
  }

  byId("btn-zh").addEventListener("click", () => { state.lang = "zh"; render(); });
  byId("lessons-open").onclick = () => AtelierLessons.open({ zh: state.lang === "zh" });
  byId("btn-en").addEventListener("click", () => { state.lang = "en"; render(); });
  byId("quiet-toggle").addEventListener("click", () => { state.quiet = !state.quiet; render(); });
  byId<HTMLInputElement>("search-input").addEventListener("input", (e) => { state.search = (e.target as HTMLInputElement).value; render(); });

  const [language, requestedWork] = location.hash.slice(1).split("/");
  if (language === "en") state.lang = "en";
  if (requestedWork && DATA.some(work => work.id === requestedWork)) {
    state.search = requestedWork;
    byId<HTMLInputElement>("search-input").value = requestedWork;
  }
  render();
}
