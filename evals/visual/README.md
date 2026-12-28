# 讓畫面忠於說話的人 · Matched visual study

「我想留下的就是那個缺口。」如果原話裡有一只缺口碗，畫面就應留下它。評閱先辨認說話者的選擇，再談畫面是否有可信的用料和筆觸。畫室不顯示分數。

## 這次知道了什麼

[逐題量測與配對統計](REPORT.md)和[可重算的數值紀錄](results.json)涵蓋 12 組新圖，共 24 張。使用同一個 OpenAI `image_gen` 工具，來源家族記為 `gpt`。工具未提供確切模型版本及種子，兩欄均為 `null`。每格保留第一張成功的圖，沒有重抽挑圖。這次沒有任何獨立評審投票。原檔留在執行者本機，公開紀錄可重算配對統計。像素複測需要對應 SHA-256 的原檔。

- 微表面殘差在八組上升、四組下降。平均差 +0.281，配對 95% 區間 [−0.100, +0.650]。五項指標經 Holm 校正後均未達 0.05。每個情緒與地域組合只有一題，無法由此估計媒材優劣或宣稱提升了表達能力。
- 彩度 M 的平均差為 −14.748，配對區間 [−28.670, −2.384]。秩檢定經校正的 p 值為 0.261。均值區間與秩檢定回答的問題不同。光靠彩度、平滑度或殘差，無法判斷有沒有保留一個人特意留下的紅。
- 原研究的 32 張與這批分開。[歷史摘要](history.json)記錄前期 7/26、後期 6/6 的內部媒材判定。由次數重算 Fisher p 約 0.00189。同時符合媒材與意象的為 4/26、6/6，p 約 0.00023。不同時期同時改變了其他條件，三組配對的雙尾最小 p 為 0.25。附件有 32 個取整後的散點和 11 張 JPEG 預覽，沒有 32 張原檔。台北空房的原報告殘差為 1.342 → 2.401，縮圖複測為 1.217 → 2.209。深夜書桌為 1.066 → 1.327 和 0.985 → 1.197，台北山坡為 1.823 → 3.226 和 1.696 → 3.055。
- 離線畫室另做 12 組 Canvas2D 對照。指定作品、色盤、文字和初稿，只切換表面設定。瀏覽器輸出不進入生成樣本。Chrome 156.0.8078.79 的這次測試裡，菱田春草題的 Ma 從 86.9% 至 96.3%，石版畫題則從 88.8% 至 79.5%。瀏覽器版本可能影響數值。

## Frozen design

[Cases](cases.jsonl) use fictional everyday language. One work per emotion × region cell covers six groups, both traditions and nine presets. The canon remains 24 East Asian and 24 Western works. Stock imagery supplied by the speaker is meaningful. Preserve impossible relations, explicit colours, absences and unfinished strokes.

Generate each row of `prompts.jsonl` independently without image references or prior turns. Both arms receive identical words, composition and format. Only `material` adds the four handling directions. No camera cue is added to `control`. Each condition is first six times. The generator sees just `prompt`, never the labels, expected direction, review criteria or the other image. Each raw file and prompt gets a SHA-256. The frozen UTF-8 stream uses LF and is pinned by [prompts.sha256](prompts.sha256). Version a new study if any prompt changes.

| Preset | Look for in the chosen work |
|---|---|
| `woodblock_bokashi` | Cut corners and a fading printed band. Keep the red square. |
| `oil_impasto_glaze` | Compare the controlled glaze of La Tour with Chardin's broken, granular touches. |
| `raw_xuan_ink` | Absorption and dry interruptions around an open centre. |
| `buon_fresco_plaster` | Matte lime at a geometric junction. |
| `sized_silk_ink` | Ma Yuan's tiny incident and Hishida's receding edge both allow low texture. Fan Kuan's dense raindrop strokes are a useful counterexample within the preset. Hishida's actual support is paper. |
| `chalk_matte_oil` | Thin horizontal films in Whistler, dry crossed touches in Hammershøi. |
| `silver_foil_tarashikomi` | A pool and its deposit on matte silver at the irregular turn. |
| `lithograph_laid_paper` | Pressure catches a rib and skips the next. Leave the third stroke unfinished. |
| `plaster_bas_relief` | Light skims a narrow ridge at contact. Large flat areas remain possible. |

These are expectations for reading each case, with no numeric pass bands. Use the canon's exact work IDs. Bada Shanren belongs to `sized_silk_ink`, Chardin to `oil_impasto_glaze`, and the silver-leaf example is Sakai Hōitsu.

## Offline workflow

Use Python 3.10 or newer from the repository root or the extracted full toolkit. The self-test, prompts, statistics and label checks use the standard library. Real images use Pillow in an optional environment. No script contacts a model, opens a URL or invites an observer.

```sh
python3 -IS scripts/eval_visual.py --self-test
python3 -m venv evals/.venv
evals/.venv/bin/python -m pip install -r evals/requirements-eval.txt
py=evals/.venv/bin/python
run=dist/visual-study
"$py" scripts/eval_visual.py prepare --run "$run"
```

