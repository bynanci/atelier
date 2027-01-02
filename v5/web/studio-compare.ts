/** Master style selector and cross-tradition style comparison dialog helpers for studio.ts. */
import AtelierMedia from "./media.js";
import { trLabel, type Locale, type Media } from "./studio-copy.js";

export const COMPARE_GROUPS: readonly (readonly string[])[] = [
  [
    "xu-wei-miscellaneous-flowers-1575",
    "van-gogh-almond-blossom-1890",
    "hokusai-great-wave-1831",
    "kathe-kollwitz-self-portrait-1915",
    "rembrandt-jewish-bride-1667",
    "huang-tu-shui-water-buffalo-1930",
  ],
  [
    "fan-kuan-travelers-1000",
    "monet-water-lilies-1906",
    "sakai-hoitsu-summer-autumn-grasses-1821",
    "fra-angelico-annunciation-san-marco-1443",
    "vermeer-milkmaid-1658",
    "munch-moonlight-1893",
  ],
  [
    "ma-yuan-angler-1195",
    "caravaggio-calling-st-matthew-1600",
    "hiroshige-sudden-shower-1857",
    "cezanne-mont-sainte-victoire-1904",
    "hammershoi-interior-sunlight-1906",
    "kim-jeong-hui-sehando-1844",
  ],
  [
    "guo-xi-early-spring-1072",
    "turner-rain-steam-speed-1844",
    "uemura-shoen-mother-child-1934",
    "berthe-morisot-cradle-1872",
    "hilma-af-klint-swan-17-1915",
    "tohaku-pine-trees-1595",
  ],
  [
    "ni-zan-rongxi-studio-1372",
    "chardin-soap-bubbles-1734",
    "huang-gongwang-fuchun-1350",
    "mary-cassatt-childs-bath-1893",
    "redon-closed-eyes-1890",
    "chen-cheng-po-chiayi-street-1926",
  ],
  [
    "sesshu-splashed-ink-1495",
    "millet-angelus-1859",
    "guan-daosheng-bamboo-rock-1310",
    "friedrich-wanderer-1818",
    "whistler-nocturne-battersea-1872",
    "jeong-seon-inwang-jesaekdo-1751",
  ],
  [
    "bada-shanren-lotus-bird-1695",
    "corot-ville-davray-1865",
    "shitao-landscape-album-1700",
    "bruegel-hunters-in-the-snow-1565",
    "gwen-john-dorelia-black-dress-1904",
    "li-tang-whispering-pines-1124",
  ],
  [
    "liang-kai-poet-marshy-bank-1205",
    "georges-de-la-tour-penitent-magdalen-1640",
    "hishida-shunso-fallen-leaves-1909",
    "paula-modersohn-becker-camellia-1907",
    "shen-zhou-walking-with-staff-1485",
    "mi-youren-cloudy-mountains-1130",
  ],
];

export function populateArtistSelect(
  sel: HTMLSelectElement | null,
  works: readonly AtelierCanvasWork[] | undefined,
  selectedArtistId: string,
  lang: Locale,
) {
  if (!sel || !works) return;
  const keep = selectedArtistId;
  sel.replaceChildren();
  const auto = document.createElement("option");
  auto.value = "";
  auto.textContent = trLabel(lang, "artistAuto");
  sel.append(auto);
  for (const [region, labelKey] of [
    ["east_asian", "eastAsianGroup"],
    ["western", "westernGroup"],
  ] as const) {
    const grp = document.createElement("optgroup");
    grp.label = trLabel(lang, labelKey);
    for (const work of works.filter((w) => w.region === region)) {
      const opt = document.createElement("option");
      opt.value = work.id;
      opt.textContent = work.artist + " · " + work.title + " (" + work.year + ")";
      grp.append(opt);
    }
    sel.append(grp);
  }
  sel.value = keep;
}

export interface CompareGridOptions<TDraft> {
  grid: HTMLElement;
  works: readonly AtelierCanvasWork[];
  groupIndex: number;
  baseRaw: string;
  baseMedia: Media | null;
  autoCaption: boolean;
  edition: number;
  lang: Locale;
  compose: (raw: string, opts: { artistId: string; media: Media | null; autoCaption: boolean }) => TDraft;
  draw: (canvas: HTMLCanvasElement, model: TDraft, edition: number, width: number) => HTMLCanvasElement;
  onApply: (artistId: string) => void;
}

export function renderCompareGrid<TDraft>(opts: CompareGridOptions<TDraft>) {
  const { grid, works, groupIndex, baseRaw, baseMedia, autoCaption, edition, lang, compose, draw, onApply } = opts;
  grid.replaceChildren();
  const ids = COMPARE_GROUPS[groupIndex % COMPARE_GROUPS.length];
  for (const id of ids) {
    const work = works.find((w) => w.id === id);
    if (!work) continue;
    const st = AtelierMedia.styleProfile(work);
    const card = document.createElement("div");
    card.className = "compare-card";
    card.dataset.artistId = work.id;
    const preview = document.createElement("canvas");
    const model = compose(baseRaw, { artistId: work.id, media: baseMedia, autoCaption });
    draw(preview, model, edition, 300);
    preview.setAttribute("role", "img");
    preview.setAttribute("aria-label", work.artist + " · " + work.title);
    const title = document.createElement("div");
    title.className = "compare-title";
    title.textContent = work.artist + " · " + work.title;
    const meta = document.createElement("div");
    meta.className = "compare-meta";
    meta.textContent =
      work.year +
      " · " +
      (lang === "zh" ? st.strokeStyle.labelZh : st.strokeStyle.labelEn) +
      " · " +
      work.physical_medium.medium_preset;
    const sw = document.createElement("div");
    sw.className = "compare-swatches";
    for (const hex of st.palette.swatches) {
      const chip = document.createElement("i");
      chip.style.background = hex;
      sw.append(chip);
    }
    const apply = document.createElement("button");
    apply.type = "button";
    apply.className = "compare-apply";
    apply.textContent = trLabel(lang, "compareApply");
    apply.onclick = () => onApply(work.id);
    card.append(preview, title, meta, sw, apply);
    grid.append(card);
  }
}
