# Atelier v4.1.1 效能實驗 · Replay and distribution

**建議保留 Python 標準庫與 Canvas2D。** 先消除重複落墨，范寬 19 幀的匯出中位數就從 7.65 秒降到 3.46 秒。Rust 紙紋實驗還能省 0.91 秒，足以作為大量匯出的候選方案。這次沒有把編譯器、原生程式或 Wasm 裝進畫室、Skill 或 MCP。

[原始數據](results.json) · [比較基準 v4.1.0](https://github.com/bynanci/atelier/tree/v4.1.0) · [使用說明](../../docs/releases/v4.1.1.md)

## 等待發生在哪裡

在同一台 Linux x86-64 機器交錯測量六輪。下表列中位數，時間越短越好。每輪用新的 Python 3.12.14 程序，使用 `fan-kuan-travelers-1000` 第 0 版。MCP 計時涵蓋伺服器準備單件公開研習的 `_app_work`，不含主機介面與傳輸。

| 工作 | v4.1.0 | v4.1.1 | 另接 Rust 紙紋實驗 |
| --- | ---: | ---: | ---: |
| 產生研習資料 | 145.0 ms | 105.3 ms | — |
| MCP 首次準備研習 | 140.8 ms | 108.0 ms | — |
| MCP 同程序重開同件研習 | 135.6 ms | 5.3 ms | — |
| 從作畫紀錄產生 19 幀 PNG | 7.647 s | 3.456 s | 2.543 s |

舊版為每個前綴從頭重畫，19 幀要做 41 遍筆毫遮罩和 6 遍底色。新版逐筆取原始覆墨的最大值，做 17 次新增筆毫的累積，底色只鋪一次。炭粉和紙紋每幀從未加工的遮罩計算，避免上一幀的暈染滾入下一筆。手繪層維持自己的順序。匯出時間包含 PNG 壓縮和雜湊，不含寫入磁碟。Rust 版另含啟動程式、跨程序複製和關閉的時間。

MCP 最多暫存 48 筆從本機典藏讀得的公開記錄和對應資料。每次解碼出新的回應，資料更新即換鍵。只有啟用 MCP Apps 且取用研習才會計算。私人描述和手繪輸入都不作為鍵或值。

## 何處值得用 Rust

| 同一批 96 張 640 × 288 遮罩 | 六輪中位數 | 實驗產物 |
| --- | ---: | ---: |
| Python 紙紋函式 | 7,379.6 ms | 已含在 Skill |
| Rust 原生程式，含啟動與管線 | 391.1 ms | 332,048 bytes，單一 Linux 架構 |
| JavaScript，Node 24.22.3 | 424.2 ms | 已含在畫室 |
| Rust → Wasm，Node 24.22.3 | 278.0 ms | 3,350 bytes |

每件作品取粗、細兩張完整遮罩，已包含回筆的底痕。四條路徑的 17,694,720 個輸出位元組完全一致。測試只替換炭粉與紙紋運算，覆墨、疊色、手繪與 PNG 編碼保持原路徑。Rust 1.91.1 使用 `opt-level=3` 與 LTO。原生檔再用 zlib 9 壓縮仍有 164,523 bytes，現有 MCPB 距 256,000 bytes 上限只有 2,108 bytes。這是外加此實驗程式的成本，並未建置整套 Rust 伺服器。

Wasm 樣本包含來回複製，另計首次編譯與實例化 4.38 ms。每張遮罩平均省約 1.52 ms。這是 Node 的完整遮罩測量，瀏覽器逐筆回看還能只更新局部，沒有把這個差值套到整張畫或手機。若要提供獨立加速版，先在目標機器驗證整批匯出、跨平台安裝及每幀一致性。

## 離線畫室

Chromium 151.0.7922.34，停用 GPU，時間包含構圖和 Canvas2D 紙紋。每案暖機一次再交錯六輪，不含存檔與雜湊。比較相同後端、輸入、尺寸與版次。

| 1500 × 1620 | v4.1.0 | v4.1.1 |
| --- | ---: | ---: |
| 這裡我自己來。 | 699.7 ms | 543.5 ms |
| 月亮是紅的……也許是藍的。 | 783.6 ms | 758.2 ms |
| 一隻鯨魚。海裡。 | 1,073.7 ms | 956.4 ms |

另測九種媒材各兩種版次與寬度，合計 21 組 RGBA 雜湊逐案一致。月亮兩組的時間有重疊，無法據此保證每次都更快。紙紋處理原需一份 9,720,000 bytes 畫布副本。九個預設媒材依最大位移各延遲 4–12 列回寫，只需 24,000–72,000 bytes 的輸出緩衝區。此數字不含原畫布、噪聲格點與瀏覽器其他配置。

### Wasm 在畫室能省多少時間

用 Chromium 151 在本機合成 48 件 640 × 288 研習靜態圖，只在隔離頁面中替換紙紋函式。每輪從已解開的資料開始，建立四個圖層、合成與讀回 RGBA。未計入啟動、Wasm 首次編譯或雜湊。三次測量各暖機一輪、交錯六輪，四層合成輸出完全相同。

| 48 件合成的中位數 | JavaScript | Rust → Wasm | 縮短 |
| --- | ---: | ---: | ---: |
| 單獨執行 | 1,845 ms | 1,677 ms | 9.1% |
| 單獨執行複測 | 1,780 ms | 1,702 ms | 4.4% |
| 同時執行其他本機測試 | 3,874 ms | 3,784 ms | 2.3% |

Wasm 在兩次單獨執行的六輪中分別快四輪、兩輪，在同時跑其他測試時快三輪。用時範圍重疊，這一台機器的結果不足以支持在所有裝置預設啟用。逐筆局部更新與手機仍待實測。

## 下載大小

| 檔案 | v4.1.0 bytes | v4.1.1 bytes | 減少 |
| --- | ---: | ---: | ---: |
| 完整工具包 | 19,792,917 | 16,594,032 | 16.2% |
| 單檔 atelier.html | 2,016,682 | 1,580,435 | 21.6% |
| 離線示範 ZIP | 989,076 | 907,259 | 8.3% |
| atelier-skill.zip | 315,707 | 307,371 | 2.6% |
| atelier.mcpb | 254,681 | 253,892 | 0.3% |
| 畫室內的 study-data.js | 726,122 | 337,235 | 53.6% |

各列有包含關係，不可相加。以 [v4.1.0 工具包](https://github.com/bynanci/atelier/releases/download/v4.1.0/atelier-4.1.0.zip) 的三組公開 PNG/TXT 作固定輸入，兩包都含 159 個項目。八張公開 PNG 的濾波掃描列和解碼後 RGBA 均相同。壓縮僅限打包清單中的公開圖版與範例，兩款印章也只調整壓縮。創作者另存的檔案、原跡、畫冊與附件不經此步驟。

另在同一個 Chromium 151 開啟兩版單檔畫室，重新下載的三張 PNG 和三份手記逐位元組相同。用新下載的範例打包為 16,594,028 bytes。比較 v4.1.0 發布檔的預存圖與當次重畫的 v4.1.0 圖，拖鞋有 15 個像素不同、星期三 4 個、鯨魚 18 個。這 37 個差異的確切環境成因尚未確認。固定輸入打包與重新繪圖分開計算。

公開研習的首點仍用絕對座標，後續整數差每軸加 128 存一個位元組。時間保留小端序毫秒，力道、收尖與停頓各保留原值。展開後包含手記的完整 JSON 與 v4.1.0 相同。首次打開一件研習才解碼。未改動 `chronicle/v1` 或歷史 Git 物件。

## Reproduce locally

Run from this checkout. Use a trusted v4.1.0 checkout for comparison. The ordinary application needs none of these optional benchmark tools.

```sh
git worktree add --detach ../atelier-4.1.0 v4.1.0
python3 -IS evals/performance/replay.py --baseline ../atelier-4.1.0
python3 -IS evals/performance/replay.py --all
runner="$PWD/evals/performance/replay.py"
(cd ../atelier-4.1.0 && python3 -IS "$runner" --all)
```

The two `--all` runs hash all 48 public motion packets, canonical log bytes and 912 PNGs in work ID order. Compare `sha256` on the same interpreter and zlib build. The individual frame tests also check decoded pixels across strides, the wash boundary and the first pen overlay. A mismatch in the timed comparison stops the run.

The opt-in trial needs Rust with the `wasm32-unknown-unknown` target and Node. It builds both binaries in a temporary directory. The browser test uses [the existing Playwright environment](../../tests/requirements-browser.txt) and a local Chrome or Playwright Chromium. Neither experiment requires network access after setup.

```sh
python3 -IS evals/performance/replay.py --baseline ../atelier-4.1.0 --rust --rounds 6
python3 evals/performance/browser.py ../atelier-4.1.0 --rounds 6
python3 evals/performance/layers.py
```

The 96-plane microbenchmark discards the first batch and alternates order. Replay rotates the order of the three variants. See [the native and Wasm kernel](texture.rs), [the Node comparison](texture.cjs), [the isolated Python runner](replay.py), [the Canvas2D comparison](browser.py) and [the 48-study browser experiment](layers.py). Timings describe this machine and workload. Pixel and byte parity are the acceptance criteria.
