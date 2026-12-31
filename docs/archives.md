# 一天接著一天 · A private notebook

昨天最後一筆收得很快。今天從那個缺口旁邊起筆，紙面上幾乎相接，時間裡隔了一晚。畫冊會保留這段間隔，讓兩次作畫可以各自重看。

## 在畫室收好每一回

1. 打開「研習與手繪」的「跨日畫冊」。檢查目前顯示的是哪一張，填入這次實際開始、結束的本地時間，再按「加入這次」。時間按裝置的當地時區換算。日光節約時間切換時，若要指定兩個相同鐘點的其中一個，請用下方命令列指定 UTC 偏移。
2. 「讀入畫冊」會先確認內容，再依日期併入暫存清單。點「回看」可以打開其中一回。「移出」只移除清單上的那一回。讀取失敗時原本的清單會保留。
3. 點「另存畫冊」，將 `.atelier` 保存在自己選的地方。**關閉對話框前請另存**。下次打開時，再從畫冊讀回。在兩台裝置之間請自行移動檔案。
4. 「列印各次末頁」按時間排列，一次作畫一張 A4。列印的是紀錄的末圖、時間和參照說明。手繪紀錄只印紙和原筆跡。附件、對話、上傳照片、草稿和手記不會自動加進紙本。若瀏覽器開啟了頁首頁尾，列印前請關閉，避免印出本機路徑。

`.atelier` **未加密**。筆跡和時間可能識別個人。每次明確加入的是 [v1 紀錄](chronicle.md) 和相關的紙面事件。讀入的舊附件另存時仍會完整保留。另存前可檢查清單中的檔名。不要把私人畫冊放進公開儲存庫。

## Local exchange · Python 3.10+

From the toolkit root, use new output paths. Give one or more existing stroke logs in chronological order. Record actual dates with a zone and seconds. A sitting's wall time and a replay's sped-up clock are independent.

```sh
python3 -IS scripts/pack_atelier_archive.py pack window.atelier \
  --session 2026-12-28T15:03:00+08:00 2026-12-28T15:20:00+08:00 first.jsonl \
  --session 2026-12-29T16:01:00+08:00 2026-12-29T16:07:00+08:00 second.jsonl

python3 -IS scripts/pack_atelier_archive.py verify window.atelier --extract window
```

Add `--sha256 DIGEST` to `verify` with a 64-character digest kept separately when the file was made. The digest can detect replacement if the trusted copy is separate. It cannot identify the author. Repacking with ordinary ZIP software changes the container and will fail this profile's exact check.

- Add a file **only by choice** with `--attach 2 local-name.txt` on the `pack` command. Supply the 1-based session number. Extensions map to `note.txt`, `still.png`, `still.jpg` (also .jpeg), `film.mp4`, `film.webm` or `surface.json`. A surface file must match the study's chain root. Filenames are standardized. **All embedded metadata remains**, including possible GPS. Review every asset before sharing.
- Up to 32 non-overlapping sessions, 12 MiB per file and 64 MiB total. Zoned timestamps accept whole seconds or three fractional digits. A checksum, supplied type signature and bounded size do not establish that a film or image is safe to play. Imported attachments are never executed or previewed by the notebook.
- A STORE-only ZIP contains [BagIt 1.0](https://www.rfc-editor.org/rfc/rfc8493) and [RO-Crate 1.2](https://www.researchobject.org/ro-crate/specification/1.2/). Each `#session-NNN` CreateAction points to the corresponding `data/NNN/` payload files. The last recorded end date identifies this private edition. The two SHA-256 manifests cover all payloads and all other tag files. Every v1 chain and surface seal is checked before extraction. Keep the originals alongside any future migration.
- Independent optional checks on the extracted directory use `bagit.Bag("window").validate()` and `rocrate.rocrate.ROCrate("window").get("#session-002")`. These packages are for interoperability testing only. The reader does not fetch JSON-LD contexts.

## IIIF Presentation 3.0 · 自行挑選圖層與片段

匯出只寫到本機的新資料夾。`--base` 是寫進檔案的識別網址，程式不會連線或發布資料。只用有權分享的材料。影像和影片都會保留原始檔案的中繼資料。`--include-hand` 會另存可讀到座標的 SVG，請先徵得筆跡所有人同意。

```sh
python3 -IS scripts/export_iiif.py sheet --base https://example.org/sheet \
  --visible window.png --title '窗邊'

python3 -IS scripts/export_iiif.py process --base https://example.org/process \
  --visible window.png --include-hand first.jsonl \
  --video process.mp4 1280 720 9.25 \
  --segment 0 3.45 '落筆' --segment 4.2 8.9 '回鋒'
```

Replace the video dimensions, duration and interval bounds with measured values from the actual clip. Either film or visible image can stand alone. The exporter checks container signatures and bounds. It does not decode movies. It accepts PNG, JPEG, MP4 and WebM up to 128 MiB each.

A single image stays a direct painting annotation. With multiple layers the [Choice](https://iiif.io/api/presentation/3.0/#choice) starts with visible light. Optional `--irr` and `--ma-xrf` require real, already registered scans with the same pixel dimensions and orientation. Matching dimensions alone cannot verify registration. No scan is inferred from ordinary colour. `marks.svg` is a separate selectable layer with the recorded XY vertices and colour. No stylus telemetry or background is embedded. A separate video Canvas carries plain-text annotations with `#t=start,end` fragments in seconds. Viewer support for Choice and SVG varies.

For an independent structural check, download the [IIIF validator's Presentation 3 schema](https://raw.githubusercontent.com/IIIF/presentation-validator/main/schema/iiif_3_0.json) into a separate test environment. With the optional `jsonschema` package and local files, run `jsonschema.Draft7Validator(schema).validate(manifest)` on the two decoded JSON objects. This checks structure only. The local export never submits files to a validator.

## Optional OpenTimestamps receipt

`node skills/atelier/scripts/anchor_chronicle.js --root <64-char-sha256> --anchor-ots --out chronicle.ots` is the only command that anchors a root with OpenTimestamps calendars. It writes a temporary 32-byte root file and asks the standard `ots` CLI to stamp it; the calendar receives the OpenTimestamps commitment derived from that root, never the image, prompts, stroke coordinates, or chronicle file. A new receipt can remain `OTS_PENDING_RECEIPT` until calendar attestations are upgraded. Verify a receipt against the root with `node skills/atelier/scripts/verify_chronicle_chain.js chronicle.jsonl --ots chronicle.ots`; this explicitly runs the local `ots verify` command and can contact calendar services. Without `--ots`, the verifier reports `INTERNAL_CHAIN_ONLY`. A valid but unconfirmed receipt reports `OTS_PENDING_RECEIPT`; a confirmed receipt reports `OTS_CONFIRMED_AT_BLOCK`. Unknown CLI output, malformed receipts and tool errors fail closed. Add a verified receipt to one session with `--attach 1 chronicle.ots`; the BagIt payload and that session's RO-Crate `CreateAction.result` retain it. Verify the receipt before archiving it.

## CAWG v1.1 and optional local claims

The optional C2PA signer includes `cawg.training-mining` with the four v1.1 use keys and defaults to `notAllowed`. `--tdm-policy allowed|notAllowed|constrained` records the selected machine-readable intent. It is not DRM and does not technically stop copying, model training, or data mining. CAWG identity assertions remain absent. `dev.bynanci.atelier.soft-binding` is a project extension point for a local dHash; it is not a standardized `c2pa.soft-binding` assertion and is not added to signatures by default.
