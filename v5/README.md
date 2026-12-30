# Atelier 5.0.0 · 離線預覽版

下載單檔的使用者可以直接雙擊 `atelier.html`。用一段話試畫，例如「月亮是紅的……也許是藍的」，再按「逐句看畫」。切換到英語、打開典藏、試筆、回看和儲存都可以離線進行。開啟外部館藏細節需要連線。關閉分頁前請先儲存，私人畫冊沒有加密。

## 從 4.x 升級

保留原安裝與作品，另解壓到一個新目錄。這是給試用者的候選建置，通過正式版驗收前請繼續保留 [v4.1.0](https://github.com/bynanci/atelier/releases/tag/v4.1.0)。首次測試可用工具包的 `examples/two-days.atelier`，裡面是兩次模擬試筆，日期為虛構。

* **畫室**只需要支援 WebAssembly 的現代桌面瀏覽器。HTML 已內嵌引擎、字詞、紙張、典藏及回看，不需要伺服器或安裝套件。
* **Skill** 請把 `atelier-skill.zip` 解壓到用戶端的技能目錄。解壓後應有 `atelier/SKILL.md`。另外使用命令列時，需要 Node.js 22 或更新版。
* **MCP** 可直接在支援 MCPB 的主機安裝 `atelier.mcpb`，或解壓後將原本 Python 啟動設定換成下方範例。請使用本機絕對路徑，勿同時啟動兩份。此服務唯讀，不會代為儲存個人作品。

```json
{
  "mcpServers": {
    "atelier": {
      "command": "node",
      "args": ["/absolute/path/to/mcp/atelier_mcp.mjs"]
    }
  }
}
```

## Commands from the extracted toolkit

The seven entry points live together under `skills/atelier/scripts/`. Use `node` with the matching `.mjs` entry. Keep the adjacent `lib-*.mjs` files. Existing option names, stdin and output formats carry over. The text, PNG, chronicle and notebook paths need no package installation.

```sh
node skills/atelier/scripts/query_canon.mjs --lang zh --describe "月亮是紅的……也許是藍的"
node skills/atelier/scripts/tactile_paint.mjs --id fan-kuan-travelers-1000 --edition 0 --export-frames frames
node skills/atelier/scripts/pack_atelier_archive.mjs verify examples/two-days.atelier
node mcp/atelier_mcp.mjs --self-test --stdio-smoke-test
```

The remaining commands are `media_transfer.mjs`, `lint_output.mjs`, `verify_chronicle_chain.mjs` and `export_iiif.mjs`. To migrate an old command, remove Python-only flags such as `-IS`, then replace its interpreter and script path. Keep original files and choose an unused destination. A verified hash alone cannot prove authorship.

Local speech recognition, C2PA signing or credential verification, and optional Pillow image decoding retain their Python environments. These integrations are outside the regular Node runtime. Media codecs, microphones and GPU acceleration depend on the device. Use PNG frames when movie encoders are unavailable.

## Building from the source checkout

Use Node 22+, npm and Python 3.10+ for packaging and independent v4 comparisons. Run `npm ci`, `npm run check`, `npm run build`, `npm test` and `python3 v5/tests/install.py` from the repository root. The release candidate is staged in `dist/v5/`. Sources for the shared WebAssembly module live in `engine/`. Run `cargo build --locked --release --target wasm32-unknown-unknown` with Rust 1.91.1 and compare `target/wasm32-unknown-unknown/release/atelier_engine.wasm` with `v5/vendor/engine.wasm`. The release PNG encoder uses zlib 1.3.2, built separately with Zig 0.14.1 via `sh engine/build-deflate.sh`. Both modules are already embedded in distributed programs.

## 匯入限制

`media_transfer.mjs` 接受一般檔案，單檔最多 24 MiB，每張影像最多 1,600 萬像素。影片描述檔最多 1 MiB，影格路徑限在描述檔目錄內，不跟隨符號連結。最多讀取 12 張影格，合計上限為 64 MiB 和 3,200 萬像素。內建解碼路徑支援 8 位元非交錯 PNG 與 PPM、PGM。JPEG、WebP 可選用 Pillow。

SVG 手繪層可以是單純的向量片段或一個 `<g id="your-marks">` 群組。保留原始座標、換行與屬性順序。遇到主動內容、外部連結、樣式表或不支援的 XML 標記會停止輸出，保留來源。
