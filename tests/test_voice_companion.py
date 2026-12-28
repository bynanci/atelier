"""Exercise the local boundary with synthetic PCM. No weights or ASR needed."""

import os
import stat
import struct
import subprocess
import sys
import tempfile
import unittest
import wave
from pathlib import Path
from unittest.mock import Mock, patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "optional" / "voice-companion"))
import voice  # noqa: E402


class CompanionTests(unittest.TestCase):
    def setUp(self):
        work = tempfile.TemporaryDirectory()
        self.addCleanup(work.cleanup)
        self.root = Path(work.name)
        self.clip = self.root / "audio.wav"
        self.target = self.root / "private.txt"

    def wav(self, segments, rate=16000):
        with wave.open(str(self.clip), "wb") as w:
            w.setparams((1, 2, rate, 0, "NONE", "not compressed"))
            for amp, frames in segments:
                w.writeframes(struct.pack("<h", amp) * frames)

    def test_pause_split_and_30_seconds(self):
        self.wav([(0, 16000), (5000, 9000), (0, 10111), (-2000, 35 * 16000 + 67)])
        chunks = list(voice.voice_chunks(self.clip))
        self.assertEqual(len(chunks), 3)
        self.assertEqual(max(map(len, chunks)), 30 * 16000)
        self.assertEqual(sum(c.count(5000) for c in chunks), 9000)
        self.assertEqual(sum(c.count(-2000) for c in chunks), 35 * 16000 + 67)
        self.assertTrue(all(0 < len(c) <= voice.MAX_SAMPLES for c in chunks))

    def test_silence_and_wrong_format_never_load_weights(self):
        with patch.object(voice, "local_model") as load:
            for rate in (16000, 8000):
                self.wav([(0, 32000)], rate)
                with self.assertRaises(ValueError):
                    voice.transcribe(self.clip, self.root, self.target, 0.008)
            self.assertFalse(self.target.exists())
            load.assert_not_called()

    def test_refuse_model_id_or_missing_local_weights(self):
        with self.assertRaisesRegex(ValueError, "local Breeze"):
            voice.local_model(self.root / "MediaTek-Research" / "Breeze-ASR-25")

    def test_local_review_before_any_canon_call(self):
        self.wav([(5000, 2000), (0, 14500), (5000, 2000)])
        raw = " 我說的話\n還有這些  "
        with (
            patch.object(voice, "local_model", return_value=Mock(side_effect=raw.splitlines())),
            patch.object(voice.subprocess, "run") as query,
        ):
            with patch("sys.stderr"):
                voice.transcribe(self.clip, self.root, self.target, 0.01)
            query.assert_not_called()
            self.assertEqual(self.target.read_text(encoding="utf-8"), raw)
            if os.name == "posix":
                self.assertEqual(stat.S_IMODE(self.target.stat().st_mode), 0o600)
            with self.assertRaises(FileExistsError):
                voice.transcribe(self.clip, self.root, self.target, 0.01)
            edited = "媽媽的聲音是一顆紅色方塊。"
            self.target.write_text(edited, encoding="utf-8")
            voice.describe(self.target, "zh")
            self.assertEqual(query.call_args.kwargs["input"], edited)
            args = query.call_args.args[0]
            self.assertEqual(args[-4:], ["--describe", "-", "--lang", "zh"])
            self.assertNotIn(edited, str(args))
        result = subprocess.run(
            [sys.executable, "-IS", voice.__file__, "describe", str(self.target)],
            capture_output=True,
            encoding="utf-8",
            check=True,
        )
        self.assertIn("上村松園", result.stdout)
        self.assertNotIn(edited, result.stdout + result.stderr)

    def test_no_partial_write_or_truncated_description(self):
        self.wav([(5000, 2000), (0, 8500), (5000, 2000)])
        with patch.object(voice, "local_model", return_value=Mock(side_effect=["first", RuntimeError()])):
            with self.assertRaises(RuntimeError):
                voice.transcribe(self.clip, self.root, self.target, 0.01)
        self.assertFalse(self.target.exists())
        self.target.write_text("a" * 4097, encoding="utf-8")
        with self.assertRaises(ValueError):
            voice.describe(self.target, "zh")
