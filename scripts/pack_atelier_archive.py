#!/usr/bin/env python3
"""Portable .atelier notebooks. A strict, deterministic ZIP profile of BagIt and RO-Crate.
No file is uploaded or extracted by default. See docs/archives.md for the on-disk contract.
"""
from __future__ import annotations

import argparse
import hashlib
import io
import json
import re
import struct
import sys
import tempfile
import zipfile
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "skills/atelier/scripts"))
import chronicle  # noqa: E402

LIMIT = 64 * 1024 * 1024
FILE_LIMIT = chronicle.MAX_BYTES
MAX_DAYS = 32
METADATA = "ro-crate-metadata.json"
BAGIT = b"BagIt-Version: 1.0\nTag-File-Character-Encoding: UTF-8\n"
TYPES = {
    "chronicle.jsonl": "application/x-ndjson", "surface.json": "application/json",
    "still.png": "image/png", "still.jpg": "image/jpeg", "film.webm": "video/webm",
    "film.mp4": "video/mp4", "note.txt": "text/plain",
}
TAG_FILES = {"bagit.txt", METADATA, "bag-info.txt", "manifest-sha256.txt", "tagmanifest-sha256.txt"}
TIMESTAMP = re.compile(r"[1-9]\d{3}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?(?:Z|[+-](?:0\d|1\d|2[0-3]):[0-5]\d)", re.ASCII)


def require(ok, detail):
    if not ok:
        raise ValueError("Invalid Atelier archive: " + detail)


def timestamp(s):
    require(isinstance(s, str) and TIMESTAMP.fullmatch(s) and not s.endswith("-00:00"), "explicit time with zone")
    return datetime.fromisoformat(s.replace("Z", "+00:00"))


def canonical(value):
    return json.dumps(value, separators=(",", ":"), ensure_ascii=False, allow_nan=False).encode()


def digest(data):
    return hashlib.sha256(data).hexdigest()


def check_surface(data, root):
    require(len(data) <= 8192, "surface size")
    value = json.loads(data)
    require(isinstance(value, dict) and isinstance(value.get("events"), list), "surface structure")
    events, duration = [], value.get("duration_ms")
    require(type(duration) is int and 0 < duration <= 60000 and len(value["events"]) <= 128, "surface budget")
    prev = -1
    for row in value["events"]:
        require(isinstance(row, dict), "surface event")
        at = row.get("at_ms")
        require(type(at) is int and prev < at < duration and at % 64 == 0 and row.get("kind") in ("dry", "blot"),
                "surface event clock")
        events.append(dict(kind=row["kind"], at_ms=at))
        prev = at
    base = dict(schema="atelier.surface/v1", root=root, duration_ms=duration, events=events)
    require(canonical({**base, "sha256": digest(canonical(base))}) + b"\n" == data, "paper events or source root")


def check_files(files):
    require("chronicle.jsonl" in files and files.keys() <= TYPES.keys(), "unexpected attachment")
    require(all(isinstance(v, bytes) and 0 < len(v) <= FILE_LIMIT for v in files.values()), "file size")
    header, _, root = chronicle.deserialize(files["chronicle.jsonl"])
    if "surface.json" in files:
        require(header["track"] != "studio", "wet field on hand marks")
        check_surface(files["surface.json"], root)
    # Optional assets are opaque and never rendered on import. Check the
    # declared type. This is not a media decoder or a metadata scrubber.
    for name, magic in (("still.png", b"\x89PNG\r\n\x1a\n"), ("still.jpg", b"\xff\xd8\xff"),
                        ("film.webm", b"\x1aE\xdf\xa3")):
        if name in files:
            require(files[name].startswith(magic), name)
    if "film.mp4" in files:
        require(files["film.mp4"][4:8] == b"ftyp", "film.mp4")
    if "note.txt" in files:
        require("\0" not in files["note.txt"].decode(), "plain text note")


def ref(identifier):
    return {"@id": identifier}


