# 一天接著一天 · A private notebook

昨天最後一筆收得很快。今天從那個缺口旁邊起筆，紙面上幾乎相接，時間裡隔了一晚。畫冊會保留這段間隔，讓兩次作畫可以各自重看。

## 在畫室收好每一回

1. 打開「研習與手繪」的「跨日畫冊」。檢查目前顯示的是哪一張，填入這次實際開始、結束的本地時間，再按「加入這次」。時間按裝置的當地時區換算。日光節約時間切換時，若要指定兩個相同鐘點的其中一個，請用下方命令列指定 UTC 偏移。
2. 「讀入畫冊」會先確認內容，再依日期併入暫存清單。點「回看」可以打開其中一回。「移出」只移除清單上的那一回。讀取失敗時原本的清單會保留。
3. 點「另存畫冊」，將 `.atelier` 保存在自己選的地方。**關閉對話框前請另存**。下次打開時，再從畫冊讀回。在兩台裝置之間請自行移動檔案。
4. 「列印各次末頁」按時間排列，一次作畫一張 A4。列印的是紀錄的末圖、時間和參照說明。手繪紀錄只印紙和原筆跡。附件、對話、上傳照片、草稿和手記不會自動加進紙本。若瀏覽器開啟了頁首頁尾，列印前請關閉，避免印出本機路徑。

`.atelier` **未加密**。筆跡和時間可能識別個人。每次明確加入的是 [v1 紀錄](chronicle.md) 和相關的紙面事件。讀入的舊附件另存時仍會完整保留。另存前可檢查清單中的檔名。不要把私人畫冊放進公開儲存庫。

## Local exchange · Node.js 18+

From the toolkit root, use new output paths. Give one or more existing stroke logs in chronological order. Record actual dates with a zone and seconds. A sitting's wall time and a replay's sped-up clock are independent.

```sh
node skills/atelier/scripts/pack_atelier_archive.js pack window.atelier \
  --session 2026-12-28T15:03:00+08:00 2026-12-28T15:20:00+08:00 first.jsonl \
  --session 2026-12-29T16:01:00+08:00 2026-12-29T16:07:00+08:00 second.jsonl

node skills/atelier/scripts/pack_atelier_archive.js verify window.atelier --extract window
```

Add `--sha256 DIGEST` to `verify` with a 64-character digest kept separately when the file was made. The digest can detect replacement if the trusted copy is separate. It cannot identify the author. Repacking with ordinary ZIP software changes the container and will fail this profile's exact check.

