"""Reproduce SHA-256 parity and timings from a trusted checkout. No private inputs."""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import platform
import statistics
import struct
import subprocess
import sys
import tempfile
import time
import zlib
from pathlib import Path
from unittest.mock import patch

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
SIZE = 640 * 288


def digest(data):
    return hashlib.sha256(data).hexdigest()


def measure(fn):
    start = time.perf_counter_ns()
    result = fn()
    return (time.perf_counter_ns() - start) / 1e6, result


def worker(native, all_works):
    # A fresh interpreter per variant prevents cache and module contamination.
    root = Path.cwd()
    os.environ["ATELIER_ROOT"] = str(root)
    sys.path[:0] = [str(root / p) for p in ("skills/atelier/scripts", "mcp")]
    import atelier_mcp as mcp
    import chronicle
    import chronicle_frames as cf
    import tactile_paint as tp

    for module in (mcp, chronicle, cf, tp):
        if not Path(module.__file__).resolve().is_relative_to(root):
            raise RuntimeError(f"{module.__name__} came from outside the selected checkout")

    def replay(header, strokes):
        return [digest(data) for _, data in cf.frames(header, strokes, 1)]

    works = tp.load_canon()
    if len(works) != 48:
        raise ValueError("Expected the 48 public studies")
    if all_works:
        observations = []
        for work in works:
            packet = tp.study_packet(work, include_motion=True)
            h, s = chronicle.study(work, packet)
            observations.append(dict(id=work["id"], packet=digest(json.dumps(packet, sort_keys=True).encode()),
                                     log=digest(chronicle.serialize(h, s)), frames=replay(h, s)))
        observed = sorted(observations, key=lambda row: row["id"])
        print(json.dumps({"works": len(observed), "frames": sum(len(r["frames"]) for r in observed),
                          "sha256": digest(json.dumps(observed, sort_keys=True).encode())}))
        return

    work = works[0]
    packet_ms, packet = measure(lambda: tp.study_packet(work))
    h, s = chronicle.study(work, packet)
    cold, first = measure(lambda: mcp._app_work(work))
    warm, second = measure(lambda: mcp._app_work(work))
    if first != second or first["study"] != packet:
        raise ValueError("MCP content changed")

    def run():
        if not native:
            return replay(h, s)
        with subprocess.Popen([native], stdin=subprocess.PIPE, stdout=subprocess.PIPE) as process:
            def texture(p, base):
                if tuple(p["size"]) != (640, 288) or len(base) != SIZE:
                    raise ValueError("Only public 640 × 288 study planes are valid")
                process.stdin.write(struct.pack("<IBBB", p["seed"], p["dry"], p["smudge"], p["rough"]))
                process.stdin.write(base)
                process.stdin.flush()
                result = process.stdout.read(SIZE)
                if len(result) != SIZE:
                    raise ValueError("Incomplete Rust output")
                return bytearray(result)

            # Scoped only to this isolated experiment. The shipped exporter has no plugin hook.
            with patch.object(tp, "texture_mask", texture):
                frames = replay(h, s)
            process.stdin.close()
            if process.stdout.read() or process.wait() != 0:
                raise ValueError("Invalid helper response")
            return frames

    total, frames = measure(run)
    result = {"replay": total, "packet": packet_ms, "mcp_cold": cold, "mcp_repeat": warm}
    print(json.dumps({"ms": result, "sha256": digest(json.dumps([first, frames], sort_keys=True).encode())}))


def sample(root, native=None):
    cmd = [sys.executable, "-IS", str(HERE / "replay.py"), "--sample"]
    if native:
        cmd.extend(["--native", str(native)])
    return json.loads(subprocess.check_output(cmd, cwd=root, timeout=180))


def build(folder, wasm=False):
    path = folder / ("texture.wasm" if wasm else "texture")
    args = ["--target", "wasm32-unknown-unknown", "--crate-type", "cdylib"] if wasm else []
    subprocess.run(["rustc", "--edition=2021", "-C", "opt-level=3", "-C", "panic=abort", "-C", "lto=fat",
                    "-C", "codegen-units=1", "-C", "strip=symbols", *args, "texture.rs", "-o", path],
                   cwd=HERE, check=True, timeout=180)
    return path