def tags(sessions):
    """Only the explicit date of the last session labels this private edition."""
    require(1 <= len(sessions) <= MAX_DAYS, "session count")
    graph = [
        {"@id": METADATA, "@type": "CreativeWork", "conformsTo": ref("https://w3id.org/ro/crate/1.2"),
         "about": ref("./")},
        {"@id": "./", "@type": "Dataset", "name": "Atelier notebook",
         "description": "Separate working sessions with original stroke times.",
         "license": ref("#rights"), "hasPart": [], "mentions": []},
        {"@id": "#rights", "@type": "CreativeWork", "name": "Private copy. No new licence is granted."},
        {"@id": "#atelier", "@type": "SoftwareApplication", "name": "Atelier"},
    ]
    payload, prior = {}, None
    for i, (start, end, files) in enumerate(sessions, 1):
        a, b = timestamp(start), timestamp(end)
        require(a <= b and (prior is None or prior <= a), "overlapping or reversed clock")
        prior = b
        check_files(files)
        action_id = f"#session-{i:03d}"
        action = {"@id": action_id, "@type": "CreateAction", "name": f"Session {i}",
                  "startTime": start, "endTime": end, "instrument": ref("#atelier"), "result": []}
        graph.append(action)
        graph[1]["mentions"].append(ref(action_id))
        for name in sorted(files):
            path = f"data/{i:03d}/{name}"
            payload[path] = files[name]
            graph[1]["hasPart"].append(ref(path))
            action["result"].append(ref(path))
            graph.append({"@id": path, "@type": "File", "encodingFormat": TYPES[name],
                          "contentSize": str(len(files[name]))})
    date = sessions[-1][1][:10]
    graph[1]["datePublished"] = date
    total = sum(map(len, payload.values()))
    require(total < LIMIT, "total payload")

    def manifest(entries):
        return "".join(f"{digest(entries[name])}  {name}\n" for name in sorted(entries)).encode()

    tag = {
        "bagit.txt": BAGIT, METADATA: canonical({"@context": "https://w3id.org/ro/crate/1.2/context",
                                                "@graph": graph}) + b"\n",
        "bag-info.txt": f"Bagging-Date: {date}\nPayload-Oxum: {total}.{len(payload)}\n".encode(),
        "manifest-sha256.txt": manifest(payload),
    }
    tag["tagmanifest-sha256.txt"] = manifest(tag)
    return {**tag, **payload}


def pack(sessions):
    entries = tags(sessions)
    stream = io.BytesIO()
    with zipfile.ZipFile(stream, "w", allowZip64=False) as z:
        for name in sorted(entries):
            info = zipfile.ZipInfo(name, (1980, 1, 1, 0, 0, 0))
            info.create_system = 3
            info.external_attr = 0o100644 << 16
            z.writestr(info, entries[name])
    require(stream.tell() <= LIMIT, "archive size")
    return stream.getvalue()


def members(data):
    """Bound the central directory before zipfile allocates a list of entries."""
    require(22 <= len(data) <= LIMIT and data[-22:-18] == b"PK\x05\x06", "length or footer")
    disk, start_disk, local, count, size, offset, comment = struct.unpack_from("<HHHHIIH", data, len(data)-18)
    require(not (disk or start_disk or comment) and 6 <= count == local <= MAX_DAYS*len(TYPES)+len(TAG_FILES)
            and size <= count*128 and offset + size == len(data)-22, "central directory")
    result = {}
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        require(len(z.infolist()) == count, "file count")
        for info in z.infolist():
            name = info.filename
            require(info.orig_filename == name and name not in result and
                    (name in TAG_FILES or (re.fullmatch(r"data/[0-9]{3}/[a-z]+\.[a-z0-9]+", name)
                                            and name.split("/")[-1] in TYPES)), "duplicate or unsafe path")
            require(info.compress_type == zipfile.ZIP_STORED and not info.flag_bits
                    and info.external_attr == 0o100644 << 16 and info.compress_size == info.file_size <= FILE_LIMIT
                    and not info.extra and not info.comment, "unsupported ZIP entry")
            result[name] = z.read(info)
    return result


