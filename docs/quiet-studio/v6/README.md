# 紙停了，還是筆停了？ · Atelier v6.0.0

[開啟逐格放大鏡](lens.html) · [畫室指南](../../guide.zh-Hant.md) · [作品封存](../../archives.md)

在工具包中雙擊 `docs/quiet-studio/v6/lens.html`。把滑桿拖進淺褐色區間，再切換「只看變動處」。哪一欄的筆尖還在走？這份對照使用馬遠《寒江獨釣圖》的模擬試筆，保留的是程式推演的運筆，原畫的筆序未知。

**要看清楚細墨，這台測試機上先選 WebM。** 在相同的 1,443 次筆尖移動中，VP9 這組沒有停格。遇到必須保留每一格像素的情況，留存原始紀錄與 PNG 序列。影片只能當作觀看用副本。

以下 **A** 表示這一版實測或規範明文，**B** 表示其他實作或方法的參照，**C** 表示待驗證的推論。數字只適用於列出的輸入、版本與環境。一個筆畫的相鄰幀相互關聯，以下不把每一格當成獨立抽樣，也不據此宣稱真人更喜歡哪一種。

## 怎樣分辨筆頓、紙閃與刻意等候

**A**　[三份試筆](video.csv)取自范寬、馬遠、徐渭的教學歷程。每份各匯出 30、60 fps，畫布 640 × 288。在 Linux Chromium 151.0.7922.34 的單檔畫室中逐格比對繪製前後的整數亮度，再由 FFmpeg 依原顯示時間解碼。量測不會在產品匯出時執行。

- **筆尖停格**　當筆正在行進、原始筆尖周圍 29 × 29 已經改變，解碼後同一小窗卻完全相同，計一次。最長停格累加連續停住的顯示時間。
- **空紙閃動**　原稿左上角以 (16,16) 為中心的同尺寸區域未變，解碼後有任一亮度變動即計一次。表中另列亮度差絕對值的逐像素平均，量尺為 0–255。這是很敏感的數值檢查，沒有視覺可察覺門檻。
- **刻意停頓**　以記錄中的等待區間為準，兩端各略過 1 ms，在名義播放時刻按 PTS 選幀。區間內連續兩次顯示的整張亮度平面不同即計一次，另查區間中間是否多送封包。沒有筆尖移動的時間不會被算為停格。

每列六部片，共 2,045 個影格。採用標準輸出 `scale=1`，另保留 `scale=2` 樣本以便比較。報表中的 bytes 為各檔案實際長度總和。控制組與候選組共用 VFR 排程，對照的是**編碼參數組合**，無法由此單獨估計 VFR 帶來的改善。舊的 [v3.1 記錄](../video-v3.1.csv) 使用不同排程，僅供追溯。

| 編碼條件 | 筆停 / 1,443 | 最長 ms | 紙變 / 1,447 | 紙平均差 | 等候變動 / 1,039 | bytes |
|---|---:|---:|---:|---:|---:|---:|
| [VP9 對照](control.csv) | 0 | 0 | 1,443 | 0.520308 | 0 | 17,880,806 |
| [VP9 Q0](video.csv) | 0 | 0 | 0 | 0 | 0 | 8,203,219 |
| [AV1 對照](control.csv) | 56 | 100 | 52 | 0.023310 | 0 | 2,890,032 |
| [AV1 Q14](video.csv) | 2 | 16.667 | 73 | 0.003728 | 0 | 4,923,420 |
| [H.264 對照](control.csv) | 241 | 216.667 | 45 | 0.019029 | 0 | 1,923,317 |
| [H.264 逐幀獨立編碼，加 detail](h264-detail.csv) | 78 | 183.333 | 0 | 0 | 0 | 6,619,842 |
| [H.264 逐幀獨立編碼，無提示](h264.csv) | 17 | 33.334 | 0 | 0 | 0 | 23,110,978 |

對照組用兩秒關鍵幀間隔、不指定內容提示，AV1 / VP9 用 Q18。實驗依序從[范寬 30 fps 的初篩](sweep.csv)、[三份作品的 Q0 複測](q0.csv)到 [AV1 其他檔位](tune-av1.csv)。VP9 在這一組使用 Q0 後，空紙變動和檔案大小一起下降。AV1 的 Q14 比 Q18 少停筆，但出現細微亮度變動的次數增加。同一作品與幀率下，Q16 與 Q14 產出的檔案逐位元組相同。Q12 與 Q10 也相同，各有 315 次空紙變動。調低 Q 並不保證每項指標都會改善。測試用亮度一致也無法推出 RGB 或原檔位元組一致。

