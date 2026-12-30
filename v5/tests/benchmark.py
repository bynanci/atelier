"""Compare complete CLI invocations after `npm run build`.

    python3 v5/tests/benchmark.py --v4-root ../atelier --v4-root ../atelier-perf
    python3 v5/tests/benchmark.py --only description --query-rounds 48 --previous-v5 /tmp/older-kit

Each process starts fresh. One untimed pass warms filesystem caches and checks
all output bytes. Frame writes count towards elapsed time. Reading back outputs,
comparing them and cleaning up temporary directories happen outside the timer.
"""

import argparse
import platform
import subprocess
import sys
from pathlib import Path
from statistics import median
from tempfile import TemporaryDirectory
from time import perf_counter_ns

ROOT = Path(__file__).resolve().parents[2]
SCRIPTS = Path("skills/atelier/scripts")
QUERIES = {
    "lookup": ["--id", "kim-jeong-hui-sehando-1844", "--format", "css"],
    "bilingual": ["--emotion", "solitude_distance", "--limit", "2", "--lang", "both"],
    "description": ["--describe", "媽媽的聲音是一顆紅色方塊。", "--format", "json"],
}
FRAMES = ["--id", "fan-kuan-travelers-1000", "--export-frames", "frames"]


def invoke(command, args):
    with TemporaryDirectory(prefix="atelier-bench-") as cwd:
        start = perf_counter_ns()
        result = subprocess.run([*command, *args], cwd=cwd, stdin=subprocess.DEVNULL, capture_output=True)
        elapsed = (perf_counter_ns() - start) / 1_000_000
        if result.returncode:
            raise SystemExit(f"{result.args} failed ({result.returncode})\n{result.stderr.decode(errors='replace')}")
        output = {"stdout": result.stdout, "stderr": result.stderr}
        for path in Path(cwd).rglob("*"):
            if path.is_file():
                output[str(path.relative_to(cwd))] = path.read_bytes()
        frames = Path(cwd, "frames")
        if not result.stdout or (args == FRAMES and (
            not (frames / "frames.json").is_file() or len(list(frames.glob("*.png"))) != 19
        )):
            raise SystemExit(f"Incomplete output from {result.args}")
        return elapsed, output


def benchmark(name, commands, args, rounds):
    print(f"\n{name} {' '.join(args)} ({rounds} rounds)", flush=True)
    durations = {label: [] for label in commands}
    labels = list(commands)
    # Preflight v5 first. Rotate every other round to balance first, middle
    # and last positions when comparing three or more versions.
    reference = None
    for index in range(-1, rounds):
        shift = max(index, 0) // 2 % len(labels) if len(labels) > 2 else 0
        order = labels[shift:] + labels[:shift]
        for label in order if index % 2 == 0 else reversed(order):
            elapsed, output = invoke(commands[label], args)
            if reference is None:
                reference = output
            if output != reference:
                changed = sorted(k for k in output.keys() | reference.keys() if output.get(k) != reference.get(k))
                raise SystemExit(f"Byte mismatch for {label} against v5 preflight in {', '.join(changed)}")
            if index >= 0:
                durations[label].append(elapsed)
    print(f"Matched {sum(map(len, reference.values())):,} bytes per invocation including stdout and stderr")
    for label, samples in durations.items():
        change = median(durations["v5"]) / median(samples) - 1
        faster = sum(new < old for new, old in zip(durations["v5"], samples))
        comparison = "" if label == "v5" else f"  v5 change {change:+.2%} (faster in {faster}/{rounds} rounds)"
        print(f"  {label} median {median(samples):.2f} ms  range {min(samples):.2f}–{max(samples):.2f} ms{comparison}")


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--v4-root", type=Path, action="append", help="v4 checkout, repeatable (default: this repo)")
    parser.add_argument("--previous-v5", type=Path, help="optional extracted older v5 toolkit for direct comparison")
    parser.add_argument("--only", choices=["queries", "frames", "description"], help="run only one group (default: both)")
    parser.add_argument("--rounds", type=int, default=4, help="timed frame exports per CLI (default: 4)")
    parser.add_argument("--query-rounds", type=int, default=12, help="timed runs per query and CLI (default: 12)")
    options = parser.parse_args()
    if min(options.rounds, options.query_rounds) < 3:
        parser.error("Use at least three rounds for each workload")
    roots = [root.resolve() for root in options.v4_root or [ROOT]]
    node = subprocess.check_output(["node", "--version"], text=True).strip()
    print(f"{platform.system()} {platform.machine()}  Python {platform.python_version()} -B  Node {node}")
    workloads = {} if options.only == "frames" else QUERIES.copy()
    if options.only == "description":
        workloads = {"description": QUERIES["description"]}
    if options.only in (None, "frames"):
        workloads["frames"] = FRAMES
    for label, args in workloads.items():
        script = "tactile_paint" if label == "frames" else "query_canon"
        commands = {str(root): [sys.executable, "-B", root / SCRIPTS / f"{script}.py"] for root in roots}
        if options.previous_v5:
            commands["previous-v5"] = ["node", options.previous_v5.resolve() / SCRIPTS / f"{script}.mjs"]
        commands["v5"] = ["node", ROOT / "dist/v5" / SCRIPTS / f"{script}.mjs"]
        for command in commands.values():
            if not command[-1].is_file():
                parser.error(f"Missing {command[-1]}. Check --v4-root and build v5 first.")
        benchmark(label, commands, args, options.rounds if label == "frames" else options.query_rounds)


if __name__ == "__main__":
    main()
