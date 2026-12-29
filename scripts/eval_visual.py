#!/usr/bin/env python3
"""Offline matched visual experiment. Generation and independent decisions are external steps."""

from __future__ import annotations

import argparse
import hashlib
import json
import random
import secrets
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
VISUAL = ROOT / "evals/visual"
sys.path[:0] = [str(ROOT / "scripts"), str(ROOT / "skills/atelier/scripts")]
import visual_report as plates  # noqa: E402
import visual_metrics as pixels  # noqa: E402
import eval_2afc as blind  # noqa: E402
import tactile_paint as paint  # noqa: E402

ARMS = ("control", "material")
PREFIX = (
    "請獨立創作一張橫幅 4:3 的原創圖像，畫面本身滿版。"
    "只依下列原話與構圖作畫。保留矛盾、指明的顏色、空缺和不規則之處。"
    "不要加字、畫框、署名或額外的象徵物。"
)


def digest(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def read_lines(path: Path) -> list[dict]:
    return [json.loads(s) for s in path.read_text(encoding="utf-8").splitlines() if s.strip()]


def cases() -> list[dict]:
    canon = {r["id"]: r for r in paint.load_canon()}
    rows = read_lines(VISUAL / "cases.jsonl")
    if [r["id"] for r in rows] != [f"v{i:02}" for i in range(1, 13)]:
        raise ValueError("The twelve fixed case IDs must appear once in order")
    for row in rows:
        item = canon[row["work"]]
        row.update(
            group=item["emotion_group"],
            region=item["region"],
            preset=item["physical_medium"]["medium_preset"],
        )
    cells = {(r["emotion_group"], r["region"]) for r in canon.values()}
    if len(cells) != 12 or {(r["group"], r["region"]) for r in rows} != cells:
        raise ValueError("One case per emotion and region required")
    if {r["preset"] for r in rows} != set(paint.VALID_MEDIUM_PRESETS):
        raise ValueError("Missing medium")
    return rows


def tasks() -> list[dict]:
    rows = []
    # Balance order within the two runs without attaching condition labels to prompts.
    first = ["control", "material"] * 6
    random.Random(210).shuffle(first)
    for case, start in zip(cases(), first, strict=True):
        base = f"{PREFIX}\n原話「{case['text']}」\n構圖　{case['composition']}"
        detail = paint.material_brief(case["preset"], "zh", case["work"])
        for arm in sorted(ARMS, key=lambda a: a != start):
            prompt = base if arm == "control" else base + "\n媒材　" + detail
            rows.append(
                {"id": case["id"], "arm": arm, "prompt": prompt, "prompt_sha256": digest(prompt.encode())}
            )
    return rows


# Each attempt is immutable, including unavailable generations. The first successful
# sample fills the slot. For another replicate start a separate run directory.
FAMILIES = (*blind.MODELS, "unknown")
TAGS = {
    "faithful": "Keep the speaker's specific objects, impossible relations, negatives and emphases.",
    "trace": "Keep original supplied handwriting or drawing unchanged. Without an original use n/a.",
    "no_stock": "§3A. Avoid imported stock symbols. Keep one the speaker explicitly names.",
    "physical": "§3E. Look for a plausible ground, pigment, tool movement and selective edges. "
    "Sparse, soft or smooth passages can be intentional.",
}


def write(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(text.encode("utf-8"))


def dump(path: Path, data) -> None:
    write(path, json.dumps(data, ensure_ascii=False, indent=2, allow_nan=False) + "\n")


def frozen() -> str:
    stream = blind.jsonl(tasks())
    if digest(stream.encode()) != (VISUAL / "prompts.sha256").read_text().strip():
        raise ValueError("Prompts changed. Version the experiment before collecting more results.")
    return stream


def prepare(run: Path) -> None:
    stream = frozen()
    if (run / "prompts.jsonl").exists() or (run / "attempts.jsonl").exists():
        raise ValueError("Run already exists. Continue with import, or use a separate run directory.")
    (run / "raw").mkdir(parents=True, exist_ok=True)
    write(run / "prompts.jsonl", stream)
    write(run / "attempts.jsonl", "")


def raw_file(run: Path, row: dict) -> bytes:
    folder = (run / "raw").resolve()
    path = (folder / row["file"]).resolve()
    if path.parent != folder or path.name != row["file"]:
        raise ValueError("Expected a single filename under raw/")
    raw = path.read_bytes()
    if digest(raw) != row["sha256"]:
        raise ValueError(f"{row['id']} {row['arm']} image hash changed")
    return raw


def check_source(row: dict) -> None:
    """Reject aliases and conflicting provenance before either blind step."""
    if row["family"] not in FAMILIES:
        raise ValueError("Unknown source family")
    if not isinstance(row["tool"], str) or not row["tool"].strip():
        raise ValueError("Name the source tool")
    if row["model"] is not None and not isinstance(row["model"], str):
        raise ValueError("Use a model label or null")
    if row["seed"] is not None and type(row["seed"]) is not int:
        raise ValueError("Use an integer seed or null")
    details = " ".join((row["tool"], row["model"] or "")).lower()
    for family, hints in (
        ("gpt", ("openai", "gpt", "image_gen", "dall-e", "dall·e")),
        ("claude", ("claude", "anthropic")),
        ("gemini", ("gemini", "imagen")),
    ):
        if any(h in details for h in hints) and row["family"] not in ("unknown", family):
            raise ValueError("Conflicting model family in generation metadata")
    if any(row[k] != row["family"] for k in ("model_family", "candidate_family") if k in row):
        raise ValueError("Conflicting model family in generation metadata")


def inventory(run: Path, extra: dict | None = None) -> dict:
    if (run / "prompts.jsonl").read_bytes() != frozen().encode():
        raise ValueError("Run does not use the frozen prompts")
    attempts = read_lines(run / "attempts.jsonl")
    if extra:
        attempts.append(extra)
    slots = {
        (t["id"], t["arm"]): {
            "id": t["id"],
            "arm": t["arm"],
            "prompt_sha256": t["prompt_sha256"],
            "status": "pending",
            "attempts": 0,
        }
        for t in tasks()
    }
    hashes, runs, seeds = set(), set(), {}
    for row in attempts:
        key = row["id"], row["arm"]
        old = slots.get(key)
        if not old or row["prompt_sha256"] != old["prompt_sha256"]:
            raise ValueError("Unknown case or changed prompt")
        check_source(row)
        if row["status"] not in ("pending", "ready"):
            raise ValueError("Unknown family or status")
        if old["status"] == "ready":
            raise ValueError("A successful image already occupies this slot")
        if row["status"] == "ready":
            if row is not extra:
                raw_file(run, row)
            if row["sha256"] in hashes:
                raise ValueError("An identical file cannot supply multiple observations")
            hashes.add(row["sha256"])
            runs.add((row["family"], row["tool"], row["model"]))
            if len(runs) > 1 or seeds.setdefault(row["id"], row["seed"]) != row["seed"]:
                raise ValueError(
                    "Match family, tool and model across the run and declared seed within each pair"
                )
        elif not row.get("reason"):
            raise ValueError("A failed attempt needs a reason")
        slots[key] = {**row, "attempts": old["attempts"] + 1}
    return slots


def register(args) -> None:
    task = next(t for t in tasks() if t["id"] == args.id and t["arm"] == args.arm)
    row = {k: task[k] for k in ("id", "arm", "prompt_sha256")}
    row.update(family=args.family, tool=args.tool, model=args.model, seed=args.seed)
    if args.image:
        raw = args.image.read_bytes()
        pixels.decode(raw)
        row.update(status="ready", file=f"{args.id}-{args.arm}-{digest(raw)[:12]}.img", sha256=digest(raw))
    else:
        row.update(status="pending", reason=args.reason.strip())
    inventory(args.run, row)
    if args.image:
        with (args.run / "raw" / row["file"]).open("xb") as out:
            out.write(raw)
    with (args.run / "attempts.jsonl").open("ab") as ledger:
        ledger.write(blind.jsonl([row]).encode())


def ready_pairs(slots):
    for case in cases():
        pair = [slots[case["id"], arm] for arm in ARMS]
        if all(r["status"] == "ready" for r in pair):
            yield case, pair


def measure(run: Path, slots: dict) -> dict:
    records = []
    for case in cases():
        arms = {}
        for arm in ARMS:
            entry = slots[case["id"], arm]
            item = {k: v for k, v in entry.items() if k not in ("id", "file", "arm", "reason")}
            if entry["status"] == "ready":
                size, img = pixels.decode(raw_file(run, entry))
                item.update(
                    source_size=list(size),
                    measured_size=list(img.size),
                    metrics=pixels.measure_rgb(img.tobytes(), *img.size),
                )
            arms[arm] = item
        brief = paint.material_brief(case["preset"], "zh", case["work"])
        records.append({**case, "brief": brief, **arms})
    pairs = [
        (row["control"]["metrics"], row["material"]["metrics"])
        for row in records
        if all("metrics" in row[arm] for arm in ARMS)
    ]
    complete = len(pairs) == len(records)
    return {
        "experiment": "visual-v2.1",
        "prompt_sha256": digest(frozen().encode()),
        "images": sum(row["status"] == "ready" for row in slots.values()),
        "pairs": len(pairs),
        "target_pairs": len(records),
        "direction": "material - control",
        "bootstrap_iterations": pixels.DRAWS if complete else 0,
        "paired": pixels.paired(pairs) if complete else None,
        "tier1_medium": pixels.evaluate_tier1_cases(records),
        "review": {"preference": "pending", "labels": "pending"},
        "cases": records,
    }


def role_check(slots, judge: str) -> list:
    families = {r["family"] for r in slots.values() if r["status"] == "ready"}
    if len(families) != 1:
        raise ValueError("A single source family is required")
    family = families.pop()
    # Unknown generation provenance has the same human-only restriction as editorial text.
    runs = [{"family": "editorial" if family == "unknown" else family, "label": arm} for arm in ARMS]
    blind.validate_roles(runs, judge)
    return runs


def review_bundle(run: Path, slots: dict, out: Path, judge: str) -> None:
    """The judge receives only the two public files, never key.json or the run ledger."""
    runs = role_check(slots, judge)
    if out.exists() and any(out.iterdir()):
        raise ValueError("Use a fresh directory to keep existing ballots valid")
    cards = []
    single = []
    key = {"runs": runs, "judge": judge, "mode": "visual", "pairs": [], "images": {}}
    for case, pair in ready_pairs(slots):
        assets = []
        for row in pair:
            _, image = pixels.decode(raw_file(run, row))
            asset = pixels.data_uri(image)
            token = secrets.token_hex(12)
            key["images"][token] = {k: row[k] for k in ("id", "arm", "family", "sha256", "prompt_sha256")}
            single.append({"id": token, "text": case["text"], "image": asset})
            assets.append(asset)
        cards.append((case["id"], [{"role": "user", "content": case["text"]}], [], "visual", assets))
    if not cards:
        raise ValueError("No complete pairs yet")
    rows = blind.swap_cards(cards, key)
    random.SystemRandom().shuffle(single)
    dump(out / "key.json", key)
    public = out / "review"
    write(public / "review.html", blind.render_html(rows))
    write(public / "pairs.jsonl", blind.jsonl(rows))
    for card in single:
        card.update(criteria=TAGS)
    write(public / "images.jsonl", blind.jsonl(single))
    write(public / "labels.html", blind.render_html(single, template=VISUAL / "labels.html.in"))


def check_key(slots: dict, key: dict) -> None:
    if key["mode"] != "visual" or key["runs"] != role_check(slots, key["judge"]):
        raise ValueError("Visual key source does not match the run")
    ids = {c["id"] for c, _ in ready_pairs(slots)}
    if {p["prompt"] for p in key["pairs"]} != ids or len(key["pairs"]) != len(ids):
        raise ValueError("Pair set changed. Prepare a new blind review.")
    expected = {(eid, a) for eid in ids for a in ARMS}
    for image in key["images"].values():
        k = image["id"], image["arm"]
        if k not in expected or any(image[f] != slots[k][f] for f in ("family", "sha256", "prompt_sha256")):
            raise ValueError("Blind image does not match source")
        expected.remove(k)
    if expected:
        raise ValueError("Missing blind images")


def label_scores(key: dict, labels: list[dict]) -> dict:
    by_case = {}
    seen = set()
    for label in labels:
        if not isinstance(label, dict) or set(label) != {"id", *TAGS}:
            raise ValueError("Each image ballot requires id and four independent labels")
        token = label["id"]
        if token in seen or token not in key["images"]:
            raise ValueError("Duplicate or unknown image ballot")
        seen.add(token)
        if label["trace"] != "n/a":
            raise ValueError("These fictional cases contain no source sketch to assess")
        if any(label[t] not in ("pass", "fail", "skip") for t in TAGS if t != "trace"):
            raise ValueError("Use pass, fail or skip")
        source = key["images"][token]
        row = {t: label[t] for t in TAGS}
        values = [row[t] for t in TAGS if row[t] != "n/a"]
        row["joint"] = "fail" if "fail" in values else "skip" if "skip" in values else "pass"
        by_case.setdefault(source["id"], {})[source["arm"]] = row
    if seen != set(key["images"]):
        raise ValueError("Use skip to record intentional abstentions for any missing image labels")
    stats = {}
    for tag in (*TAGS, "joint"):
        pairs = [
            tuple(case[a][tag] == "pass" for a in ARMS)
            for case in by_case.values()
            if all(case[a][tag] in ("pass", "fail") for a in ARMS)
        ]
        stats[tag] = pixels.mcnemar(pairs)
    return {"by_case": by_case, "mcnemar": stats}


def review_scores(slots: dict, key: dict, ballots: list | None, labels: list | None) -> dict:
    check_key(slots, key)
    result = {"judge": key["judge"], "preference": "pending", "labels": "pending"}
    if ballots is not None:
        result["preference"] = blind.score(key, ballots)
    if labels is not None:
        result["labels"] = label_scores(key, labels)
    # A preference remains a preference. It can never override a fidelity or trace failure.
    return result


def canon_audit() -> dict:
    from itertools import combinations
    from statistics import fmean

    def lum(color):
        components = [int(color[i : i + 2], 16) / 255 for i in (1, 3, 5)]
        return sum(
            w * (c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
            for w, c in zip((0.2126, 0.7152, 0.0722), components)
        )

    records = paint.load_canon()
    maxima = []
    for row in records:
        values = sorted(lum(c["hex"]) for c in row["palette"])
        maxima.append(max((a + 0.05) / (b + 0.05) for b, a in combinations(values, 2)))
    return {
        "works": len(records),
        "aa": sum(v >= 4.5 for v in maxima),
        "aaa": sum(v >= 7 for v in maxima),
        "mean_best": fmean(maxima),
        "min_best": min(maxima),
        "max_best": max(maxima),
    }


def history(path: Path) -> dict:
    """Recheck the known attachment offline. No script execution, URLs or original file export."""
    import base64
    import re

    source = json.loads((VISUAL / "history.json").read_text(encoding="utf-8"))
    content = path.read_bytes()
    if digest(content) != source["sha256"]:
        raise ValueError("Historical report checksum mismatch. Do not mix research cohorts.")
    document = content.decode()
    points = re.findall(r"M=([0-9.]+), Tex=([0-9.]+)", document)
    jpegs = re.findall(r"data:image/jpeg;base64,([0-9a-zA-Z+/=]+)", document)
    indices = source["thumbnail_point_indices"]
    if len(points) != source["n"] or len(jpegs) != len(indices):
        raise ValueError("Unexpected number of scatter points or thumbnails")
    details = []
    for index, jpeg in zip(indices, jpegs, strict=True):
        raw = base64.b64decode(jpeg, validate=True)
        size, img = pixels.decode(raw)
        m, tex = map(float, points[index])
        details.append(
            {
                "point_index": index,
                "reported": {"colorfulness": m, "texture": tex},
                "size": size,
                "sha256": digest(raw),
                "measured": pixels.measure_rgb(img.tobytes(), *img.size),
            }
        )
    historical_tests = {}
    for field in ("physical", "joint"):
        a, b = source["pre"], source["post"]
        historical_tests[field] = pixels.fisher_exact(
            (a[field], a["n"] - a[field]), (b[field], b["n"] - b[field])
        )
    return {
        "source": source,
        "fisher": historical_tests,
        "rounded_scatter": [{"colorfulness": float(m), "texture": float(t)} for m, t in points],
        "thumbnails": details,
        "originals_available": 0,
    }


def canvas_study(folder: Path) -> tuple[dict, dict]:
    """Renderer controls cannot be imported into the model experiment."""
    data = json.loads((folder / "canvas.json").read_text(encoding="utf-8"))
    if data["source"] != "Canvas2D" or data["edition"] != 0:
        raise ValueError("Expected the offline renderer, edition zero")
    expected = {(case["id"], arm): case["preset"] for case in cases() for arm in ARMS}
    assets = {}
    for row in data["rows"]:
        case, arm = row["id"], row["arm"]
        filename = f"{case}-{arm}.png"
        if row["file"] != filename or expected.pop((case, arm), None) != row["preset"]:
            raise ValueError("Unexpected or repeated renderer case")
        raw = (folder / filename).read_bytes()
        if digest(raw) != row["sha256"]:
            raise ValueError("Renderer file changed")
        size, img = pixels.decode(raw)
        if size != (1000, 1080):
            raise ValueError("Expected renderer export at 1000 × 1080")
        row["metrics"] = pixels.measure_rgb(img.tobytes(), *img.size)
        assets[f"{case}-{arm}"] = pixels.data_uri(img, lossless=False)
    if expected:
        raise ValueError("Missing renderer controls")
    return data, assets


def make_plates(
    run: Path, slots: dict, report: dict, out: Path, attachment: Path | None, canvas: Path | None
):
    """Write the view separately from results so no image enters the machine-readable release record."""
    assets = {}
    for (eid, arm), row in slots.items():
        if row["status"] == "ready":
            _, img = pixels.decode(raw_file(run, row))
            assets[f"{eid}-{arm}"] = pixels.data_uri(img, lossless=False)
    historic = history(attachment) if attachment else None
    controls = None
    if canvas:
        controls, frames = canvas_study(canvas)
        dump(out / "canvas-results.json", controls)
        controls = {**controls, "plates": frames}
    if historic:
        dump(out / "history-results.json", historic)
    write(out / "study.html", plates.render(report, assets, history=historic, canvas=controls))


def markdown(report: dict) -> str:
    lines = [
        "# 讓畫面忠於說話的人 · Atelier v2.1",
        "",
        f"新生成 {report['images']}/24 張，完整配對 {report['pairs']}/12 組。",
        "每題保留同一段原話和構圖，只增減基底、顏料與膠結物、工具運動、邊緣虛實的描述。未配對的圖保留在清單中。",
        "差值為媒材版減對照版。數值僅描述畫面。顏色、留白或紋理都無單一通過線。",
        "",
    ]
    if report["paired"]:
        lines += ["| 指標 | 平均差 | 95% CI | 非零對數 | 雙尾 p | Holm p |", "|---|---:|---:|---:|---:|---:|"]
        for key, name in pixels.METRICS.items():
            s = report["paired"][key]
            lo, hi = s["bootstrap_95"]
            lines.append(
                f"| {name} | {s['mean_delta']:+.3f} | [{lo:+.3f}, {hi:+.3f}] | "
                f"{s['nonzero']} | {s['p']:.5f} | {s['holm_p']:.5f} |"
            )
        lines += [
            "",
            "每題一對，共 5,000 次配對重抽樣。精確 Wilcoxon 符號秩檢定排除零差值，同秩取平均，"
            "五項檢定採 Holm 校正。這批觀察無法證明普遍成效或作者偏好。",
            "",
        ]
    else:
        lines += ["推論統計 pending，待 12 組配齊。", ""]
    lines += [
        "## 逐題量測",
        "",
        "| 題目 | 條件 | 殘差 | M | 高飽和 % | Ma % | 硬邊 % |",
        "|---|---|---:|---:|---:|---:|---:|",
    ]
    for row in report["cases"]:
        for arm in ARMS:
            m = row[arm].get("metrics")
            values = [f"{m[k]:.3f}" if m else "pending" for k in pixels.METRICS]
            lines.append(f"| {row['id']} | {arm} | " + " | ".join(values) + " |")
    if report.get("tier1_medium"):
        t1 = report["tier1_medium"]
        lines += ["", "## 分媒材 Tier-I 條件化檢查", ""]
        if t1["status"] == "complete":
            mc = t1["mcnemar"]
            lines.append(
                f"完成 {t1['evaluated_pairs']}/{t1['target_pairs']} 組配對："
                f"對照符合 {t1['control_pass']}、媒材符合 {t1['material_pass']}，"
                f"雙尾 McNemar p = {mc['p']:.5f}。"
            )
        else:
            lines.append(f"分媒材 Tier-I 檢查 pending（已量測 {t1['evaluated_pairs']}/{t1['target_pairs']} 組）。")
    lines += ["", "## 獨立評閱", ""]
    review = report["review"]
    if review["preference"] == "pending":
        lines.append("換位盲評 pending。")
    else:
        result = review["preference"]
        outcomes = result["outcomes"]
        lines.append(
            f"評閱來源 {review['judge']}。換位一致 {result['stable']}/{result['prompts']}，"
            f"對照 {outcomes['first']}、媒材 {outcomes['second']}、平手 {outcomes['tie']}。"
            f"換位不一致 {outcomes['disagreement']}，略過 {outcomes['skipped']}。"
        )
    if review["labels"] == "pending":
        lines.append("逐張原話、§3A 與 §3E 標記 pending。")
    else:
        for tag, result in review["labels"]["mcnemar"].items():
            if result["n"]:
                lines.append(
                    f"- {tag} · {result['n']} 對，對照符合 {result['control']}，"
                    f"媒材符合 {result['material']}，雙尾 McNemar p = {result['p']:.5f}。"
                )
    lines += [
        "",
        "本批為虛構文字題，沒有原始手稿，原筆跡保留不適用。偏好無法取代忠實度標記。",
        "歷史報告、縮圖複測和離線畫室輸出均另列。",
        "",
    ]
    return "\n".join(lines)


def self_test() -> None:
    assert len(frozen().splitlines()) == 24
    flat = pixels.measure_rgb(bytes([255, 0, 0]) * 64, 8, 8)
    assert flat["texture"] < 1e-10 and flat["ma_pct"] == 100 and flat["hard_pct"] == 0
    assert flat["colorfulness"] > 25 and flat["saturation_pct"] == 100
    rng = random.Random(151)
    noise = pixels.measure_rgb(bytes(v for _ in range(256) for v in [rng.randrange(256)] * 3), 16, 16)
    assert noise["colorfulness"] == 0 and noise["texture"] > 5
    # Medium-conditioned Tier-I checks: all 9 presets covered; soft veiled/fresco media pass low-texture quiet washes
    # while high-grain media require micro-surface texture and reject flat smooth renders.
    assert set(pixels.TIER1_MEDIUM_BANDS) == set(paint.VALID_MEDIUM_PRESETS)
    soft_wash = {"texture": 0.15, "colorfulness": 8.0, "saturation_pct": 4.0, "ma_pct": 72.0, "hard_pct": 2.5}
    raw_ink = {"texture": 2.4, "colorfulness": 6.0, "saturation_pct": 3.0, "ma_pct": 48.0, "hard_pct": 6.0}
    neon_hard = {"texture": 0.2, "colorfulness": 60.0, "saturation_pct": 55.0, "ma_pct": 12.0, "hard_pct": 25.0}
    assert pixels.evaluate_tier1_medium(soft_wash, "sized_silk_ink")["passed"]
    assert pixels.evaluate_tier1_medium(soft_wash, "buon_fresco_plaster")["passed"]
    assert not pixels.evaluate_tier1_medium(neon_hard, "sized_silk_ink")["passed"]
    assert not pixels.evaluate_tier1_medium(soft_wash, "raw_xuan_ink")["passed"]
    assert pixels.evaluate_tier1_medium(raw_ink, "raw_xuan_ink")["passed"]
    assert pixels.evaluate_tier1_medium(raw_ink, "woodblock_bokashi")["passed"]
    pending_tier1 = pixels.evaluate_tier1_cases([{"id": "v01", "preset": "sized_silk_ink", "control": {}, "material": {}}])
    assert pending_tier1["status"] == "pending" and pending_tier1["mcnemar"] is None
    assert pixels.signed_rank([1, 2, 3])["p"] == 0.25
    assert pixels.signed_rank([0, 1, -1]) == {"p": 1, "w": 1.5, "nonzero": 2}
    assert pixels.mcnemar([(False, True)] * 6)["p"] == 0.03125
    assert pixels.holm({"a": 0.01, "b": 0.011, "c": 0.3}) == {"a": 0.03, "b": 0.03, "c": 0.3}
    trial = pixels.paired([(flat, noise)] * 12)
    assert trial["texture"]["holm_p"] == 5 / 2048
    assert trial["colorfulness"]["mean_delta"] < 0
    assert canon_audit()["aa"] == 43 and canon_audit()["aaa"] == 35
    for family in FAMILIES:
        slots = {1: {"family": family, "status": "ready"}}
        role_check(slots, "human")
        try:
            role_check(slots, family if family != "unknown" else "gemini")
        except ValueError:
            pass
        else:
            raise AssertionError("Same-family or unverified model review allowed")
    print(
        "OK: 12 frozen pairs, 6 × 2 cells, 9 media (medium-conditioned Tier-I), 5 descriptors, "
        "5,000 paired draws, exact Wilcoxon/McNemar, Holm and reviewer guards."
    )


def main() -> None:
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--self-test", action="store_true")
    commands = cli.add_subparsers(dest="command")
    for command in ("prepare", "import", "measure", "blind", "score", "history"):
        cmd = commands.add_parser(command)
        if command != "history":
            cmd.add_argument("--run", type=Path, required=True)
        if command == "import":
            cmd.add_argument("--id", choices=[c["id"] for c in cases()], required=True)
            cmd.add_argument("--arm", choices=ARMS, required=True)
            cmd.add_argument("--family", choices=FAMILIES, required=True)
            cmd.add_argument("--tool", required=True)
            cmd.add_argument("--model")
            cmd.add_argument("--seed", type=int)
            source = cmd.add_mutually_exclusive_group(required=True)
            source.add_argument("--image", type=Path)
            source.add_argument("--reason")
        if command in ("blind", "score", "history"):
            cmd.add_argument("--out", type=Path, required=True)
        if command in ("measure", "score"):
            cmd.add_argument(
                "--html", action="store_true", help="Also build private study.html with image previews."
            )
            cmd.add_argument(
                "--attachment", type=Path, help="Optional original research HTML to check separately."
            )
            cmd.add_argument(
                "--canvas", type=Path, help="Optional controls from tests/browser_materials.py --out."
            )
        if command == "history":
            cmd.add_argument("--attachment", type=Path, required=True)
        if command == "blind":
            cmd.add_argument("--judge", choices=blind.REVIEWERS, required=True)
        if command == "score":
            cmd.add_argument("--key", type=Path, required=True)
            cmd.add_argument("--ballots", type=Path)
            cmd.add_argument("--labels", type=Path)
    args = cli.parse_args()
    try:
        if args.self_test:
            if args.command:
                cli.error("--self-test cannot be combined with a command")
            self_test()
        elif args.command == "prepare":
            prepare(args.run)
        elif args.command == "import":
            register(args)
        elif args.command == "history":
            dump(args.out, history(args.attachment))
        elif args.command == "blind":
            review_bundle(args.run, inventory(args.run), args.out, args.judge)
        elif args.command in ("measure", "score"):
            slots = inventory(args.run)
            out = args.run if args.command == "measure" else args.out
            review = None
            if args.command == "score":
                if not (args.ballots or args.labels):
                    cli.error("Supply --ballots and/or --labels")
                review = review_scores(
                    slots,
                    json.loads(args.key.read_text(encoding="utf-8")),
                    read_lines(args.ballots) if args.ballots else None,
                    read_lines(args.labels) if args.labels else None,
                )
            report = measure(args.run, slots)
            if review:
                report["review"] = review
            report["canon"] = canon_audit()
            dump(out / "results.json", report)
            write(out / "REPORT.md", markdown(report))
            if args.html or args.attachment or args.canvas:
                make_plates(args.run, slots, report, out, args.attachment, args.canvas)
            print(f"{report['images']}/24 images, {report['pairs']}/12 pairs in {out}")
        else:
            cli.error("Choose an operation or --self-test")
    except (ValueError, OSError, KeyError, TypeError, IndexError) as exc:
        cli.error(str(exc))


if __name__ == "__main__":
    main()
