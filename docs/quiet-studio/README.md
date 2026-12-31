# 筆尖停下時 · Atelier 的離線實驗

[v6 逐格放大鏡](v6/lens.html) · [試驗方法、數據與限制](v6/README.md)

打開放大鏡，按「慢放 0.1×」。馬遠模擬試筆的畫布、H.264 和 VP9 各自與上一格比較。取消「只看變動處」可查看原始亮度。整份實驗可離線操作。

[從畫室開始](../guide.zh-Hant.md) · [v3.0.0 對照組](../brush-audit/README.md) · [人類觀察計畫](../../evals/brush-trial/README.md)

## 這一輪月亮 · One moon, three readings

[離線畫室與試驗包](atelier-v4-demo.zip?raw=1) · [雙語對照與主持人說明](../../evals/meaning/README.md)

![同一輪月亮的三幅等大局部。左邊全藍，中間的紅月左下緣有兩截藍，右邊的紅藍各占一片。](meaning.png)

| 從左往右 | 原話 | 在「逐句看畫」裡 |
| --- | --- | --- |
| 改口 | 月亮是紅的。不對，改成藍色。 | 原位從紅轉藍，保存時只看見藍月。 |
| 猶豫 | 月亮是紅的……也許是藍的。 | 在省略號停住。再前進一步，才碰一下邊緣。 |
| 並存 | 月亮是紅的，同時也是藍色。 | 顏色分開留在同一個輪廓裡。 |

解開 demo，打開 `atelier.html`。在第一幅按兩次「上一幅範例」就到「也許是藍的」。按「帶入範例」後改幾個字，看看哪一段話改變了哪一筆。「去與回」裡可以看一筆怎麼保留兩個方向。若說「不要畫燈」，回看也不會補出那盞燈。原話、觀看者的試讀和自己留下的文字可分開查看。圖片不帶原文，手記會包含原文。

上圖用 `python3 evals/meaning/compare.py` 擷取 Canvas2D 第 0 版、寬 1000 像素的畫紙，每張取左上角 (436,143) 起的 400 × 400 像素。來自畫室自己的筆模，沒有使用館藏掃描圖。像素比對限定同一個引擎和後端。

The three crops read “The moon is red. No, make it blue.”, “The moon is red… maybe blue.” and “The moon is red, and also blue.” In the studio choose **By passage**. Step back to see what was affirmed before a correction. An explicit exclusion applies to every step. **Out and back** uses one lifted brush for two wishes.

The separate, voluntary `meaning-trial.html` in the demo kit (or `evals/meaning/trial.html` in the full toolkit) compares an author's own descriptions with matched visual controls. Only anonymous counts can be downloaded. The human study is pending. The 120 bilingual development cases check structural expectations only.

## 把紙留給創作者 · Leave the next stroke to the artist

從鯨魚往前翻三次，帶入「筆停在半路」。在同一張紙上試著寫「兩筆，第二筆我來畫」。第一筆留在原位，空出的位置由你決定怎麼用。

[三幅試筆與驗收紀錄](leave-the-paper.md) · [Compare the same area of the three drawings](three-choices.png)

## 先看兩張紙

[v4 離線畫室](atelier-v4-demo.zip?raw=1) · [無聲短片](paper.mp4?raw=1) · [兩組紙上課](../../lessons/README.md)

[![兩邊都是港口的燈。左邊的筆尖在相遇前提起，右邊的暖色疊在一道暗色上。](paper-2.png)](paper.mp4?raw=1)

解開 demo 後直接打開 `atelier.html`。不用帳號，不必上傳。「紙上課」裡的兩張紙共用一個時鐘。左邊的亮處靠提早收筆留出來。右邊先等一層暗色乾了，再把暖色疊上去。停在同一秒，兩張紙要等的地方不一樣。

影片第一段以半速看「第二筆停在一半」。約第 7 秒開始看港口兩盞燈，第 15 秒換成影子和轉彎的公車。後兩段直接使用紙上課的筆毛時間與順序。全片 23.64 秒，共 1,182 幀。這四張練習是原創的，沒有取用館方影像。畫面上的文字是發想，練習聚焦在留白、疊色和力氣的方向。

「研習與手繪」裡的「跨日畫冊」可讀入 `two-days.atelier`（完整工具包放在 `examples/`）。兩次模擬研習使用虛構日期。可以分別回看，或印在兩頁紙上。詳見[畫冊與保存](../archives.md)及[實體尺寸](../scale.md)。`spacetime-check.html` 供本機測 3D 繪圖，無自動回傳。

