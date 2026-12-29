"""Canonical JSONL contract and fail-closed boundaries, Python -IS compatible."""
import base64
import hashlib
import math
import struct
import json
import subprocess
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SCRIPTS = ROOT / "skills/atelier/scripts"
sys.path.insert(0, str(SCRIPTS))
import chronicle as c  # noqa: E402


def hand_log():
    h = dict(kind="header", schema=c.SCHEMA, width=640, height=288, track="studio",
             paper="#FEF7EF", edition=0, surface=None, work=None)
    s = dict(kind="stroke", origin="human_marks", stage="human_marks", t_ms=0, pause_before_ms=0,
             pigment=c.pigment("#661242"), radius_100=300,
             samples=[[2.25, 7.2, 0, 0, 80, 15], [2, 7, 50, 512, 5, -45], [6.0, 13.1, 173, 1024, 30, -90]])
    return h, [s, dict(s, t_ms=598, pause_before_ms=425)]


class TestChronicle(unittest.TestCase):
    def test_studio_and_chain(self):
        h, strokes = hand_log()
        data = c.serialize(h, strokes)
        h2, s2, root = c.deserialize(data)
        self.assertEqual((h, strokes), (h2, s2))
        self.assertEqual(data, c.serialize(h2, s2))
        tip = bytes(32)
        for line in data.splitlines(keepends=True)[:-1]:
            tip = hashlib.sha256(tip + line).digest()
        self.assertEqual(root, tip.hex())
        self.assertRaises(ValueError, c.deserialize, data, "0" * 64)
        self.assertEqual(c.deserialize(data, root)[2], root)
        self.assertEqual(json.loads((ROOT / "schemas/chronicle.schema.json").read_bytes())
                         ["$defs"]["stroke"]["properties"]["stage"]["enum"], list(c.STAGES))

    def test_raw_coordinates_and_controls(self):
        h, strokes = hand_log()
        data = c.serialize(h, strokes)
        for corrupted in (data[:-1], data+b"\n", data.replace(b'"n":3', b'"n":4'),
                          data.replace(b"human_marks", b"simulated_study"),
                          data.replace(b'"width"', b'"width":20,"width"'),
                          data.replace(b'"t_ms":598', b'"t_ms":599'),
                          data.replace(b'"width":640', b'"width":true'),
                          data.replace(b"#661242", b"#651242"), data.replace(b"\n", b"\r\n")):
            self.assertRaises(ValueError, c.deserialize, corrupted)
        for bad in ("AQ==", "gA==", "AAA=", "AQAA", "QAAAAAAAAAAA", "///="):
            self.assertRaises(ValueError, c.decode_points, bad, 1)
        for value in (float("nan"), float("inf"), 10**100, -65536, "1", True):
            self.assertRaises(ValueError, c.encode_points, [[value, 1, 0, 0, 0, 0]])
        strokes[0]["origin"] = "simulated_study"
        self.assertRaises(ValueError, c.serialize, h, strokes)

    def test_scaled_coordinates_do_not_lose_binary64_residuals(self):
        rows = [[(i - 120.5) * 1500 / 521, math.pi, 10*i, 380, -24, 63] for i in range(241)]
        data = c.encode_points(rows)
        raw = base64.b64decode(data)
        self.assertEqual(raw[:2], bytes([0xC3, 3]))
        self.assertEqual(c.decode_points(data, len(rows)), rows)
        for malformed in (raw[:1], raw[:16], bytes([0xC3, 4]),
                          raw[:2] + struct.pack("<dd", math.nan, 1.0) + raw[18:],
                          raw[:2] + struct.pack("<dd", 1.0, -1.0) + raw[18:]):
            with self.assertRaises(ValueError):
                c.decode_points(base64.b64encode(malformed).decode("ascii"), len(rows))

    def test_cli_isolated_western_edition(self):
        raw = subprocess.check_output([
            sys.executable, "-IS", str(SCRIPTS / "tactile_paint.py"),
            "--format", "chronicle", "--edition", "9999", "--id", "vermeer-milkmaid-1658",
        ])
        h, strokes, _ = c.deserialize(raw)
        self.assertEqual((h["track"], h["edition"]), ("western", 9999))
        self.assertEqual([*dict.fromkeys(s["stage"] for s in strokes)], list(c.STAGES[:-1]))
        self.assertTrue(all(s["origin"] == "simulated_study" for s in strokes))
        self.assertEqual(strokes[13]["pigment"]["ratio"], 720)
        self.assertEqual(c.serialize(h, strokes), raw)
        self.assertRaises(ValueError, c.serialize, h, strokes[:-1])
        strokes[2]["stage"] = "human_marks"
        self.assertRaises(ValueError, c.serialize, h, strokes)


if __name__ == "__main__":
    unittest.main()
