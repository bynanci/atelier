# atelier · 心裡的畫

一句話就能開始。可以是昨天發生的事、說到一半的念頭，也可以是互相矛盾的顏色和聲音。畫得像不像，可以由說話的人自己判斷。

> 星期三是濕的。樓梯往海底長。媽媽的聲音是一顆紅色方塊。

![三段原話落在同一張紙上。水色先暈開，樓梯穿過海面，最後紅色方塊在水邊顫動。](docs/wednesday.webp)

**創作手記 · 一種讀法**　這裡寫到媽媽，我先聽見一個人，接著才看見形狀。「媽媽的聲音是一顆紅色方塊」讓一個轉眼就會消失的聲音有了四個角。再讀「星期三是濕的」，那些邊緣就顯得格外分明。

這三張圖來自工作台的「逐句看畫」。那四個角的意義留給說話的人。描述裡沒提到的往事，Atelier 不替人補上。

*Atelier turns words into a painting and a short account of how it came to be. Start with a memory, an impossible relation or a handful of sounds. No art vocabulary, questionnaire or mood selection is needed. The reading belongs to a viewer. The final judgment belongs to the speaker.*

## 直接作畫 · Browser studio

從 [GitHub Releases](https://github.com/bynanci/atelier/releases/latest) 下載完整工具包，解壓縮後開啟 `atelier.html`。不需安裝 Python。參閱[繁中使用說明](docs/guide.zh-Hant.md)。

To work from source, open `gallery/index.html` in a modern browser. For a single file, build locally with Python 3.10 or newer.

```bash
python3 scripts/build_studio.py
```

- **`dist/atelier.html`** 包含工作台與典藏。打開檔案，輸入自己的描述，按「讓文字入畫」。也可以直接試畫頁上的例子。支援繁體中文、英文和混寫。
- **逐句看畫** 按描述的順序回看各段如何影響畫面。這是對畫面變化的示範。多個片段可共存，無須替它們編一個合理的情節。
- **創作手記** 保留原話，另寫一種觀看的角度和落筆的取捨。有合適的線索時，附一位畫家的經歷、作品和出處。「改寫」可以留下自己的看法，原讀法也能另行展開。
- **修改原話** 或「另一版」會保留親手加的筆跡和改寫的手記。「另起一幅」再送出新描述時會換一張紙。下載畫稿是 1500 × 1620 PNG，原話和手記另存 TXT。
- **典藏畫廊** 在 `gallery/collection.html`，有 48 件公版作品的雙語資料、16 組東西方對讀、色票與筆觸試驗。點選館方連結或開啟局部圖才會連到外部網站。

The studio uses local Canvas drawing rules. Phrases about colour, position, sound, material and containment guide the composition. Unfamiliar fragments also make marks through their length, characters, recurrence and spacing. For example, the ocean inside a spoon and a spoon inside the ocean have different bounds. The browser accepts up to 600 UTF-16 code units and selects up to 18 motifs across a long passage. The original passage stays whole. A rule-based reader can miss an object, nuance or negation. The sketch and the note are both revisable.

The standalone page needs no account, API key, external font or network service. It keeps drafts in page memory. Download before closing or reloading. Text is absent from the exported PNG. Device dictation and any AI client you choose have their own privacy settings.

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

# Build the desktop bundle or run the server over stdio.
python3 scripts/build_mcpb.py --verify
python3 mcp/atelier_mcp.py
```

`--describe -` reads until EOF. Pipe a local text file or finish with Ctrl+D on Unix or Ctrl+Z then Enter on Windows. It returns a curatorial note when a cue matches. For no match, `--format json` returns `[]`. Painting and interpretation happen in the studio or the agent.

The [official MCP Registry](https://registry.modelcontextprotocol.io/v0.1/servers/io.github.bynanci%2Fatelier/versions/latest) lists `io.github.bynanci/atelier`. A client with MCPB support can also install `atelier.mcpb` from the matching [GitHub Release](https://github.com/bynanci/atelier/releases). Release versions and the working tree can differ.

The [MCP server](mcp/README.md) provides four read-only tools, seven resources, five resource templates and three prompts. `atelier_spoken_mirror` takes the description in the existing `feeling` argument. `atelier_query_canon` accepts `description` as an optional lookup. Clients can use stateless MCP `2026-07-28` or legacy `initialize`. See [configuration](mcp/mcp_config.example.json) and [registry metadata](server.json). Build `dist/atelier.mcpb` locally for this checkout. A merge to `main` does not publish a release or update the registry.

## Development and verification

The [contributing guide](CONTRIBUTING.md) lists sync commands, packaging, and tests. The current [28 evaluation prompts](evals/spoken-prompts.jsonl) cover direct expression, negative constraints, impossible relationships, visual direction and reference rights. The [current scorecard](evals/benchmarks/BENCHMARK_REPORT.md) separates 28 editorial references from 18 actual browser downloads. The [historical Gemini run](evals/benchmarks/BENCHMARK_REPORT-v1.4.md) uses the original 22 prompts. [Reproduce or contribute a run](evals/benchmarks/README.md). A passing check cannot judge what a painting means to its author.

- [Skill and routing](skills/atelier/SKILL.md) · [artist thinking](skills/atelier/references/artists-and-thinking.md) · [studio notes](skills/atelier/references/emotions/resonances.json)
- [Curatorial RFC](.github/ISSUE_TEMPLATE/curatorial-rfc.yml) · [criteria and museum credits](skills/atelier/references/rights-and-citations.md) · [roadmap](ROADMAP.md)
- Software, skill instructions and tests are available under the [MIT license](LICENSE). Curated art-history text and metadata are [CC BY 4.0](LICENSE). Museum sources keep their own terms. The browser draws original studies and bundles no museum images.