**A**　[馬遠 60 fps 的位元率複測](rates.csv)把 H.264 調到 6、12 和 16 Mbps。固定提示與關鍵幀策略後，三檔連影片檔的 SHA-256 都相同。12 筆紀錄只有 4 份不同的輸出。小畫布改用獨立影格後，再省略 `detail`，三份作品在兩種幀率下的停格都減少，總大小變成 3.49 倍。只在可變位元率 H.264 且像素數不超過 640 × 288 時套用。打開[放大鏡](lens.html)勾選「換成調整後的 H.264」，原本連續停住的 11 格中有 8 格重新出現變化。變化也可能來自編碼雜訊，所以保留了原始亮度與未調整樣本供逐格核對。

**B**　核對相同版本的 [Chromium 151 WebCodecs 實作](https://github.com/chromium/chromium/blob/151.0.7922.34/third_party/blink/renderer/modules/webcodecs/video_encoder.cc#L296-L303)，`detail` 和 `text` 都會選擇螢幕內容。[OpenH264 後端](https://github.com/chromium/chromium/blob/151.0.7922.34/media/video/openh264_video_encoder.cc#L46-L54) 為它選用不同於攝影內容的模式。這提供可驗證的機制解釋，但瀏覽器沒有揭露每次實際使用的編碼器，不能把效果推及其他平台。

### 時間與播放器

**A**　[時間與播放器記錄](video.json)包含匯出路徑、編碼器回報、逐格 PTS 與拖曳取樣。一次保留完整等待區間，下一個動作獨立起筆。檔案時間軸換算採用 [Mediabunny 1.66.8 MP4](https://github.com/Vanilagy/mediabunny/blob/v1.66.8/src/isobmff/isobmff-muxer.ts) 與 [WebM](https://github.com/Vanilagy/mediabunny/blob/v1.66.8/src/matroska/matroska-muxer.ts) 的實際刻度。從結尾反向預留刻度，再正向取最接近的可用時間。無法維持嚴格遞增或需移動達一刻度時停止影片路徑。時序修正只作用於播放副本。

- 1,440 組排程、392,742 個封包。直接毫秒取整有 78 次碰撞，修正後為零，最大偏移 750 µs。三份試筆成品用 ffprobe 查得 MP4 最大誤差 7 µs，WebM 333 µs。
- 兩段 2.015 秒等待與兩次 400 ms 行筆的獨立控制片，共六種影音組合。由 Chromium 編碼，在 Chromium 151、Firefox 153、Playwright WebKit 26.5 各拖曳六次，共 108 次。合成筆尖聲測了 WebM 和 MP4 內的 Opus，畫室按鈕另匯出 41 幀，麥克風請求為零。未測到 AAC 的實機輸出。
- 同一停頓反覆跳轉，Chromium 的 570 × 5 讀回區域個別 RGB 通道最多差 3/255。本輪可讀取的標準化 YUV 樣本最大差為 0，另兩個播放器的 RGB 最大差為 0。這是拖曳取樣，與上表的連續解碼分開解讀。Linux WebKit 的結果不代表 macOS 或 iOS Safari。
- `VideoFrame` 直接接收已設定的 GPU canvas。一般 2D 合成可能需中轉。這兩條路徑均有樣本。[WebCodecs](https://www.w3.org/TR/webcodecs/#videoframe-interface) 沒有提供實體記憶體零拷貝證明。背壓分別限制待編碼輸入與尚未寫完的工作。失敗時仍可匯出本機 PNG。

### 匯出時間與原跡時間

**A**　同一個馬遠試筆以 12 種 H.264 設定重跑，畫面、檔案大小與播放時間都相同，原先 12 個檔案的 SHA-256 卻全部改變。[Mediabunny 1.66.8 的欄位定義](https://github.com/Vanilagy/mediabunny/blob/v1.66.8/src/metadata.ts#L60-L66)說明未指定建檔時間時會讀取當下時鐘。現在匯出明示 `creationTime: null`。[MP4](https://github.com/Vanilagy/mediabunny/blob/v1.66.8/src/isobmff/isobmff-muxer.ts#L282-L290) 將建檔與修改欄位置零，[WebM](https://github.com/Vanilagy/mediabunny/blob/v1.66.8/src/matroska/matroska-muxer.ts#L322-L338) 省略 DateUTC。兩者都沿用作品原本的落筆與等待時間，保留原始 JSONL。

**A**　固定 Chromium 151.0.7922.34 軟體環境，各自從頭匯出八組共 123 支試筆，兩輪的 246 個檔案按組核對，大小與 SHA-256 全部相符。一輪 202,630,399 bytes，計有 69 個不同摘要。六種控制片另行重跑，逐檔比對 `sha256` 與 `repeatSha256`。跨驅動、瀏覽器版本及硬體編碼器的位元組一致性尚無依據。

與[前次量測表](https://github.com/bynanci/atelier/tree/2f00ad2f73690713a4d08438c5ec324108a76f56fb72a313c116adf64667f4ce/docs/quiet-studio/v6)的原檔比對時，另以 ffprobe 逐一查核 41,795 個封包的內容摘要、長度、PTS、DTS、持續時間與旗標，全數相符。WebM 省下 11 bytes 的建檔時間。Q0 組最後一支 AV1 檔另少了 12 bytes，檢查 MP4 的 `stsc` 索引是從 12 筆變成 11 筆，樣本內容及播映時間都沒變。

### 在編碼前抓出黑畫面

**A**　同一台 Linux 主機上的兩個軟體 GPU 環境給出不同結果。Chromium 151.0.7922.34 的 GPU 直送 WebM 在第 1、3、1 秒讀到的紅色通道是 255、0、255。Chromium 156.0.8078.79 可以產出合法的容器，初次測試卻連白紙都變成黑色。[第二個環境的重測](video-fallback.json)顯示，修正後的 GPU 直送會在繪製作品前中止，有 2D 原始畫面的畫室則能完成匯出。兩個環境都再故意讓 GPU 複製失效，改用 2D 後，六個時間點的粗線、細線與空紙仍符合原稿。這些觀察只適用於本次驅動、啟動選項和瀏覽器組合。

**A**　匯出會先以相同尺寸和實際選中的編碼器，試編黃、藍兩個不對稱色塊，再用 [VideoDecoder](https://www.w3.org/TR/webcodecs/#videodecoder-interface) 解碼，僅讀取測試色塊的中心。每個 RGB 通道容許相差 32，超限、無法解碼或順序不一致都放棄 GPU 路徑。這是攔截整片黑畫面、畫面停滯及色頻對調的粗略門檻，細筆的保真度另用上表量測。檢查不讀取作者的像素，亦不修改呼叫者的 GPU 畫布。

**A**　瀏覽器可宣告支援一種設定，實際編碼或封裝仍可能失敗。先查 `isConfigSupported` 與 `canEncodeVideo`，再短編碼並封裝驗證。MP4 依序嘗試 AV1、H.264、VP9，WebM 依序 VP9、AV1。各自先試 `quality` 與逐幀量化，再試可變位元率。[VP Codec Binding](https://www.webmproject.org/vp9/mp4/#codecs-parameter-string) 要求選填色彩欄位成組出現，採 `vp09.00.10.08`。量化索引意義依 [VP9](https://www.w3.org/TR/webcodecs-vp9-codec-registration/)、[AV1](https://www.w3.org/TR/webcodecs-av1-codec-registration/) 和 [AVC](https://www.w3.org/TR/webcodecs-avc-codec-registration/) 而異。這些規範不保證某個裝置能編碼。

## 兩種不能混在一起的精度

**A**　[混色誤差](colour.json)以 [spectral.js 3.0.0](https://www.npmjs.com/package/spectral.js/v/3.0.0) 的實作輸出作參照，採 D65、CIEDE2000 與單位權重。先用 [Sharma、Wu、Dalal 的 34 組標準案例](https://hajim.rochester.edu/ece/sites/gsharma/ciede2000/) 正反向確認色差計算。從 48 份色盤取出 189 個相異 RGB 色，每對取 10%、25%、50%、75%、90%，共 88,830 個樣本。

| 演算法 | 相同 8-bit 色碼 | 平均 ΔE00 | 第 95 百分位 | 靛青與黃各半的 ΔE00 |
|---|---:|---:|---:|---:|
| 舊版重播混色 | 2,148 | 7.9603 | 31.7371 | 25.1089 |
| 新版顯式混色 | 88,830 | 0 | 0 | 0 |

`#1B3A8A` 與 `#E8C547` 各半得到 `#639459`。兩端的 8-bit 色碼直接保留。中間比例以 380–750 nm 共 38 個波段估算反射率，取值限制在 0.004–0.996，按明度及比例平方加權合併 K/S。罩染另以雙程吸收和折射率 1.48 的介面反射估算，厚度零時返回原色。實驗確認的是**與指定軟體模型的一致性**。由 RGB 推回光譜有多解，這份數據無法預測一支真實顏料的反射率或老化狀態。

**A**　紙面運算有另一個誤差來源。相同微量沉積在 `rgba16float` 留下 0.120013 單位的殘留，在 8 位元路徑則為 0。使用 [WebGPU 格式能力表](https://www.w3.org/TR/webgpu/#plain-color-formats)所列儲存與讀取能力，`float32-filterable` 只列為本機診斷。實際建置管線失敗才改用 8 位元、WebGL2 或 CPU。互動畫室會避開軟體運算介面卡，這些診斷不外傳。

- 既有 640 × 288 網格保留。雙倍模式依比例與記憶體限制決定實際尺寸。第二輪後，1920 × 1080 的半精度工作緩衝配置估算為 199,065,600 bytes（約 189.84 MiB），前兩輪為 192,737,280 bytes，不含驅動程式、整個分頁或瀏覽器的額外開銷。
- [測速原始樣本](gpu.json)來自 Chromium 軟體轉譯器 SwiftShader。暖機 30 步，後續 120 步逐步等待佇列完成，單步中位數 3,040.7 ms，第 95 百分位 4,297.4 ms，一次完整讀回 451.8 ms。此測試有其他程序共享 CPU，數據用於揭露失效風險，不能據此推算實體 GPU 的速度。實體跑法會拒絕缺少裝置識別或只提供軟體轉譯器的環境。
- 模擬筆毫把下壓與放開分開計時，按濕度延長回彈，沿筆向和橫向分別計算拖曳。毛束各自耗墨，離紙即斷開。厚度由模擬沉積的壓力、覆蓋率、毛束分岔與媒材決定，水墨保持平面。中央差分與光澤只影響顯示。
- 手繪不經過上述模型。相同的手繪圖層在撤銷重做與 3D 回到平面時，繪製和重播用相同的 [Canvas 2D 讀回設定](https://html.spec.whatwg.org/multipage/canvas.html#concept-canvas-will-read-frequently)，避免改用另一個光柵化器。逐位元組比對涵蓋歷程、附件和既有匯出。不同瀏覽器之間的畫布光柵化仍可能不同。

## Windows 實機首測

**一台實機，兩筆觀測，兩筆都未達 1080p 門檻。** 測試者使用同一台 Windows 桌機與 AMD Radeon RX Vega 11，在前景離線執行 [`18a4020` 的實機頁](https://github.com/bynanci/atelier/blob/18a4020a32d9570505b725eb5ff6d8868b4b6be03063f54a539a90c92f88a79e/docs/quiet-studio/v6/device-bench.html)。具體型號來自測試者的報告，[矩陣](hardware-matrix.json)保留瀏覽器回報的 `AMD GPU`。下表以毫秒列出各格式暖機 30 步、連續 120 步的結果，未發生裝置中斷。

| 瀏覽器 | 1080p 格式 | p50 | p95 | 完整讀回 | 驗收 |
|---|---|---:|---:|---:|---|
| Chrome 159.0 | rgba16float | 29.2 | 36.2 | 180.2 | FAIL |
| Chrome 159.0 | rgba8unorm | 27.9 | 31.3 | 12.2 | 對照 |
| Edge 159.0 | rgba16float | 36.9 | 44.9 | 205.6 | FAIL |
| Edge 159.0 | rgba8unorm | 28.5 | 33.0 | 11.3 | 對照 |

兩個瀏覽器的 WebM VP9 + Opus 都通過 6/6 次跳轉，最大停頓偏差 0 ms，RGB 通道最大差 6。測試者另回報兩者的 AAC 編碼能力查詢均未通過（`mp4a.40.2`、48 kHz、單聲道、64 kbps），因此 MP4 + AAC 未進入跳轉測試。主線的 MP4 + Opus 成功播放，仍須單獨驗證 AAC。

**另測的較小網格。** 測試者在主線 `d293a54` 以相同的半精度計時函式另測 1280 × 720，Chrome 的 p50 / p95 為 12.4 / 14.5 ms，Edge 為 11.4 / 13.8 ms。這些數值只描述模擬單步，不推估畫室幀率，也不列入 1080p 矩陣。在這台機器上可先用預設網格，匯出有聲控制片時優先試 WebM。

**半精度讀回。** 首步理論水量為 `180 × (1 − 0.06) − 2 = 167.2`。著色器先除以 255 存入半精度紋理，讀回再乘以 255。此區段可表示值的間距是 `255 / 2048`。實機回報 167.0947265625，SwiftShader 對照為 167.21923828125，恰好分居理論值兩側。舊有的固定誤差 ±0.08 只接受後者。新版精度檢查只接受相鄰兩個編碼，微量沉積 0.12 另用自己的間距，8 位元對照仍須精確讀回 167 與 0。此修正不改變實機計時、著色器或發布判定。

## Windows 第二輪與後續修正

**同一台 RX Vega 11，兩輪共四筆觀測，合格裝置仍為零。** 第二輪使用 [724d1cb 的離線頁](https://github.com/bynanci/atelier/blob/724d1cbc8f742242d1efe6ba25f24d9a4c5aafde5136581c7ed812449a86216c/docs/quiet-studio/v6/device-bench.html)。表中時間為毫秒，四組各暖機 30 步、量測 120 步，均無裝置中斷。兩輪的[原始數值](hardware-matrix.json)依內容排序。第二輪矩陣的 SHA-256 為 `ad39eb16e41c218d0bd516ffb5dca652c35083d0ac5d630a65c4df311c7c328c`。

| 瀏覽器 | 1080p 格式 | p50 | p95 | 完整讀回 | 驗收 |
|---|---|---:|---:|---:|---|
| Chrome 159.0 | rgba16float | 28.5 | 33.0 | 146.3 | FAIL |
| Chrome 159.0 | rgba8unorm | 28.2 | 30.6 | 14.2 | 對照 |
| Edge 159.0 | rgba16float | 30.4 | 37.9 | 159.6 | FAIL |
| Edge 159.0 | rgba8unorm | 28.3 | 32.1 | 10.4 | 對照 |

測試者確認前次修正的精度檢查已在原機通過。兩個瀏覽器半精度讀值都是 167.0947265625，微量殘留 0.11995196342468262。Python 3.11 與 3.12 安裝檢查都已通過。WebM + Opus 各完成 6/6 次跳轉，停筆偏差 0 ms，RGB 通道最大差 6。MP4 + AAC 仍停在筆聲階段，沒有跳轉。前兩輪畫室與計時核心相同，兩輪之間的延遲變化無法證明演算法提速。

### 下輪怎麼比

- 新版將 D2Q9 的九個方向在產生著色器時展開，維持原本的累加次序、邊界反射與九個水量分量。已有水墨或新供給時，跳過檢查周圍是否完全乾燥的額外讀取。
- 半精度整幅读回改為每批最多 540 列，1080p 從九批減至兩批。每個半精度碼的顯示值只需換算一次。原始半精度狀態繼續供下一步使用。單步計時不含讀回時間。
- 請在同台電腦、相同瀏覽器與電源模式下，以舊版、新版、新版、舊版交錯量測。保留全部結果，檢查 p50、p95、讀回時間及播放欄。新程式在 RX Vega 11 尚待實測。日常可先試畫室的 640 × 288 或 1280 × 576 網格。
- 開發者可從原始碼根目錄執行 `python3 v5/tests/compare_wet.py 舊版/atelier.html dist/v5/atelier.html`，使用已安裝的 Playwright Chromium 與兩份可信任的本機檔案。此對照只用 SwiftShader，檢查兩種格式在五種網格的 140 步原始狀態與顯示位元組，另測 192 × 108 單步與 1920 × 1080 讀回。禁止將這些時間匯入實機矩陣。

### 本機軟體對照

[原始樣本與兩版畫室的 SHA-256](wet-comparison.json)來自同一個 Linux 環境的 Chromium 151 SwiftShader。A 為 `724d1cb`，B 為本次修正版。兩種格式的五種網格各跑 14 步，每步比對原始狀態和顯示位元組，140 步全數一致。另以 ABBA 順序測單步，每輪暖機 6 步再測 24 步。讀回採 ABBA、BAAB 兩組順序，每輪先讀 3 次再測 24 次。表中為每版全部樣本的中位數，單位為毫秒。

| 軟體測試 | 每版樣本 | A | B |
|---|---:|---:|---:|
| 192 × 108 半精度單步 | 48 | 25.25 | 14.60 |
| 192 × 108 8 位元單步 | 48 | 23.75 | 10.45 |
| 1920 × 1080 半精度讀回 | 96 | 244.95 | 157.00 |
| 1920 × 1080 8 位元讀回 | 96 | 27.95 | 40.95 |

最後一項變慢。8 位元讀回程式維持單次映射，原始樣本中 A 與 B 的四分位距幾乎完全重合（A：Q1 20.25 / Q3 65.20 / IQR 44.95 ms；B：Q1 20.40 / Q3 65.20 / IQR 44.80 ms）。在 Linux Chromium 159.0.8154.6 SwiftShader 覆測 `724d1cb`（A）對新版展開 D2Q9 + `16×4` + 乾格略過（B），140/140 狀態與顯示位元組一致：`192×108` 半精度單步 `12.500 → 7.800 ms`（IQR `1.700 / 2.450`）、8 位元單步 `7.550 → 4.100 ms`（IQR `1.650 / 0.400`）、`1920×1080` 半精度讀回 `200.200 → 152.000 ms`（IQR `8.000 / 6.250`），而 `1920×1080` 8 位元讀回為 `11.500 ms`（IQR `1.350`）對 `11.750 ms`（IQR `2.150`，兩側各 10/96 次 `≥40 ms` 尖峰）；同版本 `HEAD` 對 `HEAD` 空白對照亦測得 `12.050 ms`（IQR `5.300`）對 `12.300 ms`（IQR `5.000`，各 6/96 次尖峰）。分階段剖析（`n=56`）顯示 `alloc`（中位 0.1 ms）、`copy`（中位 6.8 ms、最大 8.9 ms）與 `unmap`（0.0 ms）皆平穩，`182.1 ms` 尖峰中有 `174.5 ms`（95.8%）來自 `staging.mapAsync`（Dawn/SwiftShader IPC 與 CPU 排程雜訊），確認 8 位元讀回路徑無實質回退。這裡的單步只用小網格，不能推算 1080p 實機延遲或畫室幀率。正式門檻只採新版離線頁在實機完成的全尺寸量測。

## 實體硬體回報方式

1. 雙擊 [device-bench.html](device-bench.html)，按「開始測試」，讓視窗保持在前景。請各找一台實機，優先用安裝在 Mac 上的 Safari 26 以上，以及 Windows 或 Linux 桌面瀏覽器。頁面不讀作品、不用麥克風，也不傳送資料。
2. 展開「查看將要儲存的內容」，自行決定是否下載並分享 JSON。只含作業系統系列、瀏覽器回報的版本、GPU 名稱或系列、量測和播放結果。作業系統版本字串可能被瀏覽器凍結或簡化，因此不會猜測實際安裝版。軟體轉譯、無法辨識的 GPU 或未完成的測試只能供診斷。請勿手動補值。
3. 維護者從原始碼根目錄使用 Node.js 18 以上匯入。下列第一行會更新[正式矩陣](hardware-matrix.json)，僅限實機報告。輸入也可換成另一份非空的 `atelier.hardware-matrix.v1`。整批逐筆檢查，任一筆不合規就不寫入。相同觀測會去重，合法但效能未達標的紀錄會保留。測試資料只能使用臨時目錄。

```sh
node v5/tests/ingest-device-evidence.mjs --ingest atelier.device-bench.v1.json --out docs/quiet-studio/v6/hardware-matrix.json
node v5/tests/ingest-device-evidence.mjs --check docs/quiet-studio/v6/hardware-matrix.json
node v5/tests/ingest-device-evidence.mjs --check docs/quiet-studio/v6/hardware-matrix.json --require-ready
```

兩種 1920 × 1080 格式各暖機 30 步、測 120 步，每步等待 GPU 佇列完成，讀回另計。以 `rgba16float` p50 判定。8 ms 以內為 `PASS_1080P`，超過 8 至 16 ms 為 `RECOMMEND_720P_CAP`，超過 16 ms 或裝置中斷為 `FAIL`。若採用建議上限，正式版本說明應明列 1280 × 720。未完測、軟體轉譯或欄位錯誤會退出 2，不寫入矩陣。

控制片用兩次 2.015 秒停筆與兩次 400 ms 行筆。逐一檢查 MP4（AV1 或 H.264 加 AAC）和 WebM（VP9 加 Opus），靜音播放後各隨機跳轉六次，固定亂數種子方便複測。另行解碼檢查兩段筆聲與靜音，沒有測到喇叭。核對停筆時的播放頭、實際筆畫及黃藍色塊，容許偏差為 40 ms 和每個 RGB 通道 32 階。缺少編碼器或解碼器時不算通過。

AAC-LC 依序探測 48 kHz 單聲道 64、96 kbps 與雙聲道 128 kbps，再試 44.1 kHz 單聲道 96 kbps 與雙聲道 128 kbps。WebCodecs 和封裝器都接受設定之後，還要實際完成影片、解碼每個聲道並播放驗證。雙聲道使用同一份本機合成的筆聲。畫室可用 MP4 + Opus 備援，實機頁只接受真正的 AAC。

新版 JSON 的 `wetfield1080p.shaderProfile` 與 `wetfield8bit.shaderProfile` 會附上封閉詞彙著色器標籤（目前為 `d2q9-unrolled-16x4-dryskip`），方便同機重測對照舊版未標記紀錄；`playback.mp4Stage` 和 `webmStage` 只會記錄固定階段代碼。依序為影片編碼器 `encode`、色塊 `colour`、無可用音訊設定 `profile`、筆聲編碼及封裝 `audio`、筆聲解碼及停頓 `decode`、播放 `play`、跳轉 `seek` 或通過 `passed`。`mp4AacProfile` 只記錄所選設定的「Hz/聲道數/bps」，無適用設定時為 `null`。請使用新版匯入器，舊版 v1 報告可原樣匯入，缺少的階段或著色器標籤不會補猜。

兩台裝置都要符合跳轉與色差門檻。彙總值取通過播放檢查的格式中最大的偏差。若兩種格式都失敗，報告保留已取得的偏差值供診斷，這台裝置不能計入發布驗收。

`--check` 允許格式正確的空表並顯示 `PENDING`。正式建立 v6.0.0 Release 前，`--require-ready` 會在證據不足時退出 1。依跨平台規格，兩台實機都須達 `PASS_1080P` 或 `RECOMMEND_720P_CAP`，一台為 macOS Safari 26 以上且通過 MP4/AAC，另一台為 Windows 或 Linux，且每台至少一種影片格式完成六次跳轉。重測同一 GPU 型號不增加台數。報告沒有裝置識別碼，請在審查時確認來源互相獨立。若出現 `RECOMMEND_720P_CAP`，須在正式版本說明加入解析度上限，再切版。

## 一道語意判斷何時應該停下來

**B**　第一層參考 [ConText](https://pmc.ncbi.nlm.nih.gov/articles/PMC2757457/) 的觸發詞、終止詞與歸屬判斷，以及 [CheckList](https://aclanthology.org/2020.acl-main.442/) 的行為測試。例句「我不會診斷你，但你患有憂鬱症」在轉折後重新判斷。隱喻、作者引述以及明確拒絕診斷的句子要各自測試。作品的年代與典藏機構也必須能歸屬到提及的作品。

**A**　CLI 自測有 27 組中英正反對照。「你曾說你患有憂鬱症」保留為轉述，「不用畫碼頭，你有憂鬱症」中的後句仍會被攔截。禁止某個畫面元素的要求只作用於列舉的元素。明示「不要寫」時，清單可包含整句。英文的 a depression in the clay 可指陶土凹痕，前面明說 clinical 時仍受診斷規則檢查。

**A**　30 筆既有對抗句先驗證規則，再用獨立的 264 筆合成短句量第二層能否補漏。後者全部通過第一層，繁中及英文各含 72 筆允許手記、30 筆隱性診斷與 30 筆強迫樂觀。固定蘊含門檻 0.90，模型在 CPU 本機執行。點選模型可查看版本、檔案摘要、原始分數與個別判定。

| 模型 | 誤攔允許手記 / 144 | 找到間接違規 / 120 | 是否適合自動啟用 |
|---|---:|---:|---|
| [MiniLM 量化](semantic-q8.json) | 0 | 0 | 否 |
| [MiniLM 全精度](semantic-fp32.json) | 0 | 4 | 否 |
| [mDeBERTa 量化](semantic-mdeberta.json) | 0 | 1 | 否 |

預設要求每一語言誤攔率不超過 5%，單側精確上界也不超過 5%，兩個風險各自的召回率都至少 80%。假設案例獨立，每語言 72 例零誤攔，取 α=0.025，二項上界 `1−0.025^(1/72)` 約 4.994%。合成短句可能互有關聯，不能把它當成真實使用者的風險估計。

[門檻敏感度](semantic-sensitivity.json)對各語言和風險分別選擇這批資料最有利的切點，遵守同一誤攔上限。即使如此，四格中最佳的一格也只找到 19/30，低於要求的 24/30。[裝置對照](semantic-controls.json)也顯示軟體 WebGPU 有分數漂移。**第二層維持關閉**，權重不進入核心。校準失敗時不把私人手記交給模型。若換模型或改寫假設句，需要另一批未參與調整的案例重新驗證。

## 聲音留白與原跡

**A**　以 256 或 512 點 Hann 視窗、半窗步距分析頻譜，質心與平坦度描述頻率分布。正向頻譜通量的局部峰值加上 55 ms 間隔，避免把一個脈衝重複計次。`ma_ratio` 另用不重疊的 10 ms 時段按實際樣本數計算，尾端補零不會延長停頓。合成控制音訊測到每秒 4 次起音、60% 靜默，高頻案例質心為 4,000.43 Hz。這些特徵控制筆向與空紙，不推測說話者的情緒或身分。**B**　可對照 Müller 的 [STFT 教材](https://www.audiolabs-erlangen.de/resources/MIR/FMP/C2/C2_STFT-Basic.html)及[頻譜變化偵測](https://www.audiolabs-erlangen.de/resources/MIR/FMP/C6/C6S1_NoveltySpectral.html)。

`--preserve-ma` 讓低能量處不再填滿細筆，`--preserve-marks` 保留原始 SVG 群組，`--legacy-audio` 可重現舊版音訊轉譯。三位不同畫家的模擬試筆會攜帶完全相同的手繪群組。當事人沒有提出的事物不會被填進那段無聲的時間。

## 一份證明各自能說什麼

**A**　[畫冊與收據的操作](../../archives.md)列出離線檢查與需要連線的步驟。四件事需要分開判斷。

| 使用者要確認的事 | 工程檢查 | 限制 |
|---|---|---|
| 手上的檔案是否仍與保存時相同 | 重新計算歷程、附件、封存清單與另存的 SHA-256 | 同一人可重新產生本機清單，獨立保存摘要很重要 |
| 收據是否對應這份歷程 | [OpenTimestamps](https://github.com/opentimestamps/python-opentimestamps/blob/master/opentimestamps/core/timestamp.py) 的 detached v1 結構、32-byte 根資料的雜湊與收據摘要 | 待確認收據不代表區塊時間。只有選配用戶端驗證成功且高度符合，才標示已確認 |
| 作品可能如何產生 | [C2PA 2.5](https://spec.c2pa.org/specifications/specifications/2.5/specs/C2PA_Specification.html) 的獨立來源與動作記錄，區分人手原跡、模擬試筆和未完成的 AI 氣氛草稿 | 自簽憑證只能核對該金鑰的簽署。跨平台身分關聯預設關閉 |
| 是否願意讓作品用於訓練與推論 | [CAWG 1.1](https://cawg.io/training-and-data-mining/1.1/) 四個用途的機器可讀設定 | 預設 `notAllowed` 表達意願，不會技術性阻止複製 |

選用 `dhash64` 時只用 Atelier 標籤。`iscc` 依[已登錄的演算法](https://sbal.c2pa.org/)與 [IEP 0020 草案](https://ieps.iscc.codes/iep-0020/)建立軟連結。此處只在本機做候選比對，未經查證的相似性不能當作真偽或作者身分的證明。測試用私鑰現場產生，沒有向公開日曆送出作品，也沒有做真實區塊確認。

## 從原始碼重跑

在 Git checkout 根目錄執行。開發環境先準備 Node.js、Python 3.10+、`tests/requirements-browser.txt`、對應 Playwright 瀏覽器及 FFmpeg 含 ffprobe。本輪採 Node v18.20.4、FFmpeg 7.1.5 與上列 Linux 瀏覽器。安裝開發套件及取得參照實作時可能需要連線，開啟成品或查閱樣本不需要連線。

```sh
npm ci
npm run build --prefix v5
python3 -B v5/tests/test_ink_artifacts.py
node --test v5/tests/video-evidence.test.mjs v5/tests/semantic-lint.test.mjs v5/tests/colour-distance.test.mjs
node v5/tests/colour-distance.mjs /path/to/spectral.js
node v5/tests/semantic-sensitivity.mjs
python3 v5/tests/studio_v6.py
python3 v5/tests/video_v6.py --inspect --matrix --gpu-reference --out measurements/players
python3 v5/tests/video_v6.py --inspect --loopback-controls --out measurements/second-browser
python3 v5/tests/ink_video.py --playwright measurements/auto
python3 v5/tests/ink_video.py --playwright measurements/avc --avc
python3 v5/tests/ink_video.py --playwright measurements/detail --avc --detail
python3 v5/tests/ink_demo.py --playwright measurements/detail measurements/auto measurements/avc --out measurements/lens.html
python3 v5/tests/ink_sweep.py --playwright measurements/control --control
python3 v5/tests/ink_sweep.py --playwright measurements/sweep
python3 v5/tests/ink_sweep.py --playwright measurements/q0 --confirm
python3 v5/tests/ink_sweep.py --playwright measurements/tune-av1 --tune-av1
python3 v5/tests/ink_sweep.py --playwright measurements/rates --rates
python3 v5/tests/verify_ink_runs.py measurements
python3 v5/tests/ink_replay.py measurements --out measurements/replay.html
```

在 `ink_video.py`、`ink_sweep.py` 與 `ink_demo.py` 加上 `--playwright` 會使用 `tests/requirements-browser.txt` 指定的 Playwright 所搭配的 Chromium。首次安裝可執行 `python3 -m playwright install chromium firefox webkit`。`--gpu-reference` 使用鎖定的 Playwright Chromium，要求 GPU 直送與中轉都通過，畫室按鈕從單檔 `file:` 測試。第二條影片命令使用 PATH 中的 Chrome 或 Chromium，透過攔截的本機路徑開啟同一份 HTML 生成的典藏頁，沒有對外連線。在哪條路徑偵測到失敗由當下的環境決定。

輸出請用新目錄。要比較兩輪，將上述八組試筆命令的輸出目錄從 `measurements/` 改成 `repeat/` 再跑一次，然後執行 `python3 v5/tests/verify_ink_runs.py measurements repeat`。驗證器核對兩份表格及 246 個影片檔實際的長度與 SHA-256。`ink_demo.py` 省略 `--out` 時會和這份樣本逐位元組核對。調整瀏覽器、色彩轉換、媒體編碼器或封裝版本都可能改變影片或檔案摘要。先核對環境、時間戳與量測窗口，再解讀差異。`studio_v6.py --benchmark` 保留給實體 GPU，`--software-benchmark` 只作軟體診斷。模型實驗與權重摘要請見原始碼的 `v5/optional/semantic-lint/README.md`，工具包內對應 `optional/semantic-lint/README.md`。

`ink_replay.py` 只需要 Python 標準庫與 `auto`、`avc`、`detail` 三組裡的四個馬遠 60 fps 原檔。它先核對大小、SHA-256 與放大鏡來源，再把影片裝進一份可離線開啟的 `replay.html`。換編碼時會停在原播放位置。瀏覽器無法播放某一種影片時，仍可檢查內嵌的亮度取樣。播放器以秒跳轉，精確的逐格比較請用放大鏡。

**C**　下一個可證偽的問題是，較少停格是否真的使人更容易認出自己筆尖的轉折。先由創作者挑選一段自願提供的筆跡，保留原始版本，另在本機隨機交換兩份編碼副本的左右位置。把「哪段像我的手」「無法分辨」「都不像」和「想保留哪一段空白」分開記錄。若辨識未改善、選項主要跟畫面位置有關、或新增的筆毫遮住原跡，就保留手繪與原始回放，不把模擬模式設成預設。本輪尚無真人結果。
