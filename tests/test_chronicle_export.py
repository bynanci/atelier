"""Exercise both portable exports and optional C2PA image/log binding."""
import hashlib
import json
import subprocess
import sys
import tempfile
import unittest
import zlib
from unittest.mock import patch
from pathlib import Path

from test_chronicle import ROOT, SCRIPTS, c, hand_log
from test_provenance import Image, c2pa, certificate, draft

import chronicle_frames as frames
import tactile_paint as tp


def study():
    work = tp.load_canon()[0]
    return c.study(work, tp.study_packet(work))


def run_cli(script, *args):
    return subprocess.run([sys.executable, "-IS", script, *args], capture_output=True, text=True)


class ReplayExport(unittest.TestCase):
    def test_all_prefixes_and_strides_across_wash_and_hand(self):
        h, strokes = study()
        _, pen = hand_log()
        t = strokes[-1]["t_ms"] + strokes[-1]["samples"][-1][2]
        strokes.extend(dict(mark, radius_100=150, t_ms=t + mark["t_ms"]) for mark in pen)
        original = c.serialize(h, strokes)
        with patch.object(frames, "_wash", wraps=frames._wash) as wash:
            full = dict(frames.frames(h, strokes, 1))
            self.assertEqual(wash.call_count, 1)
        # The v4.1.0 exporter on the first public study. Hash decoded scanlines
        # to avoid coupling to a particular zlib implementation.
        digest = hashlib.sha256()
        for i in range(1, len(c.STUDY) + 1):
            self.assertEqual(full[i][37:41], b"IDAT")
            digest.update(zlib.decompress(full[i][41:-16]))
        self.assertEqual(digest.hexdigest(), "46edf81c80e3e15efb5374e331583b5bd053efe0c9866f85a31dd46611166465")
        self.assertNotEqual(full[19], full[20])
        for stride in (4, 13, 14, 19, 50):
            with self.subTest(stride=stride):
                sparse = list(frames.frames(h, strokes, stride))
                stops = [*range(stride, len(strokes), stride), len(strokes)]
                self.assertEqual(sparse, [(i, full[i]) for i in stops])
        self.assertEqual(original, c.serialize(h, strokes))
        plain, marks = hand_log()
        self.assertEqual(frames.final_png(plain, marks), dict(frames.frames(plain, marks, 1))[2])

    def test_frame_outputs(self):
        with tempfile.TemporaryDirectory() as d:
            path = Path(d)
            data = c.serialize(*study())
            log = path / "log.jsonl"
            log.write_bytes(data)
            a, b = path / "a", path / "b"
            cli = SCRIPTS / "tactile_paint.py"
            for mode, value, directory in (("--chronicle", log, a), ("--id", "fan-kuan-travelers-1000", b)):
                result = run_cli(cli, mode, value, "--every", "7", "--export-frames", directory)
                self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual((a/"frames.json").read_bytes(), (b/"frames.json").read_bytes())
            report = json.loads((a/"frames.json").read_bytes())
            self.assertEqual(report["chronicle_sha256"], c.deserialize(data)[2])
            self.assertEqual([f["through_stroke"] for f in report["frames"]], [7, 14, 19])
            self.assertEqual(len({f["sha256"] for f in report["frames"]}), 3)
            for f in report["frames"]:
                raw = (a/f["file"]).read_bytes()
                self.assertEqual(raw, (b/f["file"]).read_bytes())
                self.assertTrue(raw.startswith(b"\x89PNG\r\n\x1a\n"))
                self.assertEqual(hashlib.sha256(raw).hexdigest(), f["sha256"])
            self.assertNotEqual(run_cli(cli, "--chronicle", log, "--export-frames", a).returncode, 0)
            log.write_bytes(data.replace(b'"edition":0', b'"edition":1'))
            self.assertNotEqual(run_cli(cli, "--chronicle", log, "--export-frames", path/"c").returncode, 0)
            self.assertFalse((path/"c").exists())

    def test_standalone_library_copy_explains_the_local_export_boundary(self):
        with tempfile.TemporaryDirectory() as d:
            library = Path(d) / "tactile_paint.py"
            library.write_bytes((SCRIPTS / library.name).read_bytes())
            result = run_cli(library, "--id", "fan-kuan-travelers-1000", "--format", "chronicle")
            self.assertEqual(result.returncode, 2)
            self.assertIn("Skill or toolkit", result.stderr)
            self.assertEqual(result.stdout, "")
            self.assertNotIn("Traceback", result.stderr)
            result = run_cli(library, "--format", "chronicle", "--list-presets")
            self.assertIn("needs a single study", result.stderr)

    def test_chain_cli(self):
        cli = ROOT / "scripts/verify_chronicle_chain.py"
        with tempfile.TemporaryDirectory() as d:
            path = Path(d)/"raw.jsonl"
            raw = c.serialize(*hand_log())
            root = c.deserialize(raw)[2]
            path.write_bytes(raw)
            self.assertEqual(run_cli(cli, path, "--expected-root", root).returncode, 0)
            self.assertNotEqual(run_cli(cli, path, "--expected-root", "0"*64).returncode, 0)
            self.assertNotEqual(run_cli(cli, path, "--signed", path).returncode, 0)
            for i in (1, 2):
                records = raw.splitlines(keepends=True)
                records[i] = records[i].replace(b"#661242", b"#FF1242")
                path.write_bytes(b"".join(records))
                self.assertNotEqual(run_cli(cli, path).returncode, 0)

    def test_iptc_source_classes_for_study_pen_and_both(self):
        h, ss = study()
        hand, marks = hand_log()
        end = ss[-1]["t_ms"] + ss[-1]["samples"][-1][2]
        both = ss + [dict(marks[0], t_ms=end, radius_100=150)]
        for header, strokes, codes in [
            (hand, marks, ["digitalCreation"]),
            (h, ss, ["algorithmicMedia"]),
            (h, both, ["algorithmicMedia", "digitalCreation"]),
        ]:
            log = c.deserialize(c.serialize(header, strokes))
            manifest = draft.chronicle_manifest(log)
            draft.check_chronicle_profile(manifest, log)
            assertions = {v["label"]:v["data"] for v in manifest["assertions"]}
            self.assertNotIn(draft.DISCLOSURE, assertions)
            actions = assertions["c2pa.actions.v2"]["actions"]
            self.assertEqual([a["digitalSourceType"].split("/")[-1] for a in actions], codes)
            profile = assertions[draft.CHRONICLE]
            self.assertEqual(profile["root"], log[2])
            self.assertFalse(profile["physicalInputVerified"])
            self.assertNotIn("points", json.dumps(manifest))
            profile["root"] = "0"*64
            self.assertRaises(ValueError, draft.check_chronicle_profile, manifest, log)

    @unittest.skipUnless(c2pa and Image, "optional C2PA SDK, cryptography and Pillow unavailable")
    def test_real_signed_replay(self):
        with tempfile.TemporaryDirectory() as folder:
            base = Path(folder)
            src, out = base/"private.jsonl", base/"signed.png"
            chain, key = certificate()
            cert, private = base/"cert.pem", base/"key.pem"
            cert.write_bytes(chain)
            private.write_bytes(key)
            h, ss = study()
            _, marks = hand_log()
            end = ss[-1]["t_ms"] + ss[-1]["samples"][-1][2]
            # Exercise the adaptive grid on a pen overlay from a scaled view.
            pen = [[(i + 1) * 640 / 521, (i + 12) * 288 / 234.45, 5*i, 650, 15, 22] for i in range(40)]
            ss.append(dict(marks[0], t_ms=end, radius_100=150, samples=pen))
            src.write_bytes(c.serialize(h, ss))
            self.assertEqual(c.read_log(src)[1][-1]["samples"], pen)
            cmd = [sys.executable, draft.__file__, "--chronicle", src, "--out", out,
                   "--cert", cert, "--key", private]
            p = subprocess.run(cmd, capture_output=True, text=True)
            self.assertEqual(p.returncode, 0, p.stderr)
            self.assertNotEqual(subprocess.run(cmd, capture_output=True).returncode, 0)
            raw = out.read_bytes()
            for token in (b"algorithmicMedia", b"digitalCreation", draft.CHRONICLE.encode()):
                self.assertIn(token, raw)
            self.assertNotIn(b"trainedAlgorithmicMedia", raw)
            self.assertNotIn(b"private.jsonl", raw)
            verify = [sys.executable, ROOT/"scripts/verify_chronicle_chain.py", src, "--signed", out]
            self.assertEqual(subprocess.run(verify, capture_output=True).returncode, 0)
            with self.assertRaises(ValueError):
                draft.verify_replay_pixels(raw, c.deserialize(c.serialize(*hand_log())))
            ss[-1]["samples"][0][1] += 1
            src.write_bytes(c.serialize(h, ss))
            self.assertNotEqual(subprocess.run(verify, capture_output=True).returncode, 0)
            src.write_bytes(src.read_bytes().replace(b"#661242", b"#FF1242"))
            out.unlink()
            self.assertNotEqual(subprocess.run(cmd, capture_output=True).returncode, 0)
            self.assertFalse(out.exists())

    def test_pen_cannot_amplify_rendering_without_bound(self):
        h, strokes = hand_log()
        self.assertRaises(ValueError, next, frames.frames(h, strokes, 0))
        h.update(width=4096, height=4096)
        self.assertRaises(ValueError, next, frames.frames(h, strokes * 20, 1))


if __name__ == "__main__":
    unittest.main()