- Add a file **only by choice** with `--attach 2 local-name.txt` on the `pack` command. Supply the 1-based session number. Extensions map to `note.txt`, `still.png`, `still.jpg` (also .jpeg), `film.mp4`, `film.webm`, `surface.json` or `chronicle.ots`. A surface file must match the study's chain root. Filenames are standardized. **All embedded metadata remains**, including possible GPS. Review every asset before sharing.
- Up to 32 non-overlapping sessions, 12 MiB per file and 64 MiB total. Zoned timestamps accept whole seconds or three fractional digits. A checksum, supplied type signature and bounded size do not establish that a film or image is safe to play. Imported attachments are never executed or previewed by the notebook.
- A STORE-only ZIP contains [BagIt 1.0](https://www.rfc-editor.org/rfc/rfc8493) and [RO-Crate 1.2](https://www.researchobject.org/ro-crate/specification/1.2/). Each `#session-NNN` CreateAction points to the corresponding `data/NNN/` payload files. The last recorded end date identifies this private edition. The two SHA-256 manifests cover all payloads and all other tag files. Every v1 chain and surface seal is checked before extraction. Keep the originals alongside any future migration.
- Independent optional checks on the extracted directory use `bagit.Bag("window").validate()` and `rocrate.rocrate.ROCrate("window").get("#session-002")`. These packages are for interoperability testing only. The reader does not fetch JSON-LD contexts.

## IIIF Presentation 3.0 · 自行挑選圖層與片段

匯出只寫到本機的新資料夾。`--base` 是寫進檔案的識別網址，程式不會連線或發布資料。只用有權分享的材料。影像和影片都會保留原始檔案的中繼資料。`--include-hand` 會另存可讀到座標的 SVG，請先徵得筆跡所有人同意。

```sh
node skills/atelier/scripts/export_iiif.js sheet --base https://example.org/sheet \
  --visible window.png --title '窗邊'

node skills/atelier/scripts/export_iiif.js process --base https://example.org/process \
  --visible window.png --include-hand first.jsonl \
  --video process.mp4 1280 720 9.25 \
  --segment 0 3.45 '落筆' --segment 4.2 8.9 '回鋒'
```

Replace the video dimensions, duration and interval bounds with measured values from the actual clip. Either film or visible image can stand alone. The exporter checks container signatures and bounds. It does not decode movies. It accepts PNG, JPEG, MP4 and WebM up to 128 MiB each.

A single image stays a direct painting annotation. With multiple layers the [Choice](https://iiif.io/api/presentation/3.0/#choice) starts with visible light. Optional `--irr` and `--ma-xrf` require real, already registered scans with the same pixel dimensions and orientation. Matching dimensions alone cannot verify registration. No scan is inferred from ordinary colour. `marks.svg` is a separate selectable layer with the recorded XY vertices and colour. No stylus telemetry or background is embedded. A separate video Canvas carries plain-text annotations with `#t=start,end` fragments in seconds. Viewer support for Choice and SVG varies.

For an independent structural check, download the [IIIF validator's Presentation 3 schema](https://raw.githubusercontent.com/IIIF/presentation-validator/main/schema/iiif_3_0.json) into a separate test environment. With the optional `jsonschema` package and local files, run `jsonschema.Draft7Validator(schema).validate(manifest)` on the two decoded JSON objects. This checks structure only. The local export never submits files to a validator.

## 選配的 OpenTimestamps 時間證據

在解開的工具包中先用 `node skills/atelier/scripts/verify_chronicle_chain.js first.jsonl`。預設離線，`INTERNAL_CHAIN_ONLY` 僅表示檔案內的鏈結一致。另存的 `--expected-root` 可以檢查整份紀錄被替換的情況。

取得同意並自行安裝 [OpenTimestamps 用戶端](https://github.com/opentimestamps/opentimestamps-client/blob/v0.7.2/otsclient/cmds.py) 後，才執行第一行。`ROOT` 為上一步顯示的 64 位小寫 SHA-256。CLI 只把 32 位元組根摘要置於私人暫存目錄，`ots stamp` 傳送由此導出的承諾。日曆服務會看到連線 IP 和時間。筆跡、描述、檔名與圖片都留在本地。

```sh
node skills/atelier/scripts/anchor_chronicle.js --root "$ROOT" --anchor-ots --out session.ots
node skills/atelier/scripts/verify_chronicle_chain.js first.jsonl --ots session.ots
node skills/atelier/scripts/pack_atelier_archive.js pack saved.atelier \
  --session 2026-12-28T15:03:00+08:00 2026-12-28T15:20:00+08:00 first.jsonl --attach 1 session.ots
```

- 新收據附帶 `session.ots.sha256`。驗證時會自動核對。另存摘要到獨立可信位置，再以 `--expected-ots-sha256 DIGEST` 核對，才能偵測兩檔一同被替換。驗證尚未上鏈的外部收據時，若沒有隨附或另存的摘要，驗證會停止。僅憑未簽章的暫存承諾無法辨別每一種位元組改動。
- `OTS_PENDING_RECEIPT` 表示 [v1 detached](https://github.com/opentimestamps/python-opentimestamps/blob/master/opentimestamps/core/timestamp.py) 結構與根摘要相符。此步驟離線，不確認日曆已接收，也不提供區塊時間。支援上限 1 MiB、SHA-256、附加、前置、反轉與十六進位操作，僅接受 pending 或 Bitcoin attestation。未知類型、過長分支、額外尾端資料與摘要錯誤均中止。
- 要升級，先將 `session.ots` 複製成新檔 `later.ots`，執行 `ots upgrade later.ots`（會連線），保留原收據及其摘要。用 `--ots later.ots` 重驗。區塊證據會呼叫本機 `ots verify`，可能查詢日曆和本機 Bitcoin 節點。只有成功退出且區塊高度與收據一致才是 `OTS_CONFIRMED_AT_BLOCK`。重新保存升級後的摘要。這只證明對應資料至遲在該區塊已存在，無法證明作者或精確落筆時間。
- 封存時會離線核對各回根摘要與收據結構，並比對隨附的 `.sha256`。缺少附件摘要時只封存目前的位元組，會提示未驗明收據原貌。畫冊完整保留 `data/001/chronicle.ots`、BagIt 摘要與該次 `CreateAction.result`。封存驗證不會觸發外部時間查詢。

## CAWG 與本機指紋

[離線簽署工具](../v5/optional/c2pa/README.md) 寫入 [CAWG v1.1](https://cawg.io/training-and-data-mining/1.1/) 的四項 `cawg.training-mining` 意願，預設 `notAllowed`。`--tdm-policy constrained` 需搭配 `--tdm-constraint` 公開條件。此為機器可讀意願訊號，非 DRM 技術鎖。工具不加入 CAWG 身分聲明。讀到沒有此聲明的舊版簽章會回報 `undeclared`。

預設不寫入感知指紋。`--soft-binding dhash64` 只用專案專屬標籤。`--soft-binding iscc` 選用 `c2pa.soft-binding` 與已登錄的 [io.iscc.v0](https://sbal.c2pa.org/)，依 [IEP-0020 草案](https://ieps.iscc.codes/iep-0020/) 實作。指紋會增加跨檔關聯風險。截圖或重壓後可供候選比對，不能重建已移除的簽章或證明作者。兩者都不會上傳或查詢遠端服務。