## 一筆之內 · Compare two brush movements

用瀏覽器打開 demo 裡的 `pressure.html`，或完整工具包的 [`docs/quiet-studio/pressure.html`](pressure.html)。不用輸入文字。切換「力道」「停頓」「起筆」「收筆」「留白」，選九種材料中的一種。上下兩筆共用同一個時間軸。按 Home 從頭開始，方向鍵移一毫秒，End 看終點。試著在「停頓」看見一筆先停住，另一筆多走了一段，最後兩筆重合。

This sheet compares the actual seven-bristle masks and the contact clock before the studio adds scenery or surface effects. Paper texture and ink colour stay fixed. Change the template to see how a dry break affects the last loaded part of a turn. Press Play to start. Nothing moves on its own.

## v3.1 · 在自己的草稿上看那一筆

在畫室寫下「兩筆，第一筆重，第二筆很輕。第二筆停在一半，別補完。」按「讓文字入畫」，再按「看這一筆」。拖動時間軸。第二筆行經的前半段保留原來的長度與紙紋。回到原話，在「停在一半」前加上「不要」，再看空白如何改變。

- 「看這一筆」將一到三筆明示的動作推演到同一張純文字草稿上。筆模來自九種材料。沿中心線的弧長決定停止位置，依接觸分開計算墨量與時間。紙面處理和前景遮擋先算好，只重放有改變的像素。沒有提及的輕重是這張草稿的選擇，絕非對人或真實手勢的量測。
- 可試「一筆逆入，停一下，回鋒」或「Two strokes. The first heavy, the second light.」。說「再添一筆」會增加一筆。抽象片段仍可並存。多於三筆、附有參考素材或無法確定筆序時，保留靜態畫面和適用的逐句畫面。沒有把推演筆序寫進原有紀錄。
- 「逐句看畫」按照文字片段累積。「研習與手繪」內的典藏只示範材料，手繪依原紀錄回放。新試驗可以單獨選「轉折按住」或「分句停頓」，各自在原總長度內分配時間，預設仍為原來的自然運筆。人手的壓力、位置與時鐘不進入這兩項推演。匯出時照回放時間跟隨選取的時鐘，逐筆取樣仍按原始 v1 紀錄。

試著把「一筆，先輕後重」改成「一筆，先重後輕」，然後寫「兩筆，一重一輕」。前兩句只讓同一筆的筆毛在不同位置加壓。最後一句多了離紙再落筆的時間。測試比較九種材料筆模前段和後段的墨量，並保留「手提包很重」這類另有主詞的描述。

## 可重跑的驗證

```sh
python3 scripts/build_studio.py --include-benchmark
python3 -IS scripts/build_studio_demo.py --check
node --test tests/gesture.test.cjs tests/hash.test.cjs
python3 tests/browser_gesture.py
python3 tests/browser_gesture.py --engine firefox
python3 tests/browser_gesture.py --engine webkit
python3 tests/browser_review.py
python3 docs/quiet-studio/film.py /tmp/atelier-paper
python3 docs/quiet-studio/video_probe.py /tmp/atelier-film-study
python3 docs/quiet-studio/lens.py /tmp/atelier-film-study /tmp/atelier-tip
```

以上從儲存庫根目錄執行。瀏覽器測試另需 [Playwright](../../tests/requirements-browser.txt) 與指定引擎。影片實驗另需 FFmpeg 及 ffprobe。這些工具只在本機跑測試時使用。輸出請指定新目錄。

`film.py` 與 `video_probe.py` 在解開的完整工具包也能獨立執行。短片使用 [Canvas 排版](film.js)、Chromium、Noto Serif / Sans CJK TC 和 libx264，1440 × 810、每秒 50 幀。字體依裝置而異。這支片只作展示，以下 24 支未加字的影片才是編碼實驗。

| 2026-12-29 本機重現 | 結果 |
| --- | --- |
| Chromium 151.0.7922.34、Firefox 153.0、Playwright WebKit 26.5 | 每個引擎 48 幅 × 三種時鐘的末圖，皆與同引擎的 [v3.0.0 封存檔](../brush-audit/atelier-brush-demo-v3.0.0.zip) 逐像素相同 |
| 改變第二筆半途停止的指令，480 px 寬 Canvas2D | 左半幅、第二筆上段、否定句相對完整畫稿均有 0 個紅色通道值差異。後段變動分別為 2,067、2,068、2,067 個像素 |
| 1,500 px 原稿與 360 px 視窗 | 終圖等同靜態草稿，跳轉可重現，手繪獨立，無站外請求 |
| 純本機檔案、攔截的回送位址、HTTPS、無 Web Crypto 的 HTTP | 同一封印，改動內容、截尾、外部根摘要不符均拒絕。這是瀏覽器安全情境測試，不是實際區網部署 |

