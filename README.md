# atelier · 心裡的畫

一句話就能開始。可以是昨天發生的事、說到一半的念頭，也可以是互相矛盾的顏色和聲音。畫得像不像，可以由說話的人自己判斷。

> 星期三是濕的。樓梯往海底長。媽媽的聲音是一顆紅色方塊。

![三段原話落在同一張紙上。水色先暈開，樓梯穿過海面，最後紅色方塊在水邊顫動。](docs/wednesday.webp)

**創作手記 · 一種讀法**　這裡寫到媽媽，我先聽見一個人，接著才看見形狀。「媽媽的聲音是一顆紅色方塊」讓一個轉眼就會消失的聲音有了四個角。再讀「星期三是濕的」，那些邊緣就顯得格外分明。

這三張圖來自工作台的「逐句看畫」。那四個角的意義留給說話的人。描述裡沒提到的往事，Atelier 不替人補上。

*Atelier turns words into a painting and a short account of how it came to be. Start with a memory, an impossible relation or a handful of sounds. No art vocabulary, questionnaire or mood selection is needed. The reading belongs to a viewer. The final judgment belongs to the speaker.*

## 直接作畫 · Browser studio

若使用已發布的版本，從 [GitHub Releases](https://github.com/bynanci/atelier/releases/latest) 下載完整工具包，解壓縮後開啟 `atelier.html`。不需安裝 Python。參閱[繁中使用說明](docs/guide.zh-Hant.md)。

「逐筆回看」可在平面、分層和 3D 時間軸間切換，也能離線匯出縮時。參閱[離線操作與檔案格式](docs/chronicle.md)。

To work from source, open `gallery/index.html` in a modern browser. Build its standalone file with Python 3.10 or newer.

```bash
python3 scripts/build_studio.py
```

- **`dist/atelier.html`** 包含工作台與典藏。打開檔案，輸入自己的描述，按「讓文字入畫」。也可以直接試畫頁上的例子。支援繁體中文、英文和混寫。
- **本機聽寫** 在有本機語言包的瀏覽器，點選後才會詢問麥克風權限。選繁中或 EN，每次最多 30 秒。先讀逐字稿，自行改字，按「讓文字入畫」才作畫。紙下方的墨線跟著音量起伏，停頓處留白。按「只用文字」可以去掉這一筆。
- **逐句看畫** 按描述的順序回看各段如何影響畫面。這是對畫面變化的示範。多個片段可共存，無須替它們編一個合理的情節。
- **創作手記** 保留原話，另寫一種觀看的角度和落筆的取捨。有合適的線索時，附一位畫家的經歷、作品和出處。「改寫」可以留下自己的看法，原讀法也能另行展開。
- **修改原話** 或「另一版」會保留親手加的筆跡和改寫的手記。「另起一幅」再送出新描述時會換一張紙。下載畫稿是 1500 × 1620 PNG，原話和手記另存 TXT。
- **典藏畫廊** 在 `gallery/collection.html`，有 48 件公版作品的雙語資料、16 組東西方對讀、色票與筆觸試驗。點選館方連結或開啟局部圖才會連到外部網站。

## 看一筆怎麼畫 · A stroke in four steps

> 石版畫。三筆紅色。第二筆只畫一半。

畫室會在第二筆中途提起來。剩下那一截空白，可能像一句沒有說完的話，也可以只是你要的長度。原句留在手記裡，觀者的讀法可以改寫。

在[典藏畫廊](gallery/collection.html)展開任一件作品的「看一筆怎麼畫」。依序點**底紙、鋪色、定邊、收手**，或退回去看哪裡開始聚墨。右側一成保留給你。可以直接添一筆，也可以加入本機 PNG 手稿。匯出時手稿放在最上層，維持原始像素尺寸。重新整理前記得存檔。

Each of the 48 works has an offline, four-step **simulated** study. The same stage viewer in [MCP Quiet Studio](mcp/README.md#quiet-studio--optional-mcp-apps) keeps pen input inside the view. PNG import and download belong to the local collection. The [v2.2 notes](docs/releases/v2.2.0.md) explain what the tests establish.

## 紙面和館藏 · Paper and brushstrokes

混色使用與 Python 一致的十波段 Kubelka–Munk 算法。鈷藍和黃色疊起來時，會在綠色波段留下反射。初稿的紙紋和滲墨可由 WebGPU 或 WebGL 2 處理。裝置不支援時自動使用 Canvas2D。親手畫的線獨立保存，所有紙紋處理都在它下方完成。

典藏可離線查閱全部 48 件作品。10 件有「載入館方筆觸細節」，點擊才向館方送出一次匿名 CORS 圖片請求。館方能看見網際網路位址，請求不夾帶來源頁、描述、手記或筆跡。放大至四倍都使用同一張圖。離線或無跨站授權時保留原館藏連結。故宮 100 萬像素下載版為 CC0，600 萬像素版依 CC BY 4.0 署名。縮圖沿用來源授權。

The collection fetches no museum images on entry. Open a detail explicitly, then zoom with the slider and pan by touch or keyboard. The browser requests a bounded anonymous image with `no-referrer`. It never retries an opaque image. For the Art Institute of Chicago the gallery spaces requests at least one second apart per open page. The automated link checker includes `AIC-User-Agent` and observes the 60 requests/minute limit. A browser image cannot attach that custom header, and scripted requests with it require a CORS preflight. Tate and other catalog-only records keep a direct link.

The studio uses local Canvas drawing rules. Phrases about colour, position, sound, material and containment guide the composition. Unfamiliar fragments also make marks through their length, characters, recurrence and spacing. For example, the ocean inside a spoon and a spoon inside the ocean have different bounds. The browser accepts up to 600 UTF-16 code units and selects up to 18 motifs across a long passage. The original passage stays whole. A rule-based reader can miss an object, nuance or negation. The sketch and the note are both revisable.

The standalone page needs no account, API key, external font or network service. It keeps drafts in page memory. Download before closing or reloading. Text is absent from the exported PNG. **Speak locally** requires Web Speech with an already available on-device `zh-TW` or `en-US` recognizer and Web Audio. Without them, type as usual. The page never starts remote recognition, installs packs or stores audio. An agent host you choose separately has its own privacy settings.

## 在對話中使用 · Agent Skill

選一種安裝方式即可。所有入口共用 [`skills/atelier/SKILL.md`](skills/atelier/SKILL.md) 和同一套雙語資料。單獨使用 Skill 無須啟動 MCP。

| 用戶端 | 安裝 |
| --- | --- |
| Codex 與支援 Agent Skills 的工具 | `npx skills add bynanci/atelier --skill atelier` |
| Claude Code 2.1.275+ | `/plugin install atelier --marketplace bynanci/atelier` |
| Claude Code CLI | `claude plugin marketplace add bynanci/atelier` 後執行 `claude plugin install atelier@bynanci` |
| Gemini CLI | `gemini extensions install https://github.com/bynanci/atelier` |
| Antigravity CLI | `agy plugin install https://github.com/bynanci/atelier` |

For manual installation, extract `atelier-skill.zip` into the client's skills directory, or copy `skills/atelier/`. Keep the `atelier/SKILL.md` structure and adjacent folders. Instructions and references work without shell access. The installer commands use the repository. Download a release ZIP for a specific version.

**Mode A** starts with a description. For example, send one passage to an agent with the skill enabled.

> 用 Atelier 畫出這段話。爸爸把木椅旁的拖鞋轉向屋裡。我覺得，那是他說歡迎的方式。

The agent can use the client's image tool or give a verbal sketch. A short studio note follows how a person, event, object or pause is seen and how that perspective became a visible choice. Ask for only the picture or only words to omit the commentary. The agent can draw on a relevant painter's life, documented materials and habits. It preserves contradictory details, respects corrections and leaves personal history unknown where the speaker left it open. See [examples in both languages](skills/atelier/references/description-to-painting.md).

**Mode B** translates a painter's decisions into photography, physical painting, editorial layouts or interface design. It covers support, pressure, edges, light, asymmetry and accessible colour. The bilingual collection has 24 East Asian and 24 Western works, balanced within six curatorial groups. These groups are lookup aids for the collection.

## 選用的本機工具 · Optional local tools

Python 3.10+ and the standard library are sufficient for the CLI, the MCP server and the offline builds. The browser tests and release examples use Chrome and a development-only driver. From the repository root, run the commands below.

```bash
# Find one optional painter's note without putting private input in a command argument.
python3 skills/atelier/scripts/query_canon.py --describe - --lang zh

# Browse the canon and translate a palette or material.
python3 skills/atelier/scripts/query_canon.py --emotion solitude_distance --limit 2 --lang both
python3 skills/atelier/scripts/query_canon.py --id kim-jeong-hui-sehando-1844 --format css
python3 skills/atelier/scripts/query_canon.py --id whistler-nocturne-battersea-1872 --format dtcg
python3 skills/atelier/scripts/query_canon.py --id caravaggio-calling-st-matthew-1600 --format tailwind
python3 skills/atelier/scripts/tactile_paint.py --id tohaku-pine-trees-1595 --format svg
python3 skills/atelier/scripts/tactile_paint.py --id tohaku-pine-trees-1595 --format stages --edition 2 > steps.json

# Build the desktop bundle or run the server over stdio.
python3 scripts/build_mcpb.py --verify
python3 mcp/atelier_mcp.py
```

`--describe -` reads until EOF. Pipe a local text file or finish with Ctrl+D on Unix or Ctrl+Z then Enter on Windows. It returns a curatorial note when a cue matches. For no match, `--format json` returns `[]`. Painting and interpretation happen in the studio or the agent.

[Design token starters](examples/design-tokens/README.md) cover native DTCG 2025.10 OKLCH in Style Dictionary ≥5.3.1, the v4 hex adapter, Tailwind v4 and [Figma Variables / TokensBrücke](examples/design-tokens/figma-variables.md). The normative text contrast gate is WCAG 2.1 AA ≥4.5:1. APCA-W3 `0.0.98G-4g` Lc is informational.

The [official MCP Registry](https://registry.modelcontextprotocol.io/v0.1/servers/io.github.bynanci%2Fatelier/versions/latest) lists `io.github.bynanci/atelier`. A client with MCPB support can also install `atelier.mcpb` from the matching [GitHub Release](https://github.com/bynanci/atelier/releases). Release versions and the working tree can differ.

The [MCP server](mcp/README.md) provides four read-only tools, seven resources, five resource templates and three prompts. `atelier_spoken_mirror` takes the description in the existing `feeling` argument. `atelier_query_canon` accepts `description` as an optional lookup. Clients can use stateless MCP `2026-07-28` or legacy `initialize`. See [configuration](mcp/mcp_config.example.json) and [registry metadata](server.json). Build `dist/atelier.mcpb` locally for this checkout. A merge to `main` does not publish a release or update the registry.

## v2.1 · 讓畫面忠於說話的人

> 用木版畫。媽媽的聲音是一顆鮮紅色方塊。雨往上走。

媒材可以寫在原話裡，也可以不寫。展開「落在紙上」下方的「這一筆的質地」，可以讀到這一稿借用了什麼紙、什麼顏料，筆怎麼走，邊緣在哪裡停下來。畫室會保留你指定的色彩和形狀。你的手繪筆跡留在另一層，換用料不會重新處理那一層。

The Skill, MCP prompts and offline studio share [bilingual material directions](skills/atelier/references/material-directions.json). A requested medium overrides a suggested work. Where a reference helps, borrow its handling without importing its subject. For a compact study, run `python3 skills/atelier/scripts/tactile_paint.py --id ma-yuan-angler-1195 --format brief --lang en`. The nine surface treatments work with Canvas2D, WebGL 2 and WebGPU.

[本次研究與重跑方式](evals/visual/README.md) · [12 組新圖的量測表](evals/visual/REPORT.md) · [數值與來源紀錄](evals/visual/results.json)。五項指標經 Holm 校正後均未達統計顯著。跨家族盲評與逐張標記仍待進行。畫室不會把數字當成你表達得好不好的判準。

## v2.0 · 自行選用的工作方式

**靜室** 在宣告支援 MCP Apps 的主機中，查閱典藏或輸出色票時可以直接看見配色。點選一個顏色，只把色碼寫進手記。按「分享手記給模型」才會傳出這段文字。工具收到的原話與觀者讀法分欄放置。主機對原始對話有自己的資料政策。

**[Quiet Studio](mcp/README.md#quiet-studio--optional-mcp-apps)** uses the 2026-01-26 MCP Apps protocol with no SDK or external assets. The server only offers these resources to clients advertising `io.modelcontextprotocol/ui` with `text/html;profile=mcp-app`. Other hosts continue to receive lean text/JSON. The MCPB includes English (US) and Traditional Chinese metadata.

- **[本機語音工具](optional/voice-companion/README.md)** 可用已下載的 Breeze-ASR-25 轉錄台灣華語，或用 Breeze-ASR-26 處理台語。台語輸出採華語漢字，請先核對原意。A local WAV becomes an editable transcript. Only a separate `describe` command feeds the edited words to the canon through stdin.
- **[未完成的 AI 草稿](optional/c2pa-provenance/README.md)** 只適用於由人提供提示的 AI 氣氛草稿。簽署前清除 EXIF 與 GPS，以新檔保存。The local signer uses C2PA 2.5 disclosure fields and labels the result **Atelier Provisional Mirror · Unfinished provisional AI draft**. Its certificate can identify the signer. Ordinary studio exports remain unsigned.

Both companions use separate opt-in environments. Models, credentials, audio and personal drafts stay out of the toolkit. The Skill and MCP server keep their Python standard-library runtime.

## Development and verification

The [contributing guide](CONTRIBUTING.md) lists sync commands, packaging, and tests. The [28 benchmark prompts](evals/spoken-prompts.jsonl) cover direct expression, negative constraints, impossible relationships, visual direction and reference rights. Eight [additional cases](evals/gestures/README.md) exercise hand marks, materials and repeated editions separately. The [current scorecard](evals/benchmarks/BENCHMARK_REPORT.md) separates 28 editorial references from 18 actual browser downloads. The [historical Gemini run](evals/benchmarks/BENCHMARK_REPORT-v1.4.md) uses the original 22 prompts. [Reproduce or contribute a run](evals/benchmarks/README.md). A passing check cannot judge what a painting means to its author.

- [Skill and routing](skills/atelier/SKILL.md) · [artist thinking](skills/atelier/references/artists-and-thinking.md) · [studio notes](skills/atelier/references/emotions/resonances.json)
- [Curatorial RFC](.github/ISSUE_TEMPLATE/curatorial-rfc.yml) · [criteria and museum credits](skills/atelier/references/rights-and-citations.md) · [roadmap](ROADMAP.md)
- Software, skill instructions and tests are available under the [MIT license](LICENSE). Curated art-history text and metadata are [CC BY 4.0](LICENSE). Museum sources keep their own terms. The browser draws original studies and bundles no museum images.
