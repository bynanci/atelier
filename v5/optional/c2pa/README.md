# Atelier · 選配離線 C2PA 簽署

只對新副本簽章。原稿、逐筆紀錄與附件不會改寫。請將 ES256 私鑰保留在自己的受限目錄，避開專案與分享資料夾。簽署者的憑證與身分資訊會隨圖公開。這項功能由使用者明確啟用，畫室與 MCP 不會自動執行。

## 安裝

在解開的 v6 完整工具包根目錄執行。需要 Node.js 18+、Rust **1.96.0** 或以上、C 編譯工具與 Perl。使用已安裝的系統 OpenSSL 時可設定 `OPENSSL_NO_VENDOR=1`，並備妥開發標頭與 pkg-config。預設由 SDK 的 OpenSSL 功能編譯隨附版本。僅初次安裝工具鏈及下載 Cargo 相依項目需要網路，已有完整套件快取時可使用 `node optional/build.js --offline c2pa`。

```sh
rustup toolchain install 1.96.0 --profile minimal
RUSTUP_TOOLCHAIN=1.96.0 node optional/build.js c2pa
```

安裝程式會將本機執行檔放在 `optional/bin/`。Windows PowerShell 可先執行 `$env:RUSTUP_TOOLCHAIN='1.96.0'`，再執行 `node optional/build.js c2pa`。僅此選配工具需要新版 Rust。它直接使用鎖定的 [c2pa-rs 0.92.10](https://docs.rs/c2pa/0.92.10/c2pa/)（高於 APSB26-163 修復下限 0.91.1），無需 Python、Pillow 或 c2patool。

## 逐筆紀錄

```sh
node optional/c2pa/sign_draft.js --chronicle study.jsonl \
  --cert ~/Private/chain.pem --key ~/Private/es256.pem --out replay.png
node skills/atelier/scripts/verify_chronicle_chain.js study.jsonl --signed replay.png
```

如有先前另存的 SHA-256，驗證時加上 `--expected-root` 與 64 位小寫十六進位摘要。只檢查未簽章逐筆檔本身的鏈結，無法排除有人重寫整份紀錄後重新封存。

啟動器會指定隨附的 Node 驗證程式與目前執行的 Node 路徑。Rust 只簽署通過驗證後由該程式重繪的 PNG，拒絕同時指定圖片。驗證時會再次檢查鏈結、固定根摘要、逐層來源、簽章、影像綁定、各必要欄位與重繪像素。簽署內容只記錄 `io.github.bynanci.atelier.chronicle` 的結構版本、根摘要、筆數、分組與聲明，無逐筆座標、檔名或提示詞。請注意，根摘要可用於比對已知的紀錄。

`c2pa.actions.v2` 用 [IPTC](https://cv.iptc.org/newscodes/digitalsourcetype/) 的 `algorithmicMedia` 表示模擬試筆，`digitalCreation` 表示程式記下的手繪圖層。第一組是建立，第二組（若有）是編輯。工具不能證明輸入裝置或實際操作者，`physicalInputVerified` 與 `museumOriginal` 均為 `false`。

## 未完成的 AI 氣氛草稿

```sh
node optional/c2pa/sign_draft.js ~/Private/mirror.png --provisional-ai-draft \
  --cert ~/Private/chain.pem --key ~/Private/es256.pem --out ~/Private/mirror-signed.png
```

僅在確定草稿是由人提供提示、模型生成且尚未完成時使用。請勿用於手繪原稿、館藏、完稿或已有來源證明的圖片。支援單張 8 位元 PNG 或 JPEG，輸入上限 80 MiB 及 16,777,216 像素。工具套用 EXIF 方向後以像素重新製作 PNG，保留透明度並捨棄 EXIF、GPS、縮圖、XMP、ICC 與註解。請先轉為 sRGB，並自行檢查畫面中看得見的個資。輸出必須是全新 `.png` 路徑，寫入前會在記憶體驗證簽章與像素。

[Atelier Provisional Mirror 的 C2PA 2.5 欄位](https://spec.c2pa.org/specifications/specifications/2.5/specs/C2PA_Specification.html) 分別記錄動作、模型、監督程度與作品狀態。

- `c2pa.actions.v2` 標明 `trainedAlgorithmicMedia` 與 `allActionsIncluded: false`。
- `c2pa.ingredient.v3` 僅記錄模型的類型與 `inputTo` 關係，省略來源檔、權重和提示詞。
- `c2pa.ai-disclosure` 記錄 `c2pa.types.model` 和 `prompt_guided`。
- `dev.bynanci.atelier.provisional` 標記未完成草稿，`finishedArtwork` 與 `museumOriginal` 均為 `false`。

## 離線驗證範圍

請提供 PEM 憑證鏈（簽署者在前）及配對的 ES256 私鑰。SDK 編譯時停用預設 HTTP 功能，執行時拒絕遠端資訊清單、OCSP、重新導向及網路主機，亦不使用外部時間戳服務。驗證成功會顯示 SDK 驗證規範版本。上述特定欄位由 Atelier 另外比對，完整 C2PA 2.5 認證不在此範圍。以本地自簽根憑證簽發的測試憑證可以通過簽章檢查，`signer trust unverified` 表示簽署者身分未獲信任。離線驗證無法確認即時撤銷狀態、作者身分或聲明真實性。憑證、簽章和實例識別碼會造成不同次簽署的檔案位元組不同，逐筆紀錄根摘要及重繪像素則須一致。

## 測試

在本目錄執行 `cargo +1.96.0 test --locked`。測試需有 `openssl` 命令以在暫存目錄產生一次性測試根憑證與短期簽署憑證。測試涵蓋 PNG／JPEG 方向、GPS 移除、透明度、同意旗標、來源分類、實際簽章、錯誤金鑰及遭修改的根摘要與影像。

## 意願與指紋

`--tdm-policy allowed|notAllowed|constrained` 同時設定 [CAWG v1.1](https://cawg.io/training-and-data-mining/1.1/) 的 `cawg.ai_generative_training`、`cawg.ai_training`、`cawg.ai_inference`、`cawg.data_mining`，預設 `notAllowed`。選 `constrained` 時，Atelier 要求另加 `--tdm-constraint "請事先取得書面同意"`。條件會公開寫入各項的 `constraint_info`，限 1 到 1024 個 UTF-8 位元組，不接受空白或控制字元。此為機器可讀意願訊號，非 DRM 技術鎖。讀到缺少 CAWG 聲明的 v5 紀錄時會顯示 `undeclared`。不建立身分聲明。

只有主動加上下列任一旗標才會嵌入可跨檔關聯的指紋。分享前請考慮隱私，來源離開本機後，第三人也能查找相似影像。

- `--soft-binding dhash64` 使用白底、整數亮度與 9×8 取樣，對應隨附的 `fingerprint.js`。標籤是 `dev.bynanci.atelier.soft-binding`。平坦圖案可能擁有相同指紋。
- `--soft-binding iscc` 以 [iscc-lib 0.8.0](https://docs.rs/iscc-lib/0.8.0/iscc_lib/) 計算嵌入前的乾淨 PNG，將 [io.iscc.v0](https://sbal.c2pa.org/) 寫入 `c2pa.soft-binding`。依 [IEP-0020 草案](https://ieps.iscc.codes/iep-0020/) 使用 256 位元的 Image、Data、Instance 單元。遇到任一 64 位元區段置位不足 8 個的 Image-Code 就略過該單元。軟綁定只供尋找候選內容。此版本不含遠端查找、自動浮水印或截圖復原服務。

驗證會重算選用的指紋、檢查聲明和逐像素比對。即使兩張圖看起來相似也不能取代原本的簽章驗證。