SHA-256 依序選用 Web Crypto、CommonJS 的 `node:crypto`、本機 FIPS 180-4 相容實作。可用的提供者報錯會中止。這只能檢查一致性。請從可信的本機檔案或 HTTPS 開啟，另存根摘要才能比對外來替換。封印無法證明作者身分。

## 24 支影片 · 細筆可能卡住，留白也可能閃動

范寬、馬遠、徐渭，原自然時鐘 1×，640 × 288 純畫布，Chromium 151.0.7922.34 的 WebCodecs 與 FFmpeg 7.1.5。每列合計三件作品。2× 僅提高編碼目標位元率。實際位元率取決於編碼器。[逐檔 CSV 與大小](video-v3.1.csv) · [測量程式](video_probe.py)

| 容器及編碼 | fps | 目標 | 筆鋒凍結／來源變動 | 最長連續凍結 ms | 左上靜區有變動／來源靜止 | 等待時有變動／刻意等待 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| MP4 H.264 | 30 | 1× | 61/476 | 200 | 21/482 | 2/341 |
| MP4 H.264 | 30 | 2× | 61/476 | 200 | 22/482 | 2/341 |
| MP4 H.264 | 60 | 1× | 172/959 | 216.67 | 22/965 | 4/699 |
| MP4 H.264 | 60 | 2× | 172/959 | 216.67 | 23/965 | 4/699 |
| WebM VP9 | 30 | 1× | 4/476 | 66.67 | 87/482 | 341/341 |
| WebM VP9 | 30 | 2× | 2/476 | 33.33 | 76/482 | 341/341 |
| WebM VP9 | 60 | 1× | 9/959 | 33.33 | 104/965 | 658/699 |
| WebM VP9 | 60 | 2× | 14/959 | 50 | 112/965 | 689/699 |

以每幀原時間戳對齊，誤差超過 1.01 ms 即拒收。試筆、主筆及細筆在同筆連續影格，以當下筆尖為中心截取 29 × 29 的固定比較窗，靠邊時移入畫布。來源亮度有變、解碼灰階整窗不變才算凍結。以左上 (16,16) 為中心的同尺寸區域只計來源未變的筆尖時段。等待欄另計連續兩幀同在一次留白中、解碼整張灰階有任何變化的次數。這包含極微小的量化差異，無法直接推出觀眾感受到的亮度或自然度。

這三例提高 MP4 的目標位元率並未消除停格。想觀察細筆可以試 WebM 並檢查留白。需逐像素比對時可選 PNG 序列與「照回放時間」。保留原本的格式預設。實體整合顯卡、低階手機、Apple Pencil Pro、兩組獨立觀者與跨家族外評仍待專門測試。

### 筆尖是真的停了，還是影片沒有留下這一格

打開離線 demo 的 `lens.html`，或工具包內的 [逐格對照頁](lens.html)。以馬遠材料研習、60 fps、預設位元率為例。先看第 87 幀到第 88 幀。29 × 29 的小區域裡，原始 PNG 有 17 個像素改變亮度，MP4 是 0 個，WebM 有 271 個。右欄把絕對亮度差乘以 32，超過 255 的地方以白色顯示。黑色代表該處亮度相同。變動的數量也包含雜訊。

按 Home 回到第 75 幀。接下來 13 次比較，原稿都有變，MP4 的筆尖區都沒變。這是該片連續最久的一段，合計 216.67 ms。每一對都在當格筆尖的同一個位置取樣，兩對之間則跟著筆走。這個特例不能代表整部影片或所有裝置。

[量測程式](lens.py)讀取上一步的 MP4、WebM 和 `video.csv`。它重新匯出 PNG，檢查同一瀏覽器版本、兩種編碼的所有量測和時間戳，找最長的一段，並列最長時取最早的一段。重跑需同時具備 FFmpeg 的 `libx264rgb` 編碼器、H.264 及 VP9 解碼器。不同版本的編碼器可能選出不同片段。離線對照頁已內含這次的灰階取樣，觀看時不需要解碼器。

### 保留原畫面的離線選項

想保留每一幀時，先在「匯出離線縮時」選 PNG 序列，再選「照回放時間」與 60 fps。解開 ZIP，在有 `frame-000001.png` 的目錄執行以下指令。若選了別的幀率，請一併調整 `-framerate`。這適合這裡的純畫布 RGB 畫面，沒有保存透明度、聲音或可編輯的筆跡。

