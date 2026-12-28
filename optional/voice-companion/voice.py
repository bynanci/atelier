#!/usr/bin/env python3
"""Offline Breeze ASR. Transcribe, review in an editor, then explicitly describe."""

from __future__ import annotations

import argparse
import math
import os
import subprocess
import sys
import wave
from array import array
from collections.abc import Iterator
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
QUERY = ROOT / "skills" / "atelier" / "scripts" / "query_canon.py"
RATE = 16_000
FRAME = RATE // 50  # 20 ms
MAX_SAMPLES = 30 * RATE
PADDING = 8  # 160 ms of context
BREAK = 20  # 400 ms of quiet


def voice_chunks(source: Path, threshold: float = 0.008) -> Iterator[array]:
    """Bound memory, skip silence and cut first at pauses, then at 30 seconds."""
    if not 0 < threshold < 1:
        raise ValueError("Choose a silence threshold between 0 and 1.")
    with wave.open(str(source), "rb") as wav:
        if (wav.getnchannels(), wav.getsampwidth(), wav.getframerate(), wav.getcomptype()) != (
            1,
            2,
            RATE,
            "NONE",
        ):
            raise ValueError("Expected a mono 16 kHz signed 16-bit PCM WAV.")
        chunk, lead = array("h"), array("h")
        silence = 0
        while block := wav.readframes(FRAME):
            samples = array("h")
            samples.frombytes(block)
            if sys.byteorder != "little":
                samples.byteswap()
            rms = math.sqrt(sum(s * s for s in samples) / len(samples)) / 32768
            if rms >= threshold:
                if not chunk:
                    chunk.extend(lead)
                    del lead[:]
                silence = 0
            elif not chunk:
                lead.extend(samples)
                del lead[: -PADDING * FRAME]
                continue
            else:
                silence += 1
            chunk.extend(samples)
            if silence >= BREAK or len(chunk) >= MAX_SAMPLES:
                yield chunk
                chunk = array("h")
                silence = 0
        if chunk:
            yield chunk


def local_model(directory: Path):
    """Only a trusted, complete local Whisper snapshot using safetensors."""
    directory = directory.expanduser().resolve()
    if (
        not directory.is_dir()
        or not (directory / "config.json").is_file()
        or not any(directory.glob("*.safetensors"))
    ):
        raise ValueError("Provide a local Breeze-ASR-25 or Breeze-ASR-26 directory with safetensors weights.")
    # Set these before importing either the hub or transformers.
    os.environ.update(
        HF_HUB_OFFLINE="1",
        TRANSFORMERS_OFFLINE="1",
        HF_HUB_DISABLE_TELEMETRY="1",
        DO_NOT_TRACK="1",
        HF_HUB_DISABLE_PROGRESS_BARS="1",
        TOKENIZERS_PARALLELISM="false",
    )
    try:
        import torch
        from transformers import WhisperForConditionalGeneration, WhisperProcessor
    except ImportError as exc:
        raise ValueError(
            "Install optional/voice-companion/requirements.txt in a separate environment."
        ) from exc

    processor = WhisperProcessor.from_pretrained(str(directory), local_files_only=True)
    model = WhisperForConditionalGeneration.from_pretrained(
        str(directory), local_files_only=True, use_safetensors=True
    ).eval()

    @torch.inference_mode()
    def decode(chunk: array) -> str:
        waveform = [sample / 32768 for sample in chunk]
        features = processor(waveform, sampling_rate=RATE, return_tensors="pt", return_attention_mask=True)
        result = model.generate(**features, language="zh", task="transcribe", do_sample=False)
        return processor.batch_decode(result, skip_special_tokens=True)[0]

    return decode


def transcribe(wav: Path, directory: Path, output: Path, threshold: float) -> None:
    if output.exists() or output.is_symlink():
        raise FileExistsError("Use a new transcript path. Existing files are left untouched.")
    decode = None
    parts = []
    for chunk in voice_chunks(wav, threshold):
        if decode is None:
            decode = local_model(directory)
        words = decode(chunk)
        if words.strip():
            parts.append(words)
    if not parts:
        raise ValueError("No transcript. Check the audio level or type your words directly.")
    # A private, exclusive create only after every chunk succeeds. No waveform,
    # confidence data, prompts or identifying source paths enter the transcript.
    with open(
        output, "x", encoding="utf-8", opener=lambda name, flags: os.open(name, flags, 0o600)
    ) as target:
        target.write("\n".join(parts))
    print("Editable transcript ready. Review it locally before running describe.", file=sys.stderr)


def describe(path: Path, lang: str) -> int:
    if not QUERY.is_file():
        raise ValueError("Keep the companion beside the included skills/atelier directory.")
    with path.open(encoding="utf-8-sig") as source:
        text = source.read(4097)
    if not text.strip() or len(text) > 4096:
        raise ValueError("Review a passage of 1–4096 characters. Longer text will not be truncated.")
    # Keep the edited words off process lists and shell history.
    return subprocess.run(
        [sys.executable, "-I", "-X", "utf8", str(QUERY), "--describe", "-", "--lang", lang],
        input=text,
        encoding="utf-8",
        check=False,
    ).returncode


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    actions = parser.add_subparsers(dest="command", required=True)
    record = actions.add_parser(
        "transcribe", help="Write an editable transcript. Never sends or interprets audio."
    )
    record.add_argument("wav", type=Path, help="16 kHz, mono, signed 16-bit PCM WAV")
    record.add_argument(
        "--model-dir", type=Path, required=True, help="Already downloaded Breeze-ASR-25 or -26"
    )
    record.add_argument("--out", type=Path, required=True, help="New UTF-8 transcript")
    record.add_argument("--threshold", type=float, default=0.008, help="RMS silence gate, default 0.008")
    read = actions.add_parser("describe", help="Pass an edited passage to the local canon via stdin.")
    read.add_argument("transcript", type=Path)
    read.add_argument("--lang", choices=("zh", "en", "both"), default="zh")
    args = parser.parse_args()
    try:
        if args.command == "describe":
            return describe(args.transcript, args.lang)
        transcribe(args.wav, args.model_dir, args.out, args.threshold)
    except (ValueError, OSError, RuntimeError, wave.Error, EOFError) as exc:
        parser.error(str(exc) or "Cannot read the local input.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
