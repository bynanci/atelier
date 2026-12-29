"""Cross-runtime round trips for private notebooks, including hostile ZIP inputs."""
import io
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
import zipfile

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import pack_atelier_archive as a  # noqa: E402
from test_chronicle import hand_log  # noqa: E402


def days():
    log = a.chronicle.serialize(*hand_log())
    return [
        ("2026-12-28T11:00:00+08:00", "2026-12-28T11:23:00+08:00", {"chronicle.jsonl": log}),
        ("2026-12-29T01:00:00Z", "2026-12-29T01:25:00Z",
         {"chronicle.jsonl": log, "note.txt": "墨還沒有乾。".encode()}),
    ]


def zip_bytes(files):
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w") as z:
        for path, body in sorted(files.items()):
            entry = zipfile.ZipInfo(path)
            entry.external_attr = 0o100644 << 16
            z.writestr(entry, body)
    return out.getvalue()


class TestNotebook(unittest.TestCase):
    def test_every_bit_and_manifest(self):
        book = days()
        data = a.pack(book)
        self.assertEqual(data, a.pack(book))
        self.assertEqual(a.verify(data, a.digest(data)), book)
        with self.assertRaises(ValueError):
            a.verify(data, "a"*64)
        entries = a.members(data)
        self.assertEqual(len(entries), 8)
        for key in ["manifest-sha256.txt", "tagmanifest-sha256.txt"]:
            names = set()
            for line in entries[key].decode().splitlines():
                digest, name = line.split("  ")
                self.assertEqual(a.digest(entries[name]), digest)
                names.add(name)
            self.assertEqual(names, a.TAG_FILES-{key} if key.startswith("tag") else entries.keys()-a.TAG_FILES)
        graph = json.loads(entries[a.METADATA])["@graph"]
        self.assertEqual([(node["startTime"], node["endTime"]) for node in graph if node["@type"] == "CreateAction"],
                         [(start, end) for start, end, _ in book])

    def test_fail_closed_and_no_overwrite(self):
        entries = a.members(a.pack(days()))
        self.assertEqual(zip_bytes(entries), a.pack(days()))
        for key in entries:
            with self.subTest(key=key), self.assertRaises(ValueError):
                a.verify(zip_bytes({k: v for k, v in entries.items() if k != key}))
        for name in ["../data/file", "/tmp/here", "data/003/note.txt", "data/001/unused", "data/002/note.txt"]:
            with self.subTest(name=name), self.assertRaises(ValueError):
                a.verify(zip_bytes({**entries, name: b"changed"}))
        entry = zipfile.ZipInfo("data/002/note.txt")
        entry.external_attr = 0o120777 << 16
        out = io.BytesIO()
        with zipfile.ZipFile(out, "w") as z:
            z.writestr(entry, "../secret")
            for key in a.TAG_FILES:
                z.writestr(key, b"x")
        with self.assertRaises(ValueError):
            a.verify(out.getvalue())
        bad = a.pack(days()).replace(b"data/002/chronicle.jsonl", b"data/001/chronicle.jsonl")
        with self.assertRaises(ValueError):
            a.verify(bad)
        for alt in ["2026-12-30T00:00:00Z", "2026-02-30T10:40:00Z", "2026-01-02", "2026-01-02T19:01:00-00:00"]:
            with self.assertRaises(ValueError):
                a.pack([(alt, *days()[0][1:])])
        with self.assertRaises(ValueError):
            a.pack(list(reversed(days())))
        with self.assertRaises(ValueError):
            a.pack([(days()[0][0], days()[0][1], {**days()[0][2], "surface.json": b"{}"})])
        with tempfile.TemporaryDirectory() as tmp:
            dest = Path(tmp) / "notebook.atelier"
            dest.write_bytes(a.pack(days()))
            run = subprocess.run([sys.executable, "-IS", a.__file__, "verify", dest, "--extract", tmp], capture_output=True)
            self.assertNotEqual(run.returncode, 0)
            self.assertEqual(list(Path(tmp).iterdir()), [dest])

    @unittest.skipUnless(shutil.which("node"), "requires Node.js")
    def test_node_round_trip_and_bad_packet(self):
        data = a.pack(days())
        script = """
          const assert=require("node:assert/strict"), A=require("./gallery/archive");
          (async()=>{
            const bytes=require("fs").readFileSync(0);
            const s=await A.verify(bytes);
            const out=new Uint8Array(await (await A.pack(s)).arrayBuffer());
            await assert.rejects(A.verify(bytes.subarray(1)));
            const corrupt=bytes.slice();corrupt[300]^=1;
            await assert.rejects(A.verify(corrupt));
            assert.throws(()=>A.timestamp("2026-02-31T00:00:00Z"));
            process.stdout.write(out);
          })();
        """
        rebuilt = subprocess.check_output(["node", "-e", script], cwd=ROOT, input=data)
        self.assertEqual(data, rebuilt)
        self.assertEqual(days(), a.verify(rebuilt))
