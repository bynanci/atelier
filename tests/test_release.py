"""Regression checks for packaging and Registry publication. No network calls."""

from __future__ import annotations

import copy
import csv
import hashlib
import io
import json
import re
import struct
import sys
import unittest
import zipfile
import zlib
from base64 import b64decode, b64encode
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))

import build_release as release  # noqa: E402
import build_studio_demo as demo  # noqa: E402
import verify_publication as publication  # noqa: E402


class Publication(unittest.TestCase):
    def setUp(self):
        self.manifest = json.loads((ROOT / "server.json").read_text(encoding="utf-8"))
        self.version = self.manifest["version"]
        self.file = b"example-mcpb"
        self.manifest["packages"][0]["fileSha256"] = hashlib.sha256(self.file).hexdigest()

    def test_publication_verifies_the_exact_bundle_before_lookup(self):
        with patch.object(publication, "fetch", return_value=b"wrong") as fetch:
            with self.assertRaisesRegex(ValueError, "bundle"):
                publication.verify(self.manifest, self.version, True)
            fetch.assert_called_once_with(self.manifest["packages"][0]["identifier"])

    def test_exact_active_entry(self):
        for case in ("success", "wrong-version", "wrong-digest", "archived", "wrong-name"):
            with self.subTest(case=case):
                server = copy.deepcopy(self.manifest)
                if case == "wrong-version":
                    server["version"] = "0.0.0"
                if case == "wrong-digest":
                    server["packages"][0]["fileSha256"] = "a" * 64
                if case == "wrong-name":
                    server["name"] = "io.github.other/atelier"
                status = "archived" if case == "archived" else "active"
                record = {
                    "server": server,
                    "_meta": {"io.modelcontextprotocol.registry/official": {"status": status}},
                }
                with patch.object(
                    publication, "fetch", side_effect=[self.file, json.dumps(record).encode()]
                ) as fetch:
                    if case == "success":
                        publication.verify(self.manifest, self.version, True)
                    else:
                        with self.assertRaises(ValueError):
                            publication.verify(self.manifest, self.version, True)
                    self.assertTrue(
                        fetch.call_args.args[0].endswith(
                            f"/io.github.bynanci%2Fatelier/versions/{self.version}"
                        )
                    )

    def test_mismatched_checkout_makes_no_requests(self):
        with patch.object(publication, "fetch") as fetch:
            with self.assertRaises(ValueError):
                publication.verify(self.manifest, "0.0.0", False)
            fetch.assert_not_called()

    def test_archive_rebuild_and_structure(self):
        files = {"使用說明.md": b"read me", "atelier.html": b"offline", "examples/shoes.txt": b"example"}
        first = release.package(self.version, files)
        self.assertEqual(first, release.package(self.version, dict(reversed(files.items()))))
        with zipfile.ZipFile(io.BytesIO(first)) as archive:
            for name, data in files.items():
                self.assertEqual(archive.read(f"Atelier-{self.version}/{name}"), data)

    def test_guide_links_resolve_inside_the_kit(self):
        files = {"docs/start.md": b"[here](#here) [info](https://example.org/) [open](../my%20study.html#ink)",
                 "my study.html": b"offline"}
        release.check_guide_links(files)
        del files["my study.html"]
        with self.assertRaisesRegex(ValueError, "docs/start.md"):
            release.check_guide_links(files)

    def test_offline_demo_has_only_public_studies_and_all_checksums(self):
        with zipfile.ZipFile(ROOT / "docs/quiet-studio/atelier-v4-demo.zip") as kit:
            names = sorted(["atelier.html", "meaning-trial.html", "pressure.html", "lens.html",
                            "spacetime-check.html", "two-days.atelier", "README.txt", "LICENSE", "mediabunny.LICENSE"])
            self.assertEqual(kit.namelist(), sorted([*names, "SHA256SUMS.txt"]))
            checks = "".join(f"{hashlib.sha256(kit.read(n)).hexdigest()}  {n}\n" for n in names)
            self.assertEqual(kit.read("SHA256SUMS.txt").decode(), checks)
            self.assertEqual(kit.read("pressure.html"), demo.pressure())
            self.assertEqual(kit.read("meaning-trial.html"), demo.meaning_trial())
            self.assertEqual(kit.read("README.txt").count(b"meaning-trial.html"), 2)
            self.assertNotIn(b"<script src=", kit.read("pressure.html"))
            self.assertEqual(kit.read("lens.html"), (ROOT / "docs/quiet-studio/lens.html").read_bytes())
            book = kit.read("two-days.atelier")
            self.assertEqual(demo.notebook(), book)
            rows = demo.archive.verify(book)
            self.assertEqual(len(rows), 2)
            ids = ("fan-kuan-travelers-1000", "xu-wei-miscellaneous-flowers-1575")
            for (start, _, files), work in zip(rows, ids, strict=True):
                self.assertTrue(start.startswith("2000-04-"))
                self.assertEqual(list(files), ["chronicle.jsonl"])
                header, strokes, _ = demo.chronicle.deserialize(files["chronicle.jsonl"])
                self.assertEqual(header["work"], work)
                self.assertEqual({s["origin"] for s in strokes}, {"simulated_study"})

    def test_meaning_trial_inlines_only_pinned_assets(self):
        page = demo.meaning_trial().decode()
        self.assertNotRegex(page, r'<(?:link|script\b[^>]*\bsrc=)')
        policy = page.split('http-equiv="Content-Security-Policy" content="', 1)[1].split('"', 1)[0]
        self.assertIn("default-src 'none'", policy)
        self.assertIn("connect-src 'none'", policy)
        self.assertIn("form-action 'none'", policy)
        for tag, count in (("script", 12), ("style", 1)):
            blocks = re.findall(f"<{tag}>(.*?)</{tag}>", page, re.S)
            self.assertEqual(len(blocks), count)
            hashes = ["'sha256-" + b64encode(hashlib.sha256(b.encode()).digest()).decode() + "'" for b in blocks]
            self.assertEqual(policy.split(f"{tag}-src ", 1)[1].split(";")[0].split(), hashes)
        self.assertLess(page.index('id="prepare"'), page.index("<script>"))

    def test_lens_matches_the_captured_movie_results(self):
        folder = ROOT / "docs/quiet-studio"
        html = (folder / "lens.html").read_text(encoding="utf-8")
        data = json.loads(html.split('<script type="application/json" id="study">')[1].split("</script>")[0])
        with (folder / "video-v3.1.csv").open(encoding="utf-8") as f:
            records = [r for r in csv.DictReader(f) if
                       (r["work"], r["fps"], r["scale"]) == ("ma-yuan-angler-1195", "60", "1")]
        self.assertEqual({r["container"] for r in records}, {"mp4", "webm"})
        for row in records:
            for key, value in data["scores"][row["container"]].items():
                self.assertEqual(str(value), row[key])
        steps = data["steps"]
        self.assertEqual([r["i"] for r in steps], list(range(75, 88)))
        self.assertEqual(round(len(steps)*1000/data["fps"], 2), data["scores"]["mp4"]["longest_ms"])
        for row in steps:
            for fmt in ("png", "mp4", "webm"):
                a, b = (b64decode(s, validate=True) for s in row[fmt])
                self.assertEqual((len(a), len(b)), (29**2, 29**2))
                if fmt == "png":
                    self.assertNotEqual(a, b)
                if fmt == "mp4":
                    self.assertEqual(a, b)

    def test_verified_compression_preserves_scanlines_and_ancillary_chunks(self):
        from compact_png import checked_stream, compact

        def chunk(tag, payload):
            body = tag + payload
            return struct.pack(">I", len(payload)) + body + struct.pack(">I", zlib.crc32(body))

        size = (96, 64)
        head = (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">2I5B", *size, 8, 6, 0, 0, 0))
                + chunk(b"sRGB", b"\0"))
        tail = chunk(b"IEND", b"")
        rows = b"".join(bytes([y % 5]) + bytes(range(128)) * 3 for y in range(size[1]))
        compressed = zlib.compress(rows, 0)
        left, right = chunk(b"IDAT", compressed[:100]), chunk(b"IDAT", compressed[100:])
        raw = head + left + right + tail
        out = compact(raw, size)
        self.assertLess(len(out), len(raw))
        self.assertTrue(out.startswith(head) and out.endswith(tail))
        self.assertEqual(checked_stream(out, size)[2], rows)
        self.assertEqual(compact(out, size), out)
        for stream in (compressed[:-1], compressed + b"extra", zlib.compress(rows[:-1]),
                       zlib.compress(b"\5" + rows[1:]), zlib.compress(rows * 10), b"invalid"):
            with self.assertRaises(ValueError):
                compact(head + chunk(b"IDAT", stream) + tail, size)
        with self.assertRaises(ValueError):
            compact(head + left + chunk(b"gAMA", b"\0" * 4) + right + tail, size)

        for kind, payload in ((b"sRGB", bytes(1)), (b"gAMA", struct.pack(">I", 45455)),
                              (b"cHRM", struct.pack(">8I", 31270, 32900, 64000, 33000, 30000, 60000, 15000, 6000)),
                              (b"pHYs", struct.pack(">IIB", 3780, 3780, 1))):
            part = chunk(kind, payload)
            start = head[:33]
            self.assertEqual(checked_stream(start + part + left + right + tail, size)[2], rows)
            for invalid in (part + part + left + right, left + right + part,
                            chunk(kind, payload[:-1]) + left + right, chunk(kind, payload + b"x") + left + right):
                with self.subTest(kind=kind), self.assertRaises(ValueError):
                    compact(start + invalid + tail, size)
        for kind, payload in ((b"sRGB", bytes([4])), (b"gAMA", bytes(4)), (b"pHYs", bytes(8) + b"\2")):
            with self.assertRaises(ValueError):
                compact(head[:33] + chunk(kind, payload) + left + right + tail, size)

    def test_damaged_or_tagged_png_rejected(self):
        image = (ROOT / "skills/atelier/assets/seal.png").read_bytes()
        # Only test dimensions and the chunk-level integrity gate here.
        with self.assertRaisesRegex(ValueError, "1500"):
            release.verify_png(image)
        image = image[:16] + struct.pack(">II", 1500, 1620) + image[24:]
        with self.assertRaisesRegex(ValueError, "Damaged"):
            release.verify_png(image)
        image = image[:29] + struct.pack(">I", zlib.crc32(image[12:29])) + image[33:]
        chunk = b"tEXtDescription\0private"
        tagged = (
            image[:33]
            + struct.pack(">I", len(chunk) - 4)
            + chunk
            + struct.pack(">I", zlib.crc32(chunk))
            + image[33:]
        )
        for invalid in (tagged, image[:-4], image + b"trailing"):
            with self.assertRaises(ValueError):
                release.verify_png(invalid)