def verify(data, expected=None):
    if expected is not None:
        require(digest(data) == expected, "external digest")
    entries = members(data)
    require(TAG_FILES <= entries.keys() and len(entries[METADATA]) <= 256 * 1024, "missing or oversized tag")
    meta = json.loads(entries[METADATA])
    require(isinstance(meta, dict) and isinstance(meta.get("@graph"), list), "RO-Crate graph")
    sessions = []
    for node in meta["@graph"]:
        require(isinstance(node, dict), "graph entry")
        if node.get("@type") == "CreateAction":
            prefix = f"data/{len(sessions)+1:03d}/"
            files = {k[len(prefix):]: v for k, v in entries.items() if k.startswith(prefix)}
            sessions.append((node.get("startTime"), node.get("endTime"), files))
    # Rebuild both complete manifests and all graph links from only the
    # claimed sessions and payloads. Reject extra files, local/central name
    # disagreement, comments, alternative encodings and appended data.
    require(pack(sessions) == data, "manifest, payload coverage, metadata or noncanonical ZIP")
    return sessions


def read(path, limit=FILE_LIMIT):
    require(path.is_file() and path.stat().st_size <= limit, "expected a bounded local file")
    with path.open("rb") as fp:
        result = fp.read(limit+1)
    require(len(result) <= limit, "file grew during read")
    return result


def from_args(args):
    require(len(args.session) <= MAX_DAYS, "too many sessions")
    sessions = []
    remaining = LIMIT
    for start, end, path in args.session:
        data = read(Path(path), min(remaining, FILE_LIMIT))
        remaining -= len(data)
        sessions.append((start, end, {"chronicle.jsonl": data}))
    names = {Path(k).suffix: k for k in TYPES if k != "chronicle.jsonl"}
    names[".jpeg"] = "still.jpg"
    for day, filename in args.attach:
        i, path = int(day) - 1, Path(filename)
        name = names.get(path.suffix.lower())
        require(0 <= i < len(sessions) and name and name not in sessions[i][2], "attachment number or type")
        data = read(path, min(remaining, FILE_LIMIT))
        remaining -= len(data)
        sessions[i][2][name] = data
    return sessions


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    build = commands.add_parser("pack")
    build.add_argument("file", type=Path)
    build.add_argument("--session", action="append", nargs=3, required=True, metavar=("START", "END", "LOG"))
    build.add_argument("--attach", action="append", nargs=2, default=[], metavar=("NUMBER", "FILE"),
                       help="1-based session number and local surface JSON, still, film or private TXT. Includes all metadata.")
    check = commands.add_parser("verify")
    check.add_argument("file", type=Path)
    check.add_argument("--sha256", help="digest retained separately")
    check.add_argument("--extract", type=Path, help="new directory, after full verification")
    args = parser.parse_args()
    try:
        if args.command == "pack":
            sessions = from_args(args)
            data = pack(sessions)
            with args.file.open("xb") as fp:
                fp.write(data)
        else:
            data = read(args.file, LIMIT)
            sessions = verify(data, args.sha256)
            if args.extract:
                require(not args.extract.exists() and not args.extract.is_symlink(), "destination already exists")
                with tempfile.TemporaryDirectory(dir=args.extract.parent) as folder:
                    base = Path(folder) / "notebook"
                    for name, content in tags(sessions).items():
                        path = base / name
                        path.parent.mkdir(parents=True, exist_ok=True)
                        path.write_bytes(content)
                    base.rename(args.extract)
        print(f"OK  {len(sessions)} sessions  {len(data)} bytes  SHA-256  {digest(data)}")
    except (ValueError, KeyError, TypeError, OSError, RecursionError, zipfile.BadZipFile, struct.error) as exc:
        parser.error(str(exc))


if __name__ == "__main__":
    main()
