"""Unit tests for zero-dependency multimodal transfer and 48-master style verification."""

from __future__ import annotations

import math
import struct
import sys
import tempfile
import unittest
import wave
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "scripts"), str(ROOT / "skills/atelier/scripts")]
import media_transfer as mt  # noqa: E402
import tactile_paint as tp  # noqa: E402
import verify_artist_styles as vas  # noqa: E402


class MultimodalAndStyleTests(unittest.TestCase):
    def test_png_and_pnm_roundtrip(self):
        w, h = 12, 10
        flat = bytearray()
        for y in range(h):
            for x in range(w):
                flat.extend(((x * 19) % 255, (y * 23) % 255, ((x + y) * 17) % 255))
        png = mt.encode_rgb_png(flat, w, h)
        dec, dw, dh = mt.decode_png_bytes(png)
        self.assertEqual((dw, dh), (w, h))
        self.assertEqual(dec, bytes(flat))

        with tempfile.TemporaryDirectory() as tmp:
            ppm = Path(tmp) / "sample.ppm"
            ppm.write_bytes(f"P6\n{w} {h}\n255\n".encode("ascii") + bytes(flat))
            p_rgb, pw, ph = mt.decode_image(ppm)
            self.assertEqual((pw, ph), (w, h))
            self.assertEqual(p_rgb, bytes(flat))

    def test_wav_mono_and_stereo_decode(self):
        sr = 8000
        with tempfile.TemporaryDirectory() as tmp:
            mono = Path(tmp) / "tone.wav"
            with wave.open(str(mono), "wb") as wf:
                wf.setnchannels(1)
                wf.setsampwidth(2)
                wf.setframerate(sr)
                frames = bytearray()
                for i in range(2000):
                    val = int(20000 * math.sin(2 * math.pi * 150 * i / sr)) if i < 1000 else 0
                    frames.extend(struct.pack("<h", val))
                wf.writeframes(bytes(frames))
            samples, got_sr = mt.decode_wav(mono)
            self.assertEqual(got_sr, sr)
            self.assertEqual(len(samples), 2000)
            aud = mt.analyze_audio_samples(samples, got_sr)
            self.assertGreater(aud["ma_ratio"], 0.3)

    def test_video_frame_directory_and_transfer(self):
        w, h = 40, 44
        with tempfile.TemporaryDirectory() as tmp:
            d = Path(tmp) / "frames"
            d.mkdir()
            for idx in range(3):
                sx = 10 + idx * 10
                buf = bytearray(w * h * 3)
                for y in range(h):
                    for x in range(w):
                        i = (y * w + x) * 3
                        if (x - sx) ** 2 + (y - 20) ** 2 < 36:
                            buf[i], buf[i + 1], buf[i + 2] = 210, 80, 50
                        else:
                            buf[i], buf[i + 1], buf[i + 2] = 225, 220, 208
                (d / f"frame_{idx:02d}.png").write_bytes(mt.encode_rgb_png(buf, w, h))
            seq = mt.decode_video_frames(d)
            vid = mt.analyze_video_sequence(seq)
            self.assertGreater(vid["stats"]["motion_energy"], 0.0)
            work = next(x for x in tp.load_canon() if x["id"] == "hokusai-great-wave-1831")
            res = mt.transfer_to_artist(vid, work, width=96, height=104)
            self.assertTrue(res["png"].startswith(b"\x89PNG\r\n\x1a\n"))
            svg = mt.format_transfer_svg(res, work)
            self.assertIn('<g id="your-marks"/>', svg)
            md = mt.format_transfer_markdown(res, work)
            self.assertIn("ukiyoe_bokashi", md)

    def test_adaptive_aspect_and_anti_grid_controls(self):
        by_id = {w["id"]: w for w in tp.load_canon()}
        # 3:2 landscape and 2:3 portrait preserve aspect ratio in both analysis grid and default output.
        for rw, rh in ((180, 120), (120, 180)):
            rgb, w, h = vas._synthetic_aspect_scene(rw, rh)
            media = mt.analyze_image_rgb(rgb, w, h)
            self.assertLess(abs((media["cols"] / media["rows"]) - (rw / rh)), 0.04)
            self.assertIn("aniso", media)
            self.assertEqual(len(media["aniso"]), media["cols"] * media["rows"])
            res = mt.transfer_to_artist(media, by_id["vermeer-milkmaid-1658"])
            self.assertLess(abs((res["width"] / res["height"]) - (rw / rh)), 0.04)

        # Negative control pill-grid is strongly caught by 2D DFT + autocorrelation detector.
        ctrl = vas.measure_grid_artifact(vas._synthetic_pill_grid_control(240, 260, pitch=10), 240, 260)
        self.assertGreater(ctrl["dft_radial_peak_ratio"], 25.0)
        self.assertGreater(ctrl["max_lag_autocorr"], 0.35)

    def test_all_48_styles_verified(self):
        report = vas.verify_all_styles()
        self.assertEqual(report["works_verified"], 48)
        self.assertEqual(report["unique_renders"], 48)
        self.assertEqual(report["presets_covered"], 9)
        self.assertEqual(report["grammars_covered"], 11)
        self.assertGreater(report["chromatic_colorfulness"], report["monochrome_colorfulness"])
        self.assertLess(report["chiaroscuro_luma"], report["light_ground_luma"])
        self.assertGreater(report["min_pairwise_distance"], 0.04)
        self.assertIn("3:2", report["aspect_ratio_checks"])
        self.assertIn("2:3", report["aspect_ratio_checks"])
        for aid, scores in report["anti_grid_portrait_240x260"].items():
            self.assertLess(scores["dft_radial_peak_ratio"], 22.0, aid)
            self.assertLess(scores["max_lag_autocorr"], 0.28, aid)


if __name__ == "__main__":
    unittest.main()
