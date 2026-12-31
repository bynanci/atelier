"""Exercise the offline evidence tools with inert bytes, never scored as films."""
import base64
from contextlib import redirect_stdout
import csv
import hashlib
import io
import json
from pathlib import Path
import shutil
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import ink_replay
import verify_ink_runs as runs


class OfflineEvidenceTest(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        self.first, self.second = root / "one", root / "two"
        self.reference = root / "tables"
        self.reference.mkdir()
        # Only the temporary copy has mock digests. Keep the actual column
        # names, filenames and template to catch drift in the published study.
        page = (runs.REFERENCE / "lens.html").read_text(encoding="utf-8")
        for folder, (table, _) in runs.RUNS.items():
            target = self.first / folder
            target.mkdir(parents=True)
            with (runs.REFERENCE / (table + ".csv")).open(encoding="utf-8", newline="") as src:
                rows = list(csv.DictReader(src))
            data = io.StringIO()
            writer = csv.DictWriter(data, fieldnames=list(rows[0]), lineterminator="\n")
            writer.writeheader()
            for i, row in enumerate(rows):
                stub = row["sha256"].encode("ascii")
                (target / runs.filename(row, i)).write_bytes(stub)
                row["sha256"] = hashlib.sha256(stub).hexdigest()
                row["file_bytes"] = len(stub)
                page = page.replace(stub.decode("ascii"), row["sha256"])
                writer.writerow(row)
            for path in (self.reference / (table + ".csv"), target / "video.csv"):
                path.write_bytes(data.getvalue().encode("utf-8"))
        (self.reference / "lens.html").write_text(page, encoding="utf-8")
        shutil.copytree(self.first, self.second)
        for module in (runs, ink_replay):
            patcher = patch.object(module, "REFERENCE", self.reference)
            patcher.start()
            self.addCleanup(patcher.stop)

    def test_checks_files_not_just_tables(self):
        # Synthetic bytes exercise only the verifier, never report a film run.
        with redirect_stdout(io.StringIO()):
            runs.verify([self.first, self.second])
        with self.assertRaisesRegex(ValueError, "Repeated input"):
            runs.verify([self.first, self.first / "auto" / ".."])
        movie = next((self.second / "auto").glob("*.mp4"))
        movie.write_bytes(b"!" + movie.read_bytes()[1:])
        with self.assertRaisesRegex(ValueError, "byte mismatch"):
            runs.verify([self.second])
        movie.unlink()
        with self.assertRaisesRegex(ValueError, "Missing or extra"):
            runs.verify([self.second])
        (movie.parent / "video.csv").write_bytes(b"")
        with self.assertRaisesRegex(ValueError, "differs"):
            runs.verify([self.second])

    def test_offline_page_pins_code_and_inputs(self):
        page = ink_replay.render(self.first)
        self.assertEqual(page, ink_replay.render(self.second))
        self.assertIn(b"media-src blob:", page)
        self.assertNotIn(b"unsafe-inline", page)
        policy = page.split(b"Content-Security-Policy")[1].split(b">")[0]
        for tag in (b"style", b"script"):
            bodies = page.split(b"<" + tag + b">")[1:]
            self.assertEqual(len(bodies), 2)
            for body in bodies:
                digest = hashlib.sha256(body.split(b"</" + tag + b">")[0]).digest()
                self.assertIn(b"'sha256-" + base64.b64encode(digest) + b"'", policy)
        payload = page.split(b'id="sources" type="application/json">')[1].split(b"</script>")[0]
        clips = json.loads(payload)["clips"]
        self.assertEqual(len(clips), 4)
        for clip in clips:
            data = base64.b64decode(clip["data"], validate=True)
            self.assertEqual(hashlib.sha256(data).hexdigest(), clip["sha256"])
        movie = next((self.first / "auto").glob("ma-yuan-*-60-1x.mp4"))
        movie.write_bytes(b"!" + movie.read_bytes()[1:])
        with self.assertRaisesRegex(ValueError, "Unverified"):
            ink_replay.render(self.first)


if __name__ == "__main__":
    unittest.main()
