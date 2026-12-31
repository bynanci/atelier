# Atelier 6.0.0 · 離線畫室

下載單檔的使用者可以直接雙擊 `atelier.html`。用一段話試畫，例如「月亮是紅的……也許是藍的」，再按「逐句看畫」。切換到英語、打開典藏、試筆、回看和儲存都可以離線進行。開啟外部館藏細節需要連線。關閉分頁前請先儲存，私人畫冊沒有加密。

## 從 4.x 或 5.x 升級

保留原安裝與作品，解壓到新目錄。已使用 v5.0.1 的人可沿用 Node 啟動方式，更新檔案路徑。首次測試可用工具包的 `examples/two-days.atelier`，裡面是兩次模擬試筆，日期為虛構。

* **畫室**只需要支援 WebAssembly 的現代桌面瀏覽器。HTML 已內嵌引擎、字詞、紙張、典藏及回看，不需要伺服器或安裝套件。
* **Skill** 請把 `atelier-skill.zip` 解壓到用戶端的技能目錄。解壓後應有 `atelier/SKILL.md`。命令列與 MCP 需要 Node.js 18 或更新版。
* **MCP** 可直接在支援 MCPB 的主機安裝 `atelier.mcpb`，或解壓後將原本 Python 啟動設定換成下方範例。請使用本機絕對路徑，勿同時啟動兩份。此服務唯讀，不會代為儲存個人作品。

```json
{
  "mcpServers": {
    "atelier": {
      "command": "node",
      "args": ["/absolute/path/to/mcp/atelier_mcp.js"]
    }
  }
}
```

## Commands from the extracted toolkit

此版本加入 38 波段光譜 K–M、選配厚釉計算、子句作用域審查、STFT 音訊特徵與停頓 VFR 縮時匯出。完整變更與未完成的硬體驗收見 [v6.0.0 工程記錄](../docs/releases/v6.0.0.md)。

The eight entry points live together under `skills/atelier/scripts/`. Use `node` with the matching `.js` entry. Keep the adjacent `lib-*.js` files. Existing option names, stdin and output formats carry over. The text, PNG, chronicle and notebook paths need no package installation.

```sh
node skills/atelier/scripts/query_canon.js --lang zh --describe "月亮是紅的……也許是藍的"
node skills/atelier/scripts/tactile_paint.js --id fan-kuan-travelers-1000 --edition 0 --export-frames frames
node skills/atelier/scripts/pack_atelier_archive.js verify examples/two-days.atelier
node mcp/atelier_mcp.js --self-test --stdio-smoke-test
```

The remaining commands are `media_transfer.js`, `lint_output.js`, `verify_chronicle_chain.js`, `anchor_chronicle.js` and `export_iiif.js`. To migrate an old command, remove Python-only flags such as `-IS`, then replace its interpreter and script path. Keep original files and choose an unused destination. A verified hash alone cannot prove authorship.

## 選用的試筆和聲音

- 開啟手繪後可先試混色或釉層。套用只改下一筆的用色，取消與復原都不會重算既有手跡。典藏試筆可改看分束筆毫，手繪歷程沿用原始座標和時間。
- 縮時預設靜音。照回放時間輸出自然運筆時，可勾選模擬筆尖聲。手繪、逐筆取樣和 PNG 序列不使用此聲軌。影片檔受瀏覽器編碼器影響，需要逐像素比對時請保存 PNG 和原始歷程。
- `media_transfer.js --audio` 使用短時傅立葉轉換。加 `--legacy-audio` 可重做舊版分析，`--preserve-ma` 會保留低能量區域。`--preserve-marks` 獨立保留原始 SVG 手繪群組。
- [作品封存](../docs/archives.md) 說明如何自願提交時間戳。選配的 [語意實驗](optional/semantic-lint/README.md) 在雙語測試中漏報過多，維持關閉。離線子句審查仍可單獨使用。

## 選用 Rust 工具

