# atelier · 心裡的畫

一句話就能開始。可以是昨天發生的事、說到一半的念頭，也可以是互相矛盾的顏色和聲音。畫得像不像，可以由說話的人自己判斷。

> 星期三是濕的。樓梯往海底長。媽媽的聲音是一顆紅色方塊。

![三段原話落在同一張紙上。水色先暈開，樓梯穿過海面，最後紅色方塊在水邊顫動。](docs/wednesday.webp)

**創作手記 · 一種讀法**　這裡寫到媽媽，我先聽見一個人，接著才看見形狀。「媽媽的聲音是一顆紅色方塊」讓一個轉眼就會消失的聲音有了四個角。再讀「星期三是濕的」，那些邊緣就顯得格外分明。

這三張圖來自工作台的「逐句看畫」。那四個角的意義留給說話的人。描述裡沒提到的往事，Atelier 不替人補上。

*Atelier turns words into a painting and a short account of how it came to be. Start with a memory, an impossible relation or a handful of sounds. No art vocabulary, questionnaire or mood selection is needed. The reading belongs to a viewer. The final judgment belongs to the speaker.*

## 直接作畫 · Browser studio

從 [GitHub Releases](https://github.com/bynanci/atelier/releases/latest) 下載已發布的完整工具包，解壓縮後開啟 `atelier.html`。開發版可直接打開 `gallery/index.html`，或執行 `python3 scripts/build_studio.py` 產生單檔。請在關閉前保存作品。

[繁中使用說明](docs/guide.zh-Hant.md) · [v4 離線示範](docs/quiet-studio/atelier-v4-demo.zip?raw=1) · [短片與實驗](docs/quiet-studio/README.md) · [v3.0 對照](docs/brush-audit/README.md)

> 兩筆，第一筆重，第二筆很輕。第二筆停在一半，別補完。

- **看這一筆** 讓你回到這張草稿，慢看筆尖怎麼落下、怎麼收。可明說一到三筆。**逐句看畫** 可回到改口前的紅月。說「也許是藍的」，月緣會試一小段藍。
- **創作手記** 分開原話、觀者的讀法與紙上的選擇。可改寫自己的讀法。修改原話或另畫一版時，手繪層獨立保留。
- **研習與手繪** 可選看材料試筆、自己的落筆時間或 [3D 時間軸與離線縮時](docs/chronicle.md)。**紙上課** 並排兩種運筆，**紙上尺度** 可校尺、[按實際尺寸印局部](docs/scale.md)。

Open `gallery/index.html` offline. Paint in Traditional Chinese, English or both. Save a 1500 × 1620 PNG and a separate TXT note. The local reader uses words, positions, spacing and recurrence. It keeps the full passage within 600 UTF-16 units, draws up to 18 motifs and can miss a nuance or negation. Optional dictation needs an installed on-device language pack. Check the transcript before painting.

[Paper lessons](lessons/README.md) pair four additional museum records outside the 48-work canon. [v6.0.0 upgrade notes](docs/releases/v6.0.0.md) · [v4.1.1 performance](docs/releases/v4.1.1.md) · [v4.1.0 experiments](docs/releases/v4.1.0.md)

## 紙面和館藏 · Paper and brushstrokes

v6.0.0 工具包以 Rust/Wasm 提供 38 波段 Kubelka–Munk 混色與 Beer–Lambert 釉層。濕畫場可漸進使用 WebGPU、WebGL 2 或 Canvas2D。手繪筆跡保留在獨立資料層。典藏含 48 件作品、16 組對讀與四步材料研習。

The [collection](gallery/collection.html) loads no museum imagery on entry. For ten works a click requests an anonymous, bounded IIIF detail without a referrer. The museum sees your IP address. Other records link to their catalogues. No tracking, account or external fonts.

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

The 4.x source-checkout commands below use Python 3.10+ and the standard library. The v5.1 release candidate uses Node.js 18+ for its CLI and MCP; build its complete offline package with `npm ci` and `npm run build`, then verify the MCP bundle with `python3 scripts/build_mcpb.py --check-server-json --verify`. Browser tests and release examples use Chrome and a development-only driver.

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

## 畫冊與手記 · Private studies

「研習與手繪」可選聽紙面摩擦聲、看水分如何散開，或按日期[存成畫冊](docs/archives.md)。在支援 MCP Apps 的靜室裡，翻頁只需公開頁碼。按「分享這一刻」會送出作品編號與步驟，勾選後才附上最後一筆的座標。

[Brush experiments](docs/quiet-studio/README.md) · [Earlier visual studies, local voice and draft signing](docs/earlier-studio.md). All are optional. Studio files stay local until you choose to share them.

## Development and verification

See [contributing](CONTRIBUTING.md), the [28-prompt scorecard](evals/benchmarks/BENCHMARK_REPORT.md), [gesture controls](evals/gestures/README.md) and [offline reader study](evals/brush-trial/README.md). The [legacy baseline](evals/benchmarks/BENCHMARK_REPORT-v1.4.md) covers 22 prompts.

- [Skill and routing](skills/atelier/SKILL.md) · [artist thinking](skills/atelier/references/artists-and-thinking.md) · [studio notes](skills/atelier/references/emotions/resonances.json)
- [Curatorial RFC](.github/ISSUE_TEMPLATE/curatorial-rfc.yml) · [criteria and museum credits](skills/atelier/references/rights-and-citations.md) · [roadmap](ROADMAP.md)
- Software, skill instructions and tests are available under the [MIT license](LICENSE). Curated art-history text and metadata are [CC BY 4.0](LICENSE). Museum sources keep their own terms. The browser draws original studies and bundles no museum images.
