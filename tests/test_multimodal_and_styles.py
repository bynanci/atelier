"""Unit tests for zero-dependency multimodal transfer and 48-master style verification."""

from __future__ import annotations

import json
import math
import struct
import subprocess
import sys
import tempfile
import unittest
import wave
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "scripts"), str(ROOT / "skills/atelier/scripts")]
import audit_no_beautification as anb  # noqa: E402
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

    def test_goertzel_8khz_and_16khz_no_aliasing(self):
        def _write_tone(path: Path, sr: int, freq_hz: float, n_samples: int) -> None:
            with wave.open(str(path), "wb") as wf:
                wf.setnchannels(1)
                wf.setsampwidth(2)
                wf.setframerate(sr)
                frames = bytearray()
                for i in range(n_samples):
                    val = int(22000 * math.sin(2.0 * math.pi * freq_hz * i / sr))
                    frames.extend(struct.pack("<h", val))
                wf.writeframes(bytes(frames))

        with tempfile.TemporaryDirectory() as tmp:
            tmp_dir = Path(tmp)
            # 8 kHz (win_len = 20000 // 32 = 625 > 512) and 16 kHz (win_len = 24000 // 32 = 750 > 512)
            # Both exercise the length > 512 branch while verifying high bands do not alias.
            for sr, n_samples, low_hz, high_hz in (
                (8000, 20000, 130.0, 2900.0),
                (16000, 24000, 130.0, 2900.0),
            ):
                low_wav = tmp_dir / f"low_{sr}.wav"
                high_wav = tmp_dir / f"high_{sr}.wav"
                _write_tone(low_wav, sr, low_hz, n_samples)
                _write_tone(high_wav, sr, high_hz, n_samples)

                low_samples, got_sr_l = mt.decode_wav(low_wav)
                high_samples, got_sr_h = mt.decode_wav(high_wav)
                self.assertEqual(got_sr_l, sr)
                self.assertEqual(got_sr_h, sr)

                aud_low = mt.analyze_audio_samples(low_samples, sr)
                aud_high = mt.analyze_audio_samples(high_samples, sr)

                self.assertLess(aud_low["centroid"], 0.25, f"{sr}Hz low tone centroid")
                self.assertGreater(aud_high["centroid"], 0.65, f"{sr}Hz high tone centroid")
                self.assertGreater(max(aud_low["bands"]["low"]), max(aud_low["bands"]["high"]) * 4.0)
                self.assertGreater(max(aud_high["bands"]["high"]), max(aud_high["bands"]["low"]) * 4.0)

    def test_soft_idw_pigment_continuity(self):
        vermeer = next(x for x in tp.load_canon() if x["id"] == "vermeer-milkmaid-1658")
        mapper = mt._make_pigment_mapper(mt.style_profile(vermeer))
        # Smooth warm skin-tone ramp spanning sat from ~0.04 to ~0.36 across the former 0.14 jump.
        mapped = []
        for i in range(33):
            t = i / 32.0
            r = (206.0 + 24.0 * t) / 255.0
            g = (196.0 - 16.0 * t) / 255.0
            b = (190.0 - 44.0 * t) / 255.0
            lum = 0.299 * r + 0.587 * g + 0.114 * b
            mapped.append(mapper(lum, r, g, b))
        max_step = max(
            math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2])
            for a, b in zip(mapped, mapped[1:])
        )
        self.assertLess(max_step, 12.0, f"Detected color discontinuity in skin gradient: max_step={max_step:.2f}")

    def test_svg_your_marks_roundtrip_and_tamper_detection(self):
        by_id = {w["id"]: w for w in tp.load_canon()}
        rgb, w, h = vas._synthetic_aspect_scene(96, 104)
        media = mt.analyze_image_rgb(rgb, w, h)
        res_a = mt.transfer_to_artist(media, by_id["ma-yuan-angler-1195"], width=96, height=104)
        res_b = mt.transfer_to_artist(media, by_id["vermeer-milkmaid-1658"], width=96, height=104)

        raw_marks = (
            '<g id="your-marks" data-owner="user" opacity="0.93">'
            '<path d="M 11.2 19.7 L 17.9 14.3 L 26.4 23.8" fill="none" stroke="#1b1917" stroke-width="1.8"/>'
            '<g data-note="handwriting"><polyline points="32,44 37,41 43,47" fill="none" stroke="#312e2b"/></g>'
            "</g>"
        )
        svg_seed = f'<svg xmlns="http://www.w3.org/2000/svg">{raw_marks}</svg>'
        svg_1 = mt.format_transfer_svg(res_a, by_id["ma-yuan-angler-1195"], existing_marks_svg=svg_seed)
        svg_2 = mt.format_transfer_svg(res_b, by_id["vermeer-milkmaid-1658"], existing_marks_svg=svg_1)

        self.assertNotEqual(svg_1, svg_2)
        self.assertIn(raw_marks, svg_2)
        audit_ok = anb.audit_svg_marks(svg_1, svg_2)
        self.assertTrue(audit_ok["passed"], audit_ok)
        self.assertEqual(audit_ok["original_sha256"], audit_ok["output_sha256"])

        # Negative tamper controls: smoothed coordinate, reordered children, dropped group.
        svg_smoothed = svg_2.replace("17.9 14.3", "18.0 19.0")
        self.assertFalse(anb.audit_svg_marks(svg_1, svg_smoothed)["passed"])
        self.assertIn("marks_modified", anb.audit_svg_marks(svg_1, svg_smoothed)["issues"])

        reordered_marks = (
            '<g id="your-marks" data-owner="user" opacity="0.93">'
            '<g data-note="handwriting"><polyline points="32,44 37,41 43,47" fill="none" stroke="#312e2b"/></g>'
            '<path d="M 11.2 19.7 L 17.9 14.3 L 26.4 23.8" fill="none" stroke="#1b1917" stroke-width="1.8"/>'
            "</g>"
        )
        svg_reordered = svg_2.replace(raw_marks, reordered_marks)
        self.assertFalse(anb.audit_svg_marks(svg_1, svg_reordered)["passed"])
        self.assertIn("marks_modified", anb.audit_svg_marks(svg_1, svg_reordered)["issues"])

        svg_dropped = svg_2.replace(raw_marks, "")
        self.assertFalse(anb.audit_svg_marks(svg_1, svg_dropped)["passed"])
        self.assertIn("missing_output_marks", anb.audit_svg_marks(svg_1, svg_dropped)["issues"])

    def test_lint_output_json_cli(self):
        proc = subprocess.run(
            [sys.executable, str(ROOT / "skills/atelier/scripts/lint_output.py"), "--response", "-", "--mode", "a", "--json"],
            input="An 8k photorealistic masterpiece.\n",
            text=True,
            capture_output=True,
            check=False,
        )
        self.assertEqual(proc.returncode, 1)
        payload = json.loads(proc.stdout)
        self.assertFalse(payload["ok"])
        self.assertTrue(payload["violations"])
        v0 = payload["violations"][0]
        self.assertEqual(v0["rule_id"], "FIRST_ORDER_SLOP")
        self.assertTrue(v0["formatted"].startswith("[FIRST_ORDER_SLOP] "))
        self.assertIn(" -> FIX: ", v0["formatted"])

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
            self.assertLess(scores["max_lag_autocorr"], 0.05, aid)


if __name__ == "__main__":
    unittest.main()
