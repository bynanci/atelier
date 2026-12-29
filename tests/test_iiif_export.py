"""Local IIIF exports keep scans and time annotations separate from study traces."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from xml.etree import ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import export_iiif as iiif  # noqa: E402
import chronicle_frames  # noqa: E402
from test_chronicle import hand_log  # noqa: E402

BASE = "https://example.org/notebook"
WEBM_HEADER = b"\x1aE\xdf\xa3"  # Container signature only, no claim of decodability.


class TestIIIF(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.log = iiif.chronicle.serialize(*hand_log())
        cls.sheet = chronicle_frames.final_png(*hand_log())

    def test_visible_only_never_invents_scans_or_handwriting(self):
        rows = iiif.build(BASE + "/", {"visible": self.sheet}, title="三點的窗")
        self.assertEqual(set(rows), {"manifest.json", "visible.png"})
        manifest = json.loads(rows["manifest.json"])
        self.assertEqual(manifest["@context"], "http://iiif.io/api/presentation/3/context.json")
        self.assertEqual(manifest["id"], BASE+"/manifest.json")
        self.assertEqual(manifest["label"], {"none": ["三點的窗"]})
        body = manifest["items"][0]["items"][0]["items"][0]["body"]
        self.assertEqual(body["type"], "Image")
        self.assertEqual((body["width"], body["height"]), (640, 288))
        self.assertEqual(rows["visible.png"], self.sheet)

    def test_choice_preserves_sources_and_numbers(self):
        # Synthetic layers exercise structure alone. They have no scientific content.
        layers = dict.fromkeys(("visible", "irr", "ma-xrf"), self.sheet)
        files = iiif.build(BASE, layers, hand=self.log, film=(WEBM_HEADER, 960, 540, "2"),
                           segments=[("0.002", "1.125", "轉入暗處"), (1.125, 2, "停筆")])
        self.assertEqual(files, iiif.build(BASE, layers, hand=self.log, film=(WEBM_HEADER, 960, 540, "2"),
                         segments=[("0.002", "1.125", "轉入暗處"), (1.125, 2, "停筆")]))
        sheet, film = json.loads(files["manifest.json"])["items"]
        body = sheet["items"][0]["items"][0]["body"]
        self.assertEqual(body["type"], "Choice")
        self.assertEqual([item["id"] for item in body["items"]],
                         [BASE+"/"+p for p in ("visible.png", "irr.png", "ma-xrf.png", "marks.svg")])
        svg = ET.fromstring(files["marks.svg"])
        self.assertEqual(svg[0].get("id"), "your-marks")
        for path, stroke in zip(svg.findall(".//{*}polyline"), hand_log()[1], strict=True):
            points = [list(map(float, p.split(","))) for p in path.get("points").split()]
            self.assertEqual(points, [s[:2] for s in stroke["samples"]])
        self.assertEqual(film["duration"], 2)
        self.assertEqual([n["target"] for n in film["annotations"][0]["items"]],
                         [BASE+"/canvas/film#t=0.002,1.125", BASE+"/canvas/film#t=1.125,2"])
        self.assertEqual(files["film.webm"], WEBM_HEADER)

    def test_reject_misaligned_untrusted_or_ambiguous(self):
        tiny = chronicle_frames._png(1, 1, b"\x00\x00\x00")
        for args in [({}, {}), ({"irr": self.sheet}, {}), ({"visible": self.sheet, "ma-xrf": tiny}, {}),
                     ({"visible": tiny}, {"hand": self.log}), ({"visible": self.sheet}, {"hand": self.log[:-1]}),
                     ({"visible": self.sheet}, {"segments": [(0, 1, "start")]}),
                     ({"visible": self.sheet}, {"title": "<img>"}), ({"visible": b"<svg/>"}, {})]:
            with self.assertRaises(ValueError):
                iiif.build(BASE, args[0], **args[1])
        for base in ["file:///tmp", "https://u:p@example.org", BASE+"/../path", BASE+"?x=1",
                     BASE+"#t=2", "http://example.org", "https://example.org:999999/"]:
            with self.assertRaises(ValueError):
                iiif.build(base, {"visible": self.sheet})
        for start, end in [(-1, 2), (0, 4), (2, 1), (2, 2), (0, float("nan")), (0, 0.0000001)]:
            with self.assertRaises(ValueError):
                iiif.build(BASE, {}, film=(WEBM_HEADER, 100, 100, 3), segments=[(start, end, "note")])
        with self.assertRaises(ValueError):
            iiif.build(BASE, {}, film=(b"unknown", 100, 100, 3))

    def test_cli_does_not_overwrite_or_leak_source_name(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "manifest"
            path = Path(tmp) / "private name.png"
            path.write_bytes(self.sheet)
            cmd = [sys.executable, "-IS", iiif.__file__, out, "--base", BASE, "--visible", path]
            subprocess.run(cmd, check=True, capture_output=True)
            self.assertNotIn(b"private name", (out/"manifest.json").read_bytes())
            self.assertNotEqual(subprocess.run(cmd, capture_output=True).returncode, 0)
            self.assertEqual((out/"visible.png").read_bytes(), self.sheet)
