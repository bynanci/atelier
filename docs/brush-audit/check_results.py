"""Check completeness and recompute descriptive statistics. No browser or external packages."""

import argparse
import csv
import json
from pathlib import Path
from statistics import median

HERE = Path(__file__).resolve().parent
DOUBLED = {"fan-kuan-travelers-1000", "ma-yuan-angler-1195", "xu-wei-miscellaneous-flowers-1575"}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def read_csv(path):
    with path.open(encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


def total(rows, field):
    return sum(int(r[field]) for r in rows)


def gestures(rows, ids):
    expected = {(i, s) for i in ids for s in (1, 2, 4)}
    found = {(r["work"], int(r["stage"])) for r in rows}
    require(len(rows) == len(found) and found == expected, "Missing, duplicate or unknown stroke")
    for r in rows:
        require(0 <= int(r["contact_in_ms"]) < int(r["contact_out_ms"]) <=
                int(r["end_ms"]) - int(r["start_ms"]), "Unexpected contact range")
        for fps in (30, 60):
            require(0 <= int(r[f"rgb16_{fps}"]) <= int(r[f"rgb8_{fps}"]) <=
                    int(r[f"rgb4_{fps}"]) <= int(r[f"n_{fps}"]), "Inconsistent threshold counts")
    for s in ("1", "2", "4"):
        group = [r for r in rows if r["stage"] == s]
        print(f"Stage {s}: intro/outro under 6 pixels",
              *(sum(int(r[k]) < 6 for r in group) for k in ("intro8", "outro8")),
              " | adjacent speed ratio >= 2", total(group, "jump2"), "/", total(group, "adjacent"))
        for fps in (30, 60):
            print(f"  {fps} fps:", {k: total(group, f"{k}_{fps}")
                  for k in ("n", "rgb4", "rgb8", "rgb16", "raw8", "unchanged")})
    mains = [r for r in rows if r["stage"] == "2"]
    print("Main medians:", {k: round(median(float(r[k]) for r in mains), 5) for k in
          ("duration_ms", "contact_in_ms", "relative_speed", "interval_ms", "dwell_ms", "interval_px")})
    print("Main entry / exit relative to peak:",
          *(f"{median(int(r[k]) / int(r['p_peak']) for r in mains):.1%}" for k in ("p_first", "p_last")))
    for raw in (True, False):
        group = [r for r in mains if (r["medium"] == "raw_xuan_ink") == raw]
        print("  raw_xuan_ink" if raw else "  other media", "exit >= half peak:",
              sum(2 * int(r["p_last"]) >= int(r["p_peak"]) for r in group), "/", len(group))


def films(rows, ids, strokes):
    expected = {(i, fps, codec, s) for fps, works in ((30, ids), (60, DOUBLED))
                for i in works for codec in ("h264", "vp9") for s in range(5)}
    found = {(r["work"], int(r["fps"]), r["codec"], int(r["stage"])) for r in rows}
    require(len(rows) == len(found) and found == expected, "Expected 102 exports with five stages each")
    counts = {(r["work"], r["stage"], str(f)): r[f"n_{f}"] for r in strokes for f in (30, 60)}
    for r in rows:
        k = r["work"], r["stage"], r["fps"]
        if k in counts:
            require(counts[k] == r["intervals"], f"Different frame grid at {k}")
        n, src, dst, new = (int(r[k]) for k in ("intervals", "source_still", "decoded_still", "newly_still"))
        require(0 <= src <= n and 0 <= new <= dst <= n and 0 <= dst - new <= src and
                new <= n - src and 0 <= int(r["longest_run"]) <= dst and
                0 <= int(r["rest_changed"]) <= int(r["rest_intervals"]), "Inconsistent film counts")
    for c in ("h264", "vp9"):
        movies = [r for r in rows if r["fps"] == "30" and r["codec"] == c]
        print(f"{c} 30 fps: changed during wait", total(movies, "rest_changed"),
              "/", total(movies, "rest_intervals"), "bytes",
              total((r for r in movies if r["stage"] == "0"), "file_bytes"))
        for s in ("1", "2", "4"):
            group = [r for r in movies if r["stage"] == s]
            print(f"  {s} source / decoded / newly still:",
                  *(total(group, k) for k in ("source_still", "decoded_still", "newly_still")))
    print("Largest timestamp error (ms):", max(float(r["max_pts_error_ms"]) for r in rows))


def routes(folder):
    for engine in ("chromium", "firefox", "webkit"):
        r = json.loads((folder / f"{engine}.json").read_text(encoding="utf-8"))
        c = r["contexts"]
        require(r["engine"] == engine and all(c[k]["draw"] for k in ("file", "loopback", "http", "https")),
                f"Missing drawing control for {engine}")
        for mode in ("studio", "collection"):
            hand = c["hand"][mode]
            require(hand["differentFiles"] and hand["differentRibbons"] and hand["exact"] and
                    len(hand["timing"]) == 8 and all(eq for _, eq in hand["timing"]), "Unexpected hand control")
        print(engine, r["version"], "JSONL save/open:", {k: (c[k]["save"] is True and c[k]["open"] is True)
              for k in ("file", "loopback", "https", "http")})
        if engine == "chromium":
            drafts = r["drafts"]
            require(len(drafts) == len({d["draft"] for d in drafts}) == 3 and
                    all(len(d["excerpts"]) == len(d["proof"]) == 3 and
                        d["proof"][-1] == d["draft"] for d in drafts) and
                    drafts[1]["excerpts"][1] == "不要補完" and drafts[1]["proof"][0] == drafts[1]["proof"][1] and
                    len(r["times"]) == 7 and all(len(d["replay"]) == 7 for d in drafts) and
                    len({tuple(d["replay"]) for d in drafts}) == len({d["jsonl"] for d in drafts}) == 1,
                    "Unexpected draft, replay or file equality")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", nargs="?", type=Path, default=HERE)
    folder = parser.parse_args().folder
    prompts = (HERE / "phrases.txt").read_text(encoding="utf-8").splitlines()
    language = read_csv(folder / "language.csv")
    require(len(set(prompts)) == len(prompts) == 28 and [r["text"] for r in language] == prompts,
            "Expected the 28 original controls in order")
    for r in language:
        require(all(len(r[k].split()) == int(r["stamps"]) for k in ("lengths", "widths", "stamp_ids")),
                f"Inconsistent stamp counts for {r['text']}")
    canon = json.loads((HERE / "../../skills/atelier/references/canon.json").read_text(encoding="utf-8"))
    ids = {w["id"] for w in canon}
    require(len(ids) == len(canon) == 48, "Expected the v3.0.0 canon")
    strokes = read_csv(folder / "strokes.csv")
    gestures(strokes, ids)
    films(read_csv(folder / "video.csv"), ids, strokes)
    routes(folder / "routes")
    print("OK: 48 works, 144 strokes, 28 phrases, 102 movies, 3 engines. No preference scores.")


if __name__ == "__main__":
    main()
