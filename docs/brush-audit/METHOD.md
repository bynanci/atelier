# 怎麼核對一筆的時間

[看示範與結論](README.md) · [下一版驗收](PLAN.md) · [v3.0.0 原始碼](https://github.com/bynanci/atelier/tree/v3.0.0)

記錄日期為 2026-12-29。基準是正式發行的 `atelier.html`，對應 Git 提交 `1aab1044fbe8`。保留預設第 0 版、作品原有種子、自然運筆、速度與停頓 1×、純畫布、無手繪疊層。48 幅皆納入，東亞及西方各 24 幅。每幅只有一個版本，9 種材料的樣本數從 1 到 17 不等。以下數字是這個版本的描述統計，不能外推為畫家的習慣或觀眾的意見。

## 重跑

### 只核對資料或打包示範

在包含本目錄的儲存庫根目錄執行。這些指令只需 Python 3.10 以上的標準函式庫。新檔名請避開既有檔案。

```sh
python3 -IS docs/brush-audit/check_results.py
python3 docs/brush-audit/pack_demo.py dist/brush-demo.html
# 以目前 checkout 重建。若要重現 3.0.0，直接使用本目錄封存的 ZIP。
python3 docs/brush-audit/pack_demo.py dist/brush-demo.zip
```

第一個指令核對典藏 ID、筆段、語句、影片配對與瀏覽器對照，重算各表數字。它不會重新生成畫面。後兩個指令把本機畫室程式、示範、授權文字與內容安全政策打進單一 HTML，分別輸出原檔及只含該頁的 ZIP。隨附的 ZIP 保留 v3.0.0 當時的畫室程式。之後若 `gallery/` 已改，請以本次審計所在的提交重建及測試示範。以下測量腳本另行鎖定公開發行版。

### 重建原始測量

先下載[完整 v3.0.0 工具包](https://github.com/bynanci/atelier/releases/download/v3.0.0/atelier-3.0.0.zip) 與 [SHA256SUMS.txt](https://github.com/bynanci/atelier/releases/download/v3.0.0/SHA256SUMS.txt)。下例是 Linux / macOS 的執行方式，假定 ZIP 在儲存庫根目錄，`dist/v300` 與輸出目錄尚未建立。

```sh
python3 -m zipfile -e atelier-3.0.0.zip dist/v300
studio=dist/v300/Atelier-3.0.0/atelier.html
audit=docs/brush-audit
python3 -m venv dist/brush-env
. dist/brush-env/bin/activate
python -m pip install -r tests/requirements-browser.txt
python -m playwright install chromium firefox webkit
```

| 檔案 | SHA-256 |
| --- | --- |
| `atelier-3.0.0.zip` | `fea069136bc419071a0beb1e91aeef999506267dbcffe665cca4f6be6a2a3a10` |
| `Atelier-3.0.0/atelier.html` | `456b831ac6cca2c178cc9ba4b33fcd1140c8745c3ecd16f5a457d406b7b4b160` |

[run.py](run.py) 和 [controls.py](controls.py) 會在執行頁面前檢查 HTML 雜湊。只跑動作及文字可安裝 Chromium 後執行第一行，先用范寬做小樣。移除 `--only` 即可跑 48 幅。完整實驗另需本機 PATH 內的 `ffmpeg`、`ffprobe` 和支援 AVC、VP9 編碼的 Chromium。瀏覽器與套件安裝完成後，測量可離線執行。

```sh
python "$audit/run.py" "$studio" dist/fan-test --only fan-kuan-travelers-1000
out=dist/v300-brush
python "$audit/run.py" "$studio" "$out" --movies
python "$audit/decode.py" "$out/video.csv" "$out/mp4" "$out/webm"
mkdir "$out/routes"
python "$audit/controls.py" "$studio" --figures "$out/images" > "$out/routes/chromium.json"
for engine in firefox webkit; do
  python "$audit/controls.py" "$studio" --engine "$engine" > "$out/routes/$engine.json"
done
python -IS "$audit/check_results.py" "$out"
for engine in chromium firefox webkit; do
  python "$audit/test_demo.py" --engine "$engine" --all
done
```

- 本輪環境為 Linux、Python 3.12.14、Playwright 1.62.0、Chromium 151.0.7922.34、Firefox 153.0、WebKit 26.5 和 FFmpeg 7.1.5。部分 Linux 發行版另需 Playwright 對應的系統函式庫。`--figures` 會輸出本目錄三張插圖，字體、畫布後端和 JPEG 編碼會影響外觀。
- 比較數值與控制組的關係。不同影片編碼器、容器時間、字型和 GPU 可能改變位元組。兩次本機測量的共同欄位相同，重跑的 510 列影片統計完全相同。這不保證其他裝置輸出相同的檔案。`check_results.py` 針對這組 H.264 和 VP9 配對，若瀏覽器回退到其他編碼請分開報告。
- [test_demo.py](test_demo.py) 比對同一引擎、相同 `willReadFrequently` 模式下的示範與重新建立的渲染器，涵蓋原始碼版 48 幅主筆最大頓點，以及兩個版本的案例按鈕、單筆播放、跳轉、鍵盤、零等待和 360 px 寬度。三個引擎均通過。WebKit 的離線開關也會阻擋本機檔案，因此採攔截並拒絕 HTTP(S) 的方式。三者均檢查頁面錯誤與對外請求。

## A · 固定研習，改變原話

[controls.py](controls.py) 從三個新瀏覽情境填入[三句虛構描述](README.md)，各自按「讓文字入畫」後選范寬。雜湊取自畫布的原始 RGBA 位元組。三張 1500 × 1620 草稿各異，逐句末圖各自吻合。逐筆畫布在 0、1800、3194、4656、5500、11000、11385 ms 分別吻合。三份下載檔的 SHA-256 都是 `2701c1269ea17be08c5216362749bc17a36638295adb7eeeb136e999cc704039`。這是整份檔案的雜湊，另有一個紀錄內建的封印值。

- [studio.js 的逐句畫面](https://github.com/bynanci/atelier/blob/v3.0.0/gallery/studio.js#L1218-L1244) 取累積物件分步重畫，最後一步複用原畫。原有[分句邏輯](https://github.com/bynanci/atelier/blob/v3.0.0/gallery/reading.js#L606-L616) 可讓修飾句跟著被修飾的物件。
- [開啟逐筆視窗](https://github.com/bynanci/atelier/blob/v3.0.0/gallery/studio.js#L1103-L1111) 時，取已連結的作品，否則由材料或第一筆典藏決定。[回放選項](https://github.com/bynanci/atelier/blob/v3.0.0/gallery/replay.js#L304-L318) 把手稿與研習分開。改了描述也可能改變自動連結的作品，所以本實驗手動固定它。

[measure.js](measure.js) 另以 [28 句](phrases.txt) 驅動 `AtelierReading.compose` 和 `AtelierPrint.draw`，輸出 600 × 648。只在該次輸出的 Canvas 觀察來源尺寸為 640 × 128 的 `drawImage`，呼叫後復原方法。[language.csv](language.csv) 的 `parts` 是各個物件類別及其筆數，`lengths`、`widths` 為變換前的目的長寬，`stamp_ids` 為每個來源筆模 RGBA 的 SHA-256 前 16 個十六進位字元。短 ID 只供對照，其他物件、位置和底紙未計入。

[數詞辨識](https://github.com/bynanci/atelier/blob/v3.0.0/gallery/reading.js#L206-L239) 能在「第二筆」中讀出「二筆」。[半途停下](https://github.com/bynanci/atelier/blob/v3.0.0/gallery/reading.js#L416-L436) 有[專用的回指處理](https://github.com/bynanci/atelier/blob/v3.0.0/gallery/reading.js#L512-L526)，輕重描述卻可能形成新物件，否定片段也可能先被移除。每種材料的[三個預先算好的筆模](https://github.com/bynanci/atelier/blob/v3.0.0/scripts/sync_gallery_data.py#L57-L71) 各用 7 根筆毛、37 個取樣點。[指定筆數繪製](https://github.com/bynanci/atelier/blob/v3.0.0/gallery/paint.js#L1405-L1432) 縮短的是印出整張筆模的長度。此分析僅涵蓋明確點名的筆，其他造形有不同畫法。

## B · 施力、接觸與落墨

[strokes.csv](strokes.csv) 每幅三列，`stage` 1、2、4 是試筆、主筆、點筆。底紙和渲染是材料變化，另在影片表存為 0 和 3。手繪是獨立的第六層。

1. [Python 運動模型](https://github.com/bynanci/atelier/blob/v3.0.0/skills/atelier/scripts/tactile_paint.py#L784-L824) 取 `v = pace × (κ + 0.08)^(-1/3)`，累加移動與停留時間，讓筆壓逐步追隨目標，再乘起收包絡。含墨量和材料另會影響覆蓋。試筆、主筆、點筆各有 16、72、32 個取樣點。
2. [原始 19 筆紀錄](https://github.com/bynanci/atelier/blob/v3.0.0/gallery/chronicle.js#L431-L469) 是 1＋3＋9＋1＋5。自然運筆把同一束筆毛放到共同時鐘。[motion.js](https://github.com/bynanci/atelier/blob/v3.0.0/gallery/motion.js#L11-L126) 核對版本、種子和幾何，符合時用內建動作資料，否則從幾何估時。接觸範圍外每小段最多用 6 ms，範圍內首尾另加漸減的時間。匯入的其他版本不在本次統計內。
3. [contact.js](contact.js) 沿用[生成墨跡的條件](https://github.com/bynanci/atelier/blob/v3.0.0/gallery/brush.js#L60-L83)。同一根筆毛在相鄰兩點皆有覆蓋才算連續接觸，首段取左端、末段取右端。兩者之間，沒有任何筆毛連續接觸的時間合計為 `gap_ms`。這只表示幾何間斷，水色仍能變化。
4. 筆心取各根筆毛以覆蓋量加權的平均座標。小段速度為相鄰筆心距離除以該段時間。選仍接觸且 `dwell` 最大的小段，並列取最早。`relative_speed` 為該段速度除以同筆接觸段速度的中位數。「最大頓點」未必最慢或轉彎最急。[ink.js](https://github.com/bynanci/atelier/blob/v3.0.0/gallery/ink.js#L20-L38) 在整段內依空間位置線性分配接觸時刻，另讓邊緣延遲和展開。`dwell` 已包含在段長內，沒有獨立的原地等待。
5. `start_ms`、`end_ms` 是全片時間，`duration_ms` 是全片長度。`contact_in_ms`、`contact_out_ms`、`turn_ms` 相對於該筆起點。`interval_ms` 和 `interval_px` 指最大頓點小段的時間與距離。`p0 / p_first / p_peak / p_last / p_end` 分別是起點、初觸、峰值、末觸、終點的模擬筆壓。`tail_alpha` 是末觸時覆蓋量最高那根筆毛的值。兩者都用 0–255。
6. 48 筆主筆的最大頓點小段時長中位數是 177.5 ms，內含停留時間的中位數是 78.5 ms。各段首尾距離介於 6.66 與 23.45 px。`adjacent` 計連續兩小段皆接觸且速度非零的次數。速度較快一段達較慢一段兩倍，計入 `jump2`。試筆為 110/444，主筆 122/2,841，點筆 40/1,222。試筆取樣較少，換一根筆毛接觸也會移動筆心。請回看片段再判讀，不能直接把速度差當成卡頓。
7. 48 份原始 JSONL 均能重開、序列化並保持位元組相同。每幅跳轉七次，既有渲染器和新渲染器的 RGB 均吻合。30、60 fps 排程的 96 個末幀均與同版靜態畫面吻合。這些測試只保證所取樣的位置。

### 紙面取樣與敏感度

以[匯出排程](https://github.com/bynanci/atelier/blob/v3.0.0/gallery/recorder.js#L17-L66) 的全片時基取樣，取當前畫格時間滿足 `start ≤ t < end` 的間隔。同筆第一張和該筆開始時比較，之後和前一張比。暫停不計入。`intro8 / outro8 / whole8` 為首 120 ms、尾 120 ms、整段兩端淨差達 8 階的像素數。`tail_max` 是尾窗任一通道差值最大值。`rgb4 / rgb8 / rgb16` 統計至少 6 個像素達指定階差的間隔數。`unchanged` 統計 RGB 完全相同的間隔。

| 段落 | 30 fps 總間隔 | RGB ≥4 | ≥8 | ≥16 | 原始覆蓋 ≥8 | RGB 全同 | 60 fps 的 RGB ≥8 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 試筆 | 1,428 | 1,265 | 1,023 | 434 | 1,167 | 13 | 1,155 / 2,830 |
| 主筆 | 4,507 | 4,430 | 4,350 | 4,170 | 4,380 | 33 | 8,465 / 9,009 |
| 點筆 | 2,268 | 2,187 | 2,124 | 1,969 | 2,105 | 18 | 3,998 / 4,536 |

`raw8` 僅看該筆[未加紋理的覆蓋遮罩](https://github.com/bynanci/atelier/blob/v3.0.0/gallery/ink.js#L75-L98) 增量，排除底稿。RGB 還含紙紋、前層、顏色與濕膜，例如[試筆在主筆前 68% 的時間裡逐漸乾去](https://github.com/bynanci/atelier/blob/v3.0.0/gallery/ink.js#L279-L299)。改變門檻時試筆統計變動很大。60 fps 每步時間約減半，同門檻下的比例不適合拿來選幀率。每格也不能當成獨立觀眾。

既有 [ink.test.cjs](https://github.com/bynanci/atelier/blob/v3.0.0/tests/ink.test.cjs#L109-L138) 檢查范寬、長谷川等伯和維梅爾的主筆是否有更新區域。[eval_gestures.py](https://github.com/bynanci/atelier/blob/v3.0.0/scripts/eval_gestures.py#L28-L33) 量曲率與速度。更新區域可能只含很淡的變化，這次另量畫面與匯出檔。

## C · 影片匯出與解碼

[run.py](run.py) 打開正式回放器，透過匯出介面下載 48 幅 × 兩種格式的 30 fps 影片，另加范寬、馬遠、徐渭兩種格式的 60 fps 影片。三幅用於對照轉彎、極淡試筆與乾筆。匯出前用[同一套 movieFrames](https://github.com/bynanci/atelier/blob/v3.0.0/gallery/recorder.js#L331-L360) 另算來源畫面，亮度取 `round(0.299R + 0.587G + 0.114B)`。

[decode.py](decode.py) 用 ffprobe 核對編碼、尺寸、幀數與顯示時間，再用 FFmpeg 依原始幀序輸出 8 位元灰階。102 支均為 640 × 288，幀數吻合，最大時間戳偏差 0.333 ms。每種表示法各自和前一幀逐像素比較。轉換、量化和編碼都會影響結果，沒有要求來源與解碼畫素逐點相等。

| 30 fps，48 幅合計 | 來源灰階全同 | H.264 全同 | 其中來源有變 | VP9 全同 | 其中來源有變 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 試筆 | 14 | 353 | 339 | 0 | 0 |
| 主筆 | 34 | 109 | 75 | 10 | 2 |
| 點筆 | 18 | 191 | 175 | 0 | 0 |

[video.csv](video.csv) 每支影片五列。`longest_run` 是該段最長連續全同間隔數，倪瓚試筆的 H.264 最長達 9 個間隔（300 ms）。`newly_still` 對齊來源和解碼間隔再計數。`file_bytes` 是整支檔案大小，跨段重複，只取 `stage=0` 加總。30 fps 的 H.264 共 15,823,268 bytes，VP9 共 46,868,521 bytes。

**反向測試。** 每次筆間等待捨去最初 100 ms，排除片尾。兩組各 5,091 個 `rest_intervals`，來源均完全靜止。H.264 解碼有 113 次變化，VP9 有 4,931 次。單一像素差一階就計入 `rest_changed`。這解釋了為何不能依「重複幀最少」替影片評分。下一輪應把筆鋒附近和遠處空白分開量。

## D · 手繪與離線重開

同一組合成手繪點，固定座標、傾角、時間、顏色，將末點以外的壓力由 `p` 換為 `1−p`。畫室和典藏分別看 0、20、80、110、180、260、380、400 ms。三引擎中，每個入口的八對平面圖都相同，兩份檔案不同，3D 幾何也有差異。原因可以從[紀錄](https://github.com/bynanci/atelier/blob/v3.0.0/gallery/chronicle.js#L499-L530)、[畫室 6 px 筆](https://github.com/bynanci/atelier/blob/v3.0.0/gallery/replay.js#L40-L79)、[典藏 3 px 筆](https://github.com/bynanci/atelier/blob/v3.0.0/gallery/brush.js#L229-L242) 和 [3D 帶寬](https://github.com/bynanci/atelier/blob/v3.0.0/gallery/spacetime.js#L101-L107) 核對。保留原線符合產品約定。手繪壓力用 0–1024，不能與模擬筆壓直接相除。

一個稀疏取樣反例是 x=20（200 ms）到 x=140（600 ms）。400 ms 時，線性內插顯示 x=80。加入 560 ms 仍在 x=20 的一點，同一時刻改為 x=20。缺樣時無法確定手實際停了多久。不要憑空替使用者添一段猶豫。

[Chromium](routes/chromium.json)、[Firefox](routes/firefox.json)、[WebKit](routes/webkit.json) 使用同一個發行檔。HTTP(S) 均由本機攔截回應，沒有連上測試網域或實體區網。

| 來源 | 能繪製 | 可儲存並驗證重開 JSONL | 觀察 |
| --- | --- | --- | --- |
| `file://`、`http://127.0.0.1`、模擬 HTTPS | 三者皆可 | 三者皆可 | `crypto.subtle` 可用 |
| 模擬非回送 HTTP（192.0.2.8） | 三者皆可 | 三者皆失敗 | Web Crypto 與 `getCoalescedEvents` 皆不可用，僅 WebKit 暴露 `VideoEncoder` |

[封印程式](https://github.com/bynanci/atelier/blob/v3.0.0/gallery/chronicle.js#L365-L400) 會拒絕無法驗證的紀錄。瀏覽器暴露編碼 API 不保證能用特定編碼器。這些測試也沒有代替平板和實體觸控筆。

### 版本健檢

- `node --test tests/*.test.cjs` 在 Node 18.20.4 得 52 通過、8 失敗。8 項均回報 `Invalid chronicle Web Crypto unavailable`。同版本加 `--experimental-global-webcrypto` 後 60/60。Node 20.20.2、22.24.0、24.22.3 均 60/60。
- `python3 -m unittest discover -s tests` 跑 118 項，115 通過、3 項選配略過。另在隔離環境安裝選配相依後 118/118。典藏驗證、Skill 檢查、五份凍結檔、MCP 自測、stdio 和 `build_mcpb.py --check-server-json --verify` 通過。MCPB 為 254,266 bytes，22 檔。
- 現有筆刷、逐筆、錄影與時空視圖瀏覽器測試通過。逐筆測試在三引擎都覆蓋 48 份末圖及 10,000 個合成取樣。實體整合顯卡、低階手機、真人盲評與跨家族評審保留待測。
