# Atelier · 選配本機簽署

## Stroke replay · 逐筆紀錄

用 `--chronicle` 時，工具會驗證整份逐筆檔、重新繪製最後一格，只對這張本機產生的 PNG 簽章。這個模式不接受其他圖片，不含提示詞、筆跡點或原始檔名。簽章會揭露憑證持有者資訊，請自行選擇是否分享。影片及 ZIP 檔案不會自動簽署。

After the isolated installation below, supply a verified log and your own ES256 certificate and key.

```sh
~/.venvs/atelier-sign/bin/python optional/c2pa-provenance/sign_draft.py \
  --chronicle study.jsonl --cert ~/Private/chain.pem --key ~/Private/es256.pem --out replay.png
~/.venvs/atelier-sign/bin/python scripts/verify_chronicle_chain.py study.jsonl --signed replay.png
```

The version 2 claim uses the custom assertion `io.github.bynanci.atelier.chronicle` and `c2pa.actions.v2`. Each origin present in the log contributes one action. The first creates the image. In a mixed log the second records an edit. The IPTC types are `algorithmicMedia` for the study and `digitalCreation` for the pen. The assertion carries the SHA-256 root, counts and source types. The verifier checks the chain, active manifest, signature, bound assertions and regenerated pixels. Physical input remains unverified. An unsigned local file can always be rewritten and resealed. The offline trust limitations below also apply to this profile.

## Atelier Provisional Mirror · 未完成的 AI 草稿

只在你確定這是一張由人提供提示、模型生成、尚未完成的氣氛草稿時使用。原本的離線畫室採用本機繪圖規則，下載的畫稿不會自動加上 AI 標籤。請勿對手繪作品、館藏、完稿或已簽署的檔案套用本工具。

## Sign a separate copy

Use an unsigned, single-frame, 8-bit PNG or JPEG. A new PNG preserves the decoded pixels and transparency after applying EXIF orientation. Convert colour-managed artwork to sRGB before signing. All inherited metadata, including ICC profiles, XMP, EXIF, GPS, comments and thumbnails, is discarded. Check for personal details visible in the pixels yourself.

Supply your own local ES256 signing key and matching PEM certificate chain, leaf first. Keep the key outside the repository with restricted permissions. The signer’s certificate and identity may be visible to every recipient. The signing tool never creates or uploads credentials. No timestamp, remote manifest, OCSP or other network service is requested. Installation requires the packages or a local wheelhouse. The requirements reuse only the optional image decoder constraint from `evals/requirements-eval.txt`. Keep that file with the toolkit.

```bash
python3 -m venv ~/.venvs/atelier-sign
~/.venvs/atelier-sign/bin/python -m pip install -r optional/c2pa-provenance/requirements.txt
~/.venvs/atelier-sign/bin/python optional/c2pa-provenance/sign_draft.py ~/Private/mirror.png \
  --provisional-ai-draft --cert ~/Private/chain.pem --key ~/Private/es256.pem \
  --out ~/Private/mirror-signed.png
```

Run from the source or extracted toolkit root, in a separate environment from ASR. The destination must be new. The tool rebuilds the pixels in memory and signs only that copy. It reads back the signed bytes before writing any file. The original remains private and untouched. Existing credentials are outside this workflow. Keep original credentials with their source.

## What recipients can verify

This narrow [C2PA 2.5](https://spec.c2pa.org/specifications/specifications/2.5/specs/C2PA_Specification.html) profile uses a version 2 claim titled **Atelier Provisional Mirror · Unfinished provisional AI draft**.

- `c2pa.actions.v2` records `c2pa.created` with IPTC `trainedAlgorithmicMedia`. The signer sees only the supplied draft. It sets `allActionsIncluded` to `false` to acknowledge possible unrecorded edits and verifies that boolean after signing (section 16.4.1.3).
- `c2pa.ingredient.v3` is a metadata-only model ingredient (`inputTo`, `c2pa.types.model`, section 16.5.8). The image, its filename, user prompts and model weights are never embedded as an ingredient.
- `c2pa.ai-disclosure` records `modelType` and `contentProfile.humanOversightLevel = prompt_guided` per sections 16.8.2 and G.5.14. The speaker has supplied a prompt and retains final judgment.
- `dev.bynanci.atelier.provisional` explicitly marks the draft unfinished, with `finishedArtwork` and `museumOriginal` both false. This last assertion is specific to Atelier. Other viewers can show the signed title even if they do not interpret it.

The isolated pin `c2pa-python==0.39.2` uses `c2pa-rs 0.92.9` in the tested wheel. Runtime checks enforce the post-APSB26-163 floor of `0.91.1` for the native SDK. This SDK reports `specVersion 2.4.0` for its validation results. The wrapper separately checks the above 2.5 fields, embedded assertion references, signature and image binding. This is a profile check, with no claim of full C2PA 2.5 certification. A local **Valid** result can include an untrusted issuer. The CLI reports signer trust separately. A signature cannot establish authorship, artistic merit or the truth of the signer’s statement. Offline checks do not establish current revocation status or long-term validity.

## Tests from source

```bash
~/.venvs/atelier-sign/bin/python -m pip install cryptography
~/.venvs/atelier-sign/bin/python -m unittest discover -s tests -p 'test_provenance.py' -v
```

The tests generate a short-lived local test certificate, sign images with synthetic GPS tags and verify the cleaned output. No private keys ship. Without optional packages, standard-library tests still check the profile, consent flag and version floor. Pixel and native signing tests report explicit skips.
