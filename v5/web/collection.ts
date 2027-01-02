import { mix as kubelkaMunkMix } from "../core/engine.js";
import AtelierBrush from "./brush.js";
import { createIiifCropLoader, cropFor, museumTerms, type CropSlot } from "./collection-iiif.js";
import {
  buildCitation,
  buildTokenSnippet,
  escapeHtml,
  pickBalanced,
  type Artwork,
} from "./collection-tokens.js";
import AtelierLessons from "./lessons.js";
import AtelierReplay from "./replay.js";
import AtelierTrace from "./trace.js";

type Language = "zh" | "en";
type StudyState = NonNullable<Parameters<typeof AtelierBrush.mount>[3]>;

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

  // One private sketch per work, in memory until this page closes.
  const studies = new Map<string, StudyState>();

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
      ? `38 波段 Kubelka–Munk 混色 · 滲墨 ${p.capillary_bleed} · 飛白閾值 ${p.feibai_threshold} · 厚塗 ${p.impasto_height}`
      : `38-band Kubelka–Munk · Bleed ${p.capillary_bleed} · Dry threshold ${p.feibai_threshold} · Relief ${p.impasto_height}`;
    meta.append(summary, text);
    slot.appendChild(meta);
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

  const attachIiifCropLoader = createIiifCropLoader();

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
