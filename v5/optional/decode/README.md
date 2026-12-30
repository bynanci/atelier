# atelier-decode

這是 v5 媒材轉譯的選配解碼器。JPEG 使用純 Rust 的
[libjpeg-turbo-rs 0.10.2](https://docs.rs/libjpeg-turbo-rs/0.10.2/) 標量解碼。
WebP 透過 [libwebp-sys 0.14.5](https://docs.rs/libwebp-sys/0.14.5/) 靜態連結隨 crate 提供的 libwebp 1.6.0。
兩項依賴僅供這個獨立程式使用。執行時不需要 Python、Pillow、網路或系統的影像函式庫。

## 建置與測試

在此目錄使用 Rust 1.91+ 與本機 C 編譯器。首次建置先下載鎖定依賴。已有 Cargo 快取時可省略第一行。

```sh
cargo fetch --locked
cargo test --locked --offline
cargo build --release --locked --offline
target/release/atelier-decode --max-pixels 221 < tests/fixtures/baseline.jpg > frame.bin
```

若自行建置，請將 `ATELIER_NATIVE_DIR` 指向包含 `atelier-decode`（Windows 為 `atelier-decode.exe`）的絕對目錄。
例如在此目錄執行 `export ATELIER_NATIVE_DIR="$PWD/target/release"`。使用工具包安裝到 `optional/bin/` 時可省略此設定。

## 與 Node CLI 的介面

* 標準輸入只接收一份 JPEG 或 WebP，最多 24 MiB。程式不開啟使用者提供的路徑。
* 解碼前限制像素數為 `min(N, 16_000_000)`。JPEG 另限 100 次掃描與 256 MiB 的解碼記憶體估算值。只接受 8 位元 JPEG，要求檔尾 EOI 標記，WebP 要求 RIFF 宣告長度與輸入相符。部分舊解碼器可容忍的殘缺或附加資料會遭拒絕。
* 成功時輸出寬、高（各一個大端序 `u32`），再輸出由上到下逐列排列的 8 位元 RGB，每個像素 3 bytes。保留原始方向，不套用 EXIF 旋轉、ICC 色彩轉換或透明度混色。動畫 WebP 只取合成後的第一幀。
* 超出像素上限時回傳 3，輸入無效或讀寫失敗時回傳 2。呼叫端只應接受結束碼 0 且總長度恰為 `8 + 3 × width × height` 的結果。

## v4 相容性基準

`tests/fixtures/` 是 17 × 13 的合成 RGBA 測試圖。每個座標的四個通道依序是
`29x + 13y`、`47x + 3y`、`5x + 31y`、`61x + 23y` 各自對 256 取餘數。
JPEG 涵蓋帶 EXIF 方向 6 的基線、漸進式和 CMYK。WebP 涵蓋無損透明通道及兩幀有損動畫。

每份 `.rgb` 都是在 Pillow 13.0.0（libjpeg-turbo 3.2.0、libwebp 1.6.0）用 v4 的
`Image.open(...).convert("RGB").tobytes()` 取得的固定參考。漸進式與基線 JPEG 共用相同參考。
測試直接啟動 Rust 執行檔，逐位元組比對標頭和 RGB，另檢查超額、截斷、損毀與參數錯誤。