從完整工具包解壓後的根目錄挑選需要的項目。只有安裝才呼叫 Cargo。語音和圖片用 Rust 1.91.1 以上，簽章需要 Rust 1.96.0 以上。初次建置可能下載鎖定的套件，已備妥工具鏈和套件快取可加 `--offline`。工具包不附平台執行檔、語音模型或憑證。畫室、Skill 一般查詢和 MCP 不必安裝這些工具。

```sh
node optional/build.js decode voice
node optional/build.js c2pa
```

* **聽寫** 在本機執行 `node optional/voice/voice.js transcribe`。請自備可信任的 whisper.cpp 和多語 GGML 模型。先編輯逐字稿，再執行 `describe`。原本的 Breeze safetensors 需要另存轉換，轉換器可能使用 Python。詳見 [語音說明](optional/voice/README.md)。
* **JPEG 和 WebP** 安裝 [圖片解碼器](optional/decode/README.md) 後，沿用 `media_transfer.js --image` 和 `--video-frames`。建置 libwebp 需要 C 編譯器。
* **本機簽章** 以 `node optional/c2pa/sign_draft.js` 簽署新的草稿副本或從歷程重繪的 PNG。以 `verify_chronicle_chain.js FILE --signed PNG` 驗證後者。憑證身分會隨圖揭露。自簽憑證的信任須另行確認。詳見 [簽署與驗證](optional/c2pa/README.md)。

執行檔安裝在 `optional/bin/`。若單獨安裝 Skill，可將 `ATELIER_NATIVE_DIR` 設為這個可信任目錄的絕對路徑。請勿指向下載區或其他人可寫入的位置。選配工具缺失時該操作會停止，不會自行安裝或改用雲端。

## Building from the source checkout

Use Node 18+, npm and Python 3.10+ for packaging and independent v4 comparisons. Run `npm ci`, `npm run check`, `npm run build`, `npm test` and `python3 v5/tests/install.py` from the repository root. The release candidate is staged in `dist/v5/`. Sources for the shared WebAssembly module live in `engine/`. Run `cargo build --locked --release --target wasm32-unknown-unknown` with Rust 1.91.1 and compare `target/wasm32-unknown-unknown/release/atelier_engine.wasm` with `v5/vendor/engine.wasm`. The release PNG encoder uses zlib 1.3.2, built separately with Zig 0.14.1 via `sh engine/build-deflate.sh`. Both modules are already embedded in distributed programs.

Use `python3 -B v5/tests/descriptions.py` to compare fresh CLI and consecutive MCP responses to the v4 reader. To time complete startups, run `python3 -B v5/tests/benchmark.py --only description --query-rounds 48 --v4-root ../atelier`. Add `--previous-v5 /path/to/extracted/previous-kit` for a three-way comparison. Each run must return the same bytes. The MCP process reuses the public catalogue and cue tables only. Restart it when replacing the kit.

To exercise local workers from the checkout, run `node dist/v5/optional/build.js voice decode c2pa` with Rust 1.96.0 selected and then `node v5/tests/native.mjs`. The signature test uses OpenSSL and temporary credentials. The voice test uses an edited transcript. To check inference, supply your own local model separately. A fresh `npm run build` replaces the staging tree, so keep your private data and installed toolkit elsewhere.

## 匯入限制

`media_transfer.js` 接受一般檔案，單檔最多 24 MiB，每張影像最多 1,600 萬像素。影片描述檔最多 1 MiB，影格路徑限在描述檔目錄內，不跟隨符號連結。最多讀取 12 張影格，合計上限為 64 MiB 和 3,200 萬像素。內建解碼路徑支援 8 位元非交錯 PNG 與 PPM、PGM。JPEG、WebP 使用選配的 atelier-decode，動畫只取第一幀。

SVG 手繪層可以是單純的向量片段或一個 `<g id="your-marks">` 群組。保留原始座標、換行與屬性順序。遇到主動內容、外部連結、樣式表或不支援的 XML 標記會停止輸出，保留來源。