Supply originals from one tool and family for the run. Choose `gpt`, `claude`, `gemini` or `unknown` and add `--model` and `--seed` only when known. With a seed, keep it fixed within each pair. The example records a failed attempt and a later retry using fictional file paths.

```sh
"$py" scripts/eval_visual.py import --run "$run" --id v01 --arm control --family gpt --tool image_gen --reason OUT_OF_QUOTA
"$py" scripts/eval_visual.py import --run "$run" --id v01 --arm control --family gpt --tool image_gen --image first.png
"$py" scripts/eval_visual.py import --run "$run" --id v01 --arm material --family gpt --tool image_gen --image second.png
"$py" scripts/eval_visual.py measure --run "$run" --html
```

Repeat the import for remaining rows. A failed attempt stays in `attempts.jsonl`. Missing slots are `pending`. Replacing a successful slot, replaying a file, changing a prompt or changing a file after import fails. Keep a separate directory for a second replicate. The CLI accepts still PNG, JPEG and WebP up to 32 megapixels. It writes `results.json`, `REPORT.md` and optionally `study.html` with locally embedded previews. No paired inference is emitted until 12 pairs are present.

For the exact historical attachment, pass `--attachment PATH` to `measure` or run `history --attachment PATH --out dist/history-results.json`. Only the known checksum is accepted. No embedded code is run. To also reproduce the separate renderer controls from a source checkout, build `dist/atelier.html` and use the browser test environment described in the contributing guide.

```sh
python3 tests/browser_materials.py --out dist/canvas
"$py" scripts/eval_visual.py measure --run "$run" --html --canvas dist/canvas
```

## Independent review

Create one fresh packet per reviewer and keep each result separate. The CLI checks the recorded generation family at preparation and again when scoring. A model can never evaluate its own family. Unknown sources permit human review only. GPT is ineligible for this OpenAI run. Input metadata is declared by the organiser. Keep an auditable record of the actual tools used. Obtain consent before sharing any private image or using an external provider.

```sh
"$py" scripts/eval_visual.py blind --run "$run" --judge human --out dist/reader
"$py" scripts/eval_visual.py score --run "$run" --key dist/reader/key.json \
  --ballots atelier-decisions.jsonl --labels atelier-labels.jsonl --out dist/findings
```

Share only the relevant file in `dist/reader/review/` with an independent observer. The private key, report, raw files and ledger reveal assignments. Reviewer images are fresh lossless PNGs, stripped of filenames, text metadata and transparency. Open the HTML locally, save progress before closing and resume with the same file. JSONL packets are alternatives for an authorised reviewer. Review images and preferences independently. One set can be scored while the other remains pending.

- `review.html` or `pairs.jsonl` presents both positions in separate shuffled rounds. Decide-Only ballots contain exactly `{"id":"…","choice":"A"}`, with `A`, `B`, `tie` or `skip`. A pair must agree after reversing positions. Ties count half. Skips and disagreements are reported separately. Bradley–Terry / Elo use the first run (control) as numerator and a half-win correction. Intervals resample stable pairs 1,000 times.
- `labels.html` or `images.jsonl` uses separate anonymous tokens and a single image at a time. A complete row is `{"id":"…","faithful":"pass","trace":"n/a","no_stock":"pass","physical":"skip"}`. Use `pass`, `fail` or `skip` independently for the speaker's meaning, unrequested stock props and physical handling. This fixed study has no source sketches. `trace` must be `n/a`. A joint pass requires every applicable dimension. An explicit failure remains a failure regardless of the preferred side. Report exact two-sided McNemar tests on paired, non-skipped labels only. A preference can never establish fidelity.
- For real source marks, separately use `scripts/audit_no_beautification.py --original ORIGINAL --edited EDITED --mask MASK` on aligned images. Keep the user's marks unfiltered. This region check is distinct from the five whole-image descriptors.

## Pixel protocol

Treat input values as sRGB, orient from EXIF, composite over white, then reduce to a 768 px long edge with Lanczos, preserving smaller images. Read measurements from the decoded source. JPEG previews in the report are for display. Both axes use half-sample reflection.

- Texture is 100 times the mean absolute difference between luma and its separable Gaussian blur, σ 1.2 and radius 5. Luma uses (0.299 R + 0.587 G + 0.114 B) / 255.
- For `rg = R − G` and `yb = (R + G)/2 − B`, Hasler–Süsstrunk M is `hypot(sd(rg), sd(yb)) + 0.3 hypot(mean(rg), mean(yb))` with population standard deviations and 8-bit channels.
- High saturation is the percent with HSV S > 0.65. Black has S = 0. High ratios can occur even in very dark colours. Ma and hard edges are percentages below 0.04 and above 0.18 of Sobel magnitude divided by four. Smooth dark passages can also register as Ma.
- Subtract control from material for each pair. Report the mean, a 5,000-draw paired percentile interval (fixed PRNG seed 210), exact two-sided Wilcoxon signed ranks and Holm correction across the five tests. Differences are rounded to ten decimal places for ranking, zeroes dropped and tied absolute values assigned midranks. The mean interval and rank test use different estimands. Do not use either as an aesthetic score.