```sh
ffmpeg -n -framerate 60 -start_number 1 -i frame-%06d.png \
  -c:v libx264rgb -crf 0 -preset veryfast -pix_fmt rgb24 -threads 2 paper-rgb.mkv
```

`lens.py` 也做這次轉檔，並把解碼出的 694 幀逐格和原 PNG 的 RGB 位元組比對，這次全部相同。保留 PNG 或畫冊作為原始資料。部分播放器無法播放 RGB H.264。只要分享觀看版，仍可用畫室內建的 MP4 或 WebM。請先檢查畫面上有沒有不想公開的筆跡或文字。

For a close look, open `lens.html` offline. The three rows compare source PNGs, decoded H.264 and VP9. This is one selected run of faint ink from a simulated study. Use the slider or arrow keys. An optional lossless RGB round trip verified every frame of this clip. These observations do not estimate viewer preference.

## v3.2 · 水與摩擦聲

在研習的 2D 畫布展開「濕中濕與紙面聲」。選紙面後按「看主筆」，讓播放停在已落墨的地方。分別試「晾乾」和「吸水」。前者將懸浮顏料沉積到紙上，後者在吸水時帶走大部分浮色。厚塗材料另從顏料高度差估算偏左上方的側光。原稿和錄影仍使用乾紙底圖。

[材料計算](../../gallery/wetfield.js) 依筆毛實際接觸、暈染範圍、紙種和原始種子建立入墨表。四通道保存表面水、毛細水、懸浮顏料和沉積顏料。每 64 ms 處理水位差、纖維吸水、色料移動與沉積。WebGL 2 交替讀寫兩張 320 × 144 紋理。無法使用 GPU 時，可由 Canvas 以相同尺寸計算。選取同一張紙時以同裝置、同後端及同解析度重現。

[精細 WebGPU 模式](../../gallery/wet-gpu.js)在 640 × 288 紙面使用 D2Q9 格子波茲曼法。每格保留靜止、上下左右和四個對角方向的水量。每一步從相鄰格接水，碰到紙邊就折返。纖維阻力、有限速度與 BGK 鬆弛控制接下來的流向。移動的水帶走一部分浮色。周圍全乾的紙會略過運算。這是簡化的教學模型，沒有對特定紙張校準，也沒有重現整套 MoXi。

測試在一格注入 180 單位的水。紙吸收及蒸發後留下 167。下一步中心留 68，四個軸向鄰格各有 15，四個斜向鄰格各有 2。改在角落滴水，折返讓角落留下 116。晾乾後再走一格時間，沉積色保持不變。

徐渭的研習有一個淡墨先過、濃墨再過的位置。在原尺寸 (296, 91) 處，依目前的主筆接觸取樣，4,096、4,544、4,608 ms 分別增加 120、31、10 單位墨量。可在 4,224 ms 試一次吸水，先前落下的墨會先受影響。這些時間來自材料實驗，並無畫家的歷史筆序紀錄。

事件時間取自然運筆的材料時鐘，向下對齊 64 ms。一個時格只保留最後一次操作。使用 `atelier.surface/v1` JSON，最多 128 次。`duration_ms` 是材料時鐘的總長，`root` 是對應 `atelier.chronicle/v1` 的末行摘要，另以 SHA-256 核對規範化事件。驗證失敗保留原狀。請一併保存兩份檔案。事件不含描述文字、照片或裝置資料。最後回到原始乾紙畫面。影片、逐筆、3D 及手繪保留原本的顯示。

[紙面聲](../../gallery/foley.js) 取眼前的速度、壓力、材料乾燥度和斷墨間隔控制有界的摩擦噪音。每次點選才啟用本地 AudioWorklet，通常每次處理 128 個樣本。無輸入通道，無外部音檔。停頓與離紙時衰減，暫停時停用音訊處理，關閉時釋放裝置。減少動態效果和不支援 Worklet 時靜音。

```sh
node --test tests/surface.test.cjs
python3 scripts/build_studio.py
python3 tests/browser_surface.py
```

九種紙面的純 JS 路徑與 Chromium 151 的 Canvas、SwiftShader WebGL 2、SwiftShader Vulkan WebGPU 均已跑過回退與同時間點比對。GPU 檢查採維梅爾材料，同一後端的前進與倒退重算逐位元相等。另以音訊分析器檢查播放確有非零輸出、暫停後暫停處理、減少動態及關閉後釋放。這些驗證沒有評分聲音是否像真紙。
