#!/usr/bin/env python3
"""Offline two-observer brush trials. No model judging, names or remote services."""
from __future__ import annotations

import argparse
import hashlib
import json
import math
import random
import re
from pathlib import Path
from statistics import mean

ROOT = Path(__file__).resolve().parents[1]
STUDY = ROOT / "evals/brush-trial"
DESIGN = json.loads((STUDY / "design.json").read_text(encoding="utf-8"))
GROUPS = ("educator", "general")
ARMS = ("press", "phrase", "cue")
SCRIPTS = ("canon-data", "resonances", "material-data", "materials", "gesture", "meaning", "reading", "study-data",
           "pigment", "brush", "chronicle", "motion", "ink", "replay", "touch", "paint")
BOOTSTRAPS = 5000


def version():
    # Tie a response to the actual local stimuli, not only to the public plan.
    sha = hashlib.sha256()
    for path in [STUDY / "design.json", STUDY / "review.html.in",
                 *(ROOT / f"gallery/{name}.js" for name in SCRIPTS)]:
        sha.update(hashlib.sha256(path.read_bytes()).digest())
    return sha.hexdigest()


def packet(group, observer):
    if group not in GROUPS or observer not in (1, 2):
        raise ValueError("Use two independent observers per group")
    rng = random.Random(DESIGN["seed"] + GROUPS.index(group))
    block = []
    for arm in ARMS:
        size = len(DESIGN["cues" if arm == "cue" else "works"])
        flags = [False, True] * (size // 2)
        rng.shuffle(flags)
        for i, flag in enumerate(flags):
            block.append({"arm": arm, "item": i, "left": flag if observer == 1 else not flag})
    # Separate shuffled rounds. Never repeat a work at the block boundary.
    rounds = []
    for swapped in (False, True):
        deck = [{**row, "left": row["left"] != swapped} for row in block]
        rng.shuffle(deck)
        if swapped and deck[0]["item"] == rounds[-1][-1]["item"]:
            deck.reverse()
            while deck[0]["item"] == rounds[-1][-1]["item"]:
                deck.append(deck.pop(0))
        rounds.append(deck)
    return [item for block in rounds for item in block]


def prepare(directory):
    directory.mkdir(parents=True, exist_ok=False)
    template = (STUDY / "review.html.in").read_text(encoding="utf-8")
    scripts = "\n".join((ROOT / f"gallery/{name}.js").read_text(encoding="utf-8") for name in SCRIPTS)
    scripts = re.sub(r"</script", r"<\/script", scripts, flags=re.I)
    release = version()
    for group in GROUPS:
        for observer in range(1, 3):
            data = dict(design=DESIGN, release=release, observer=observer, group=group, deck=packet(group, observer))
            payload = json.dumps(data, ensure_ascii=False).replace("<", r"\u003c")
            doc = template.replace("/*PACKET*/", "const setup=" + payload + ";").replace("/*RENDERER*/", scripts)
            (directory / f"{group}-{observer}.html").write_text(doc, encoding="utf-8")
    print(f"4 independent offline forms · {release}")


def validate(response, release):
    expected = {"schema", "release", "group", "observer", "rows"}
    if (not isinstance(response, dict) or set(response) != expected or response["schema"] != DESIGN["schema"]
            or response["release"] != release or type(response["observer"]) is not int):
        raise ValueError("Unknown response, extra metadata or different stimuli")
    deck = packet(response["group"], response["observer"])
    rows = response["rows"]
    if not isinstance(rows, list) or len(rows) != len(deck):
        raise ValueError("Incomplete session")
    result = {}
    for i, (trial, row) in enumerate(zip(deck, rows, strict=True)):
        cue = trial["arm"] == "cue"
        if (not isinstance(row, dict) or set(row) != ({"answer", "unclear", "seen"} if cue else {"answer", "unclear"})
                or row["answer"] not in ("A", "B") or type(row["unclear"]) is not bool):
            raise ValueError("Missing choice, extraneous data or invalid flag")
        item = trial["item"]
        key = (trial["arm"], item, trial["left"])
        value = {"selected": (row["answer"] == "A") == trial["left"], "unclear": row["unclear"],
                 "first": i < len(deck)//2}
        if cue:
            fields = {"count", "heavy", "stop"}
            seen = row["seen"]
            if (not isinstance(seen, dict) or set(seen) != fields
                    or any(type(v) is not int or v not in range(4) for v in seen.values())):
                raise ValueError("Unrecognized cue observation")
            # The viewer always reports what was visible in A before choosing.
            expected_a = DESIGN["cues"][item if trial["left"] else item ^ 1]
            value.update({k: seen[k] == expected_a[k] for k in fields})
        result[key] = value
    return result


def agreement(pairs):
    n = len(pairs)
    observed = sum(a == b for a, b in pairs) / n
    a_yes, b_yes = (sum(col) / n for col in zip(*pairs, strict=True))
    chance = a_yes*b_yes + (1-a_yes)*(1-b_yes)
    return None if chance == 1 else (observed-chance)/(1-chance)


def summarize(units):
    # Each unit includes both positions, both observers and, for language,
    # both directions of the same wording contrast.
    rows = [v for u in units for v in u["rows"]]
    swapped = [v for u in units for v in u["swapped"]]
    pairs = [pair for u in units for pair in u["pairs"]]
    results = {"detectable": mean(not row["unclear"] for row in rows),
               "target_choice": mean(row["selected"] for row in rows),
               "swap_agreement": mean(swapped), "kappa_first": agreement(pairs)}
    for key in ("count", "heavy", "stop"):
        if key in rows[0]:
            results[key] = mean(row[key] for row in rows)
    return results


def analyze(responses, repeats=BOOTSTRAPS):
    if len(responses) != 2:
        raise ValueError("Exactly two human forms required")
    release = version()
    readers = [validate(r, release) for r in responses]
    if responses[0]["group"] != responses[1]["group"] or responses[0]["observer"] == responses[1]["observer"]:
        raise ValueError("Pair different readers from one group")
    result = {"group": responses[0]["group"], "release": release, "bootstrap": repeats, "arms": {}}
    rng = random.Random(DESIGN["seed"])
    for arm in ARMS:
        cue = arm == "cue"
        n = len(DESIGN["cues"]) // 2 if cue else len(DESIGN["works"])
        units = []
        left_only = right_only = 0
        for j in range(n):
            unit = dict(rows=[], swapped=[], pairs=[])
            for i in ([2*j, 2*j+1] if cue else [j]):
                first = []
                for r in readers:
                    a, b = r[arm, i, True], r[arm, i, False]
                    unit["rows"].extend([a, b])
                    first.append((a if a["first"] else b)["selected"])
                    unit["swapped"].append(a["selected"] == b["selected"])
                    left_only += a["selected"] and not b["selected"]
                    right_only += b["selected"] and not a["selected"]
                unit["pairs"].append(first)
            units.append(unit)
        stats = summarize(units)
        draws = [summarize(rng.choices(units, k=n)) for _ in range(repeats)]
        metrics = {}
        for key, estimate in stats.items():
            values = sorted(d[key] for d in draws if d[key] is not None)
            ci = [values[int(q*(len(values)-1))] for q in (0.025, 0.975)] if values and estimate is not None else None
            denom = sum(len(u[{"kappa_first": "pairs", "swap_agreement": "swapped"}.get(key, "rows")]) for u in units)
            metrics[key] = dict(estimate=estimate, n=denom, ci95=ci, valid_resamples=len(values))
        # Exact two-sided McNemar on discordant order pairs. Descriptive
        # only, because repeated judgements by a reader are correlated.
        m = left_only + right_only
        p = min(1.0, 2*sum(math.comb(m, k) for k in range(min(left_only, right_only)+1)) / 2**m)
        result["arms"][arm] = dict(units=n, metrics=metrics,
                                    position=dict(a_both=left_only, b_both=right_only, p_exact=p))
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--prepare", type=Path, help="new directory for four local HTML files")
    group.add_argument("--analyze", nargs=2, type=Path, metavar=("READER1", "READER2"))
    args = parser.parse_args()
    if args.prepare:
        prepare(args.prepare)
    else:
        report = analyze([json.loads(p.read_text(encoding="utf-8")) for p in args.analyze])
        print(json.dumps(report, ensure_ascii=False, indent=2, allow_nan=False))


if __name__ == "__main__":
    main()
