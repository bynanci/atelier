# Atelier v5 本機聽寫

先把語音寫成可編輯的文字。停下來讀一次，改回漏掉的否定句、台語用字、猶豫或改口。只有執行第二個命令才會用這段文字查詢典藏。已經有文字稿時，可以直接從「讀過再交給畫室」開始。

## 準備

在解壓後的 v5 工具包根目錄，使用 Node.js 18+ 和 Rust 1.91.1 建置一次。Rust 程式使用標準函式庫，無需下載 Cargo 套件。

```sh
node optional/build.mjs --offline voice
```

轉錄另需可信任的本機 [whisper.cpp](https://github.com/ggml-org/whisper.cpp/tree/v1.8.3) 執行檔 `whisper-cli` 和一份相容的多語 GGML 權重。請將單一 `.bin` 放在獨立的本機資料夾。沒有模型時會停止，程式不會下載、連線到雲端或開啟麥克風。權重、錄音及逐字稿請放在私人、未同步的資料夾。安裝時自行下載的來源可得知連線資訊，模型依各自授權使用。

## 聽寫一個錄音檔

```sh
node optional/voice/voice.mjs transcribe ~/Private/voice.wav \
  --whisper-cli /absolute/path/to/whisper-cli \
  --model-dir ~/Models/Breeze-25-ggml --out ~/Private/words.txt
```

* WAV 須為單聲道 16 kHz、16 位元有號 PCM。轉檔時另存新檔，例如 `ffmpeg -n -i input.wav -ac 1 -ar 16000 -c:a pcm_s16le voice.wav`。
* Rust 每 20 毫秒計算音量，保留最多 160 毫秒前置聲音，靜音 400 毫秒或累計 30 秒即分段。預設 RMS 門檻為 0.008，輕聲說話可試 `--threshold 0.004`。噪音也會觸發辨識。
* 每一段只經標準輸入送給本機 `whisper-cli`，語言為 `zh`。省略 `--whisper-cli` 時使用系統搜尋路徑，建議明確指定可信任的完整路徑。這個子程序會收到原始語音，Rust 沒有隔離外部執行檔的權限。每段重載一次權重，長錄音可能耗時。
* 所有片段都辨識成功才建立新 UTF-8 檔，逐段換行。任一片段失敗或回傳空白會停止。輸出路徑不可已存在，POSIX 權限最多為 `0600`。請逐段確認用字和分段位置，使用完自行刪除私密檔案。

## 讀過再交給畫室

```sh
node optional/voice/voice.mjs describe ~/Private/words.txt --lang zh
```

指定 `zh`、`en` 或 `both` 選擇回覆語言。文字須為 1 至 4,096 個 Unicode 碼點，可含 UTF-8 BOM。程式透過標準輸入交給 `query_canon.mjs --describe -`，命令列不含逐字稿內容。只有這一步需要文字稿，語音檔和模型均可移除。

## 沿用 Breeze-ASR 模型

[台灣華語 Breeze-ASR-25](https://huggingface.co/MediaTek-Research/Breeze-ASR-25/tree/cffe7ccb404d025296a00758d0a33468bec3a9d0) 和 [台語 Breeze-ASR-26](https://huggingface.co/MediaTek-Research/Breeze-ASR-26/tree/7b992682e7f5ceedd0a41ebec240f01ba469d19e) 原始模型為 safetensors。語音種類取決於權重，台語模型可能把語意改寫成華語。請保留原始模型，另建資料夾存放轉換結果。v4 的 Python 伴隨工具仍能直接讀取 safetensors。

已備妥可信任的本機完整模型、[whisper.cpp 轉換工具](https://github.com/ggml-org/whisper.cpp/blob/v1.8.3/models/convert-h5-to-ggml.py)、[OpenAI Whisper 的 mel_filters.npz](https://github.com/openai/whisper/blob/v20250625/whisper/assets/mel_filters.npz) 及含 PyTorch、Transformers、safetensors、NumPy 的獨立 Python 環境時，可一次離線轉換。下方命令適用於 POSIX 系統，每個輸出約需 3.1 GB。選擇新目錄，轉換器會直接寫入 `ggml-model.bin`。

```sh
mkdir ~/Models/Breeze-25-ggml &&
HF_HUB_OFFLINE=1 TRANSFORMERS_OFFLINE=1 HF_HUB_DISABLE_TELEMETRY=1 \
  python3 ~/src/whisper.cpp/models/convert-h5-to-ggml.py \
  ~/Models/Breeze-ASR-25 ~/src/whisper ~/Models/Breeze-25-ggml
```

轉換時需 Python，完成後的 Rust 聽寫流程只需 `whisper-cli` 與 GGML 權重。轉換涉及半精度數值及解碼器差異，結果可能與 v4 不同。

## 開發驗證

在這個目錄執行 `cargo test --offline --locked`。測試會用 Rust 編譯短小的模擬辨識程式，並以 Node 驗證接收的文字與參數，無需錄音、權重或網路。直接使用 Rust 執行檔時，在 `describe` 加上 `--query /absolute/path/to/query_canon.mjs`，可另指定 `--node /absolute/path/to/node`。使用上方 Node 入口時，這兩個參數由工具包傳入。
