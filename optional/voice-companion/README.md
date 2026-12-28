# 本機聽寫 · An editable first pass

先說一段話，停下來，讀一遍。模型把語氣寫得太肯定、把台語換成華語，或漏掉一個「毋」字時，先把原意改回來。手記只從你選定的文字出發。

The browser and this CLI work independently. The browser’s **本機聽寫 / Speak locally** checks for an installed `zh-TW` or `en-US` pack only on a tap. It requires a secure context, Web Speech with `processLocally`, Web Audio and microphone permission. Unsupported devices keep an editable text box. No language pack installs automatically. The browser stores no recording. A coarse volume trace lasts only for the current draft. **只用文字 / Use text only** drops that trace and keeps your words. Audio and timing data are absent from the notes. A chosen ink line remains visible in the PNG.

## 1 · Choose a local model

The CLI reads one existing WAV. It has no microphone, cloud API, account, URL or model-download option. Obtain a trusted, complete model snapshot separately, including the tokenizer, processor, generation config and all safetensors shards. Setup downloads contact the package or model host and can consume several GB. You can transfer those files from another machine. The toolkit includes no weights.

| Speech | Local snapshot | What to check |
| --- | --- | --- |
| Taiwan Mandarin, including code switching | [Breeze-ASR-25](https://huggingface.co/MediaTek-Research/Breeze-ASR-25/tree/cffe7ccb404d025296a00758d0a33468bec3a9d0) | About 3.1 GB of weights. Check punctuation and proper names. |
| Taiwanese Hokkien / 台語 | [Breeze-ASR-26](https://huggingface.co/MediaTek-Research/Breeze-ASR-26/tree/7b992682e7f5ceedd0a41ebec240f01ba469d19e) | About 6.2 GB. The model was trained on synthetic speech and produces Mandarin characters. It can lose Taigi spelling, register or meaning. |

Both checkpoints use the Whisper Chinese transcription token. Model choice determines the speech variety. Check the model cards for their licences and limitations. A CPU works with sufficient memory. Allow more RAM than the weight size.

## 2 · Make a private text file

Run from the repository or the extracted toolkit root. Use a dedicated environment. The following example assumes a CPU build of PyTorch suitable for your platform. Only the first two commands set up dependencies.

```bash
python3 -m venv ~/.venvs/atelier-voice
~/.venvs/atelier-voice/bin/python -m pip install -r optional/voice-companion/requirements.txt
~/.venvs/atelier-voice/bin/python optional/voice-companion/voice.py transcribe ~/Private/voice.wav \
  --model-dir ~/Models/Breeze-ASR-26 --out ~/Private/words.txt
```

The input must be uncompressed mono 16 kHz signed 16-bit PCM WAV. If necessary, convert a separate local copy with `ffmpeg -n -i input.wav -ac 1 -ar 16000 -c:a pcm_s16le voice.wav`. Keep recordings and transcripts outside shared or synced directories.

The wrapper enforces offline model loading, disables library telemetry, reads 20 ms frames and cuts at 400 ms of silence or 30 seconds of continuous speech. Its RMS gate is a simple voice activity heuristic. For quiet speech, try `--threshold 0.004`. For noisy rooms, adjust upwards. Noise may trigger a transcript. Review each chunk boundary. The output is an exclusive UTF-8 file with POSIX permissions `0600`. Existing files stay untouched.

## 3 · Review, then describe

Read and edit `words.txt` in a local editor. Run this second command only when ready. You can also start here with any text file, without ASR or optional packages.

```bash
python3 optional/voice-companion/voice.py describe ~/Private/words.txt --lang zh
```

The companion sends the edited passage through standard input to `query_canon.py --describe -`. Nothing places the transcript on the command line. The result is a local painter’s note and source when a cue matches. A passage can contain up to 4,096 characters. To paint directly, paste up to 600 UTF-16 units in the offline studio. Delete your own WAV and text files when finished. The companion leaves them with you.