def masks(binary, wasm, rounds):
    sys.path.insert(0, str(ROOT / "skills/atelier/scripts"))
    import tactile_paint as tp

    # Truncation must fail before any plane is written. Check the boundaries
    # around each ring change, including clipped halos at the paper corners.
    for partial in (b"x", bytes(SIZE + 6)):
        failed = subprocess.run([binary], input=partial, capture_output=True, timeout=10)
        if not failed.returncode or failed.stdout:
            raise ValueError("Rust helper accepted incomplete data")
    probe = bytearray(SIZE)
    for i in (0, 1, 639, 640, 641, 1280, 640 * 42 + 3, SIZE - 640, SIZE - 642, SIZE - 1):
        probe[i] = 111 if i % 2 else 252
    for level in (0, 1, 80, 81, 165, 166, 255):
        p = dict(size=(640, 288), dry=255, smudge=level, rough=255, seed=10_999_999)
        encoded = struct.pack("<IBBB", p["seed"], 255, level, 255) + probe
        if subprocess.check_output([binary], input=encoded, timeout=10) != tp.texture_mask(p, probe):
            raise ValueError(f"Rust edge mismatch at smudge={level}")

    rows = []
    for item in tp.load_canon():
        p = tp.study_packet(item)
        for i, name in enumerate(("broad", "fine")):
            radius = p["radii"][i]
            raw = tp.max_ink_mask(p[name], *p["size"], radius)
            if i == 0:
                tp.max_ink_mask(p["ghost"], *p["size"], max(0.85, radius * 0.5), into=raw)
            rows.append((p, raw))

    data = b"".join(struct.pack("<IBBB", p["seed"], p["dry"], p["smudge"], p["rough"]) + raw for p, raw in rows)

    def rust():
        return subprocess.check_output([binary], input=data, timeout=60)

    def python():
        return b"".join(tp.texture_mask(p, raw) for p, raw in rows)

    stats = json.loads(subprocess.check_output(["node", HERE / "texture.cjs", wasm, str(rounds)], timeout=180))
    for r in range(rounds + 1):
        trials = (rust, python) if r % 2 else (python, rust)
        for trial in trials:
            ms, result = measure(trial)
            if len(result) != 96 * SIZE or digest(result) != stats["sha256"]:
                raise ValueError(f"Mask mismatch for {trial.__name__}")
            if r:
                stats["samples_ms"].setdefault(trial.__name__, []).append(ms)
    stats["median_ms"] = {k: statistics.median(v) for k, v in stats["samples_ms"].items()}
    return stats


def compare(args, tmp):
    variants = {"baseline": (args.baseline.resolve(), None), "candidate": (ROOT, None)}
    result = {"python": platform.python_version(), "system": platform.system(), "arch": platform.machine()}
    if args.rust:
        native, wasm = build(tmp), build(tmp, wasm=True)
        result["rustc"] = subprocess.check_output(["rustc", "-V"], text=True).strip()
        result["bytes"] = {p.name: [p.stat().st_size, len(zlib.compress(p.read_bytes(), 9))] for p in (native, wasm)}
        result["masks"] = masks(native, wasm, args.rounds)
        variants["with_rust_texture"] = (ROOT, native)
    times = {name: {} for name in variants}
    for r in range(args.rounds):
        order = list(variants)
        start = r % len(order)
        for name in order[start:] + order[:start]:
            trial = sample(*variants[name])
            if trial["sha256"] != result.setdefault("sha256", trial["sha256"]):
                raise ValueError(f"Public study or PNG mismatch for {name}")
            for key, ms in trial["ms"].items():
                times[name].setdefault(key, []).append(ms)
    result["samples_ms"] = times
    result["median_ms"] = {name: {k: statistics.median(v) for k, v in row.items()} for name, row in times.items()}
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--baseline", type=Path, help="trusted v4.1.0 source tree")
    parser.add_argument("--rounds", type=int, choices=range(1, 31), default=6)
    parser.add_argument("--rust", action="store_true", help="also build the native and WebAssembly experiments")
    parser.add_argument("--all", action="store_true", help="hash all 48 studies in the working directory")
    parser.add_argument("--sample", action="store_true", help=argparse.SUPPRESS)
    parser.add_argument("--native", type=Path, help=argparse.SUPPRESS)
    args = parser.parse_args()
    if args.sample or args.all:
        worker(args.native, args.all)
    elif args.baseline:
        with tempfile.TemporaryDirectory() as directory:
            print(json.dumps(compare(args, Path(directory)), indent=2))
    else:
        parser.error("supply --baseline PATH or --all")
