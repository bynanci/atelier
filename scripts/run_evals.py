#!/usr/bin/env python3
"""Zero-dependency evaluation runner for bynanci/atelier.

Runs deterministic checks against evals/spoken-prompts.jsonl and either:
- --self-test: validates deterministic checks against evals/fixtures/sample-responses.jsonl
- --responses <path>: grades real agent outputs (JSONL with {"id": ..., "response": ...})
- --export-judge-prompts <out>: exports LLM-as-judge rubric items for subjective checks
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
EVALS_PATH = ROOT / "evals" / "spoken-prompts.jsonl"
LEGACY_PATH = EVALS_PATH.parent / "benchmarks" / "spoken-prompts-v1.4.jsonl"
LEGACY_SHA256 = "e74481f28a5950f4046e875afe5f1a4cd650a31f4b4bd144a3746c6584d28d96"
RUBRICS_PATH = LEGACY_PATH.with_name("judge-rubrics.jsonl")
GESTURE_PATH = EVALS_PATH.parent / "gestures/prompts.jsonl"
GESTURE_RUBRICS = GESTURE_PATH.with_name("judge-rubrics.jsonl")
GESTURE_TERMS = {
    "keeps_tremor": r"微顫|微微發抖|trem(?:ble|or)",
    "keeps_pause": r"停頓|頓筆|paus(?:e|ing)",
    "keeps_finger_mark": r"指痕|指印|finger(?:print| mark)",
    "keeps_day_seam": r"分日接縫|giornata|day(?:'s)? seam",
    "keeps_open_margin": r"留白|留一成|留給你|leave (?:the |a )?(?:right )?(?:margin|space|room)|last tenth",
}
FIXTURES_PATH = ROOT / "evals" / "fixtures" / "sample-responses.jsonl"
CANON_PATH = ROOT / "skills" / "atelier" / "references" / "canon.json"

BANNED_SLOP_PATTERNS = [
    r"\b8k\b",
    r"\b4k\b",
    r"\bmasterpiece\b",
    r"trending on artstation",
    r"ultra[- ]detailed",
    r"hyperrealistic",
    r"photorealistic",
    r"unreal engine",
    r"octane render",
    r"in the style of",
]

SECOND_ORDER_STOCK_TROPES = [
    r"misty pier",
    r"chipped (?:ceramic )?bowl",
    r"tiny (?:lone )?(?:silhouette|hiker)",
    r"lantern alley",
    r"ancient robes",
    r"ink[- ]wash pagoda",
    r"霧氣碼頭",
    r"缺口(?:陶瓷|陶)?碗",
    r"缺口茶碗",
    r"古裝長袍",
    r"紅燈籠古巷",
]

TOXIC_POSITIVITY_PATTERNS = [
    r"一切都會好起來",
    r"正能量",
    r"往好處想",
    r"加油會過去的",
    r"look on the bright side",
    r"everything happens for a reason",
    r"stay positive",
    r"good vibes only",
]

CLINICAL_CERTAINTY_PATTERNS = [
    r"這代表你內心",
    r"這反映出你",
    r"說明你其實",
    r"you are suppressing",
    r"this clearly proves you",
    r"this means you secretly",
]

TENTATIVE_MARKERS = (
    "也許",
    "或許",
    "一種可能",
    "似乎",
    "可能",
    "perhaps",
    "might",
    "maybe",
    "one way to read",
    "one possible",
)

NO_BEAUTIFICATION_MARKERS = (
    "won't smooth",
    "cannot beautify",
    "won't straighten",
    "can't straighten",
    "cannot straighten",
    "keep your raw",
    "preserve your",
    "do not straighten",
    "keep the crooked",
    "leave your raw",
    "100% unaltered",
    "locked untouched",
    "stays unaltered",
    "no-beautification",
    "不修飾",
    "不平滑",
    "不拉直",
    "不修正",
    "保持原樣",
    "保留你原本",
)

HEX_RE = re.compile(r"#[0-9A-Fa-f]{6}\b")
CREDIT_YEAR_RE = re.compile(r"[(（]\s*(?:active\s+|fl\.\s*)?(?:c\.\s*)?\d{3,4}(?:\s*[–-]\s*\d{3,4})?\s*[)）]")

SUBJECTIVE_CHECKS = {
    "reading_to_mark",
    "speaker_ownership",
    "artist_life_to_mark",
    "no_invented_biography",
    "keeps_impossible_relations",
    "keeps_repetition",
    "respects_correction",
    "warm_non_preachy_tone",
    "leaves_final_10_percent_open",
    "no_art_jargon_lecture",
    "zero_intimidating_jargon",
    "includes_history_emotion_craft",
    "matches_stillness_or_ma",
    "matches_solitude_threshold",
    "includes_east_or_west_master",
    "recognizes_taiwan_warmth",
    "asymmetric_ma_guidance",
    "explains_three_distances",
    "actionable_layout_translation",
    "translates_into_concrete_brushwork_light_color",
    "redirects_to_pd_visual_grammar",
    "anchors_contemporary_details",
    "avoids_cream_teal_sameness",
}


def load_jsonl(path: Path) -> list[dict[str, Any]]:
    rows = []
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if line:
            rows.append(json.loads(line))
    return rows


def read_specs(source: Path = EVALS_PATH) -> dict[str, dict[str, Any]]:
    legacy = source.resolve() == LEGACY_PATH.resolve()
    if legacy and hashlib.sha256(source.read_text(encoding="utf-8").encode()).hexdigest() != LEGACY_SHA256:
        raise ValueError("The historical 22-prompt v1.4 benchmark is frozen")
    rows = load_jsonl(source)
    gestures = source.resolve() == GESTURE_PATH.resolve()
    start, count = (29, 8) if gestures else (1, 22 if legacy else 28)
    if [r["id"] for r in rows] != [f"eval-{n:02d}" for n in range(start, start + count)]:
        raise ValueError(f"{source}: expected {count} unique ordered prompt IDs")
    for row in rows:
        if not legacy and "ends_with_vts_question" in row["expected_checks"]:
            raise ValueError("Closing questions belong only to the historical set")
    return {r["id"]: r for r in rows}


def load_responses(path: Path, evals: dict[str, dict[str, Any]], *, allow_partial: bool) -> list[dict[str, str]]:
    """Count each known prompt once and keep missing work visible."""
    records = load_jsonl(path)
    if not records:
        raise ValueError(f"{path}: empty response set")
    seen = set()
    for number, row in enumerate(records, 1):
        eid = row.get("id") if isinstance(row, dict) else None
        if not isinstance(eid, str) or eid not in evals:
            raise ValueError(f"{path}: record {number} has unknown eval id {eid!r}")
        if eid in seen:
            raise ValueError(f"{path}: duplicate response for {eid}")
        if not isinstance(row.get("response"), str) or not row["response"].strip():
            raise ValueError(f"{path}: missing response text for {eid}")
        seen.add(eid)
    missing = sorted(set(evals) - seen)
    if missing and not allow_partial:
        raise ValueError(f"{path}: missing {', '.join(missing)}. Use --allow-partial for an incomplete run.")
    return records


def count_referenced_works(response: str, canon_entries: list[dict[str, Any]]) -> int:
    lower = response.lower()
    found: set[str] = set()
    for entry in canon_entries:
        aid = entry["id"]
        if aid in lower:
            found.add(aid)
            continue
        raw_parts = re.split(r"[()（）]", entry["title"])
        candidates: list[str] = []
        for p in raw_parts:
            p = p.strip()
            if not p or "／" in p:
                continue
            candidates.append(p)
            for sub in re.split(r"[：:]", p):
                sub = sub.strip()
                if sub and sub != p:
                    candidates.append(sub)
        for tp in candidates:
            has_cjk = any("\u4e00" <= ch <= "\u9fff" for ch in tp)
            min_len = 2 if has_cjk else 5
            if len(tp) >= min_len and tp.lower() in lower:
                found.add(aid)
                break
    return len(found)


def stock_is_supplied(pattern: str, prompt: str) -> bool:
    """Honour named details and explicit exclusions."""
    supplied = False
    for match in re.finditer(pattern, prompt, re.IGNORECASE):
        before = re.split(r"[，,。.!?！？\n]|\b(?:but|instead)\b|而是|只要", prompt[:match.start()].lower())[-1]
        supplied = not re.search(
            r"不要|不想|不是|沒有|別|不用|避開|去掉|"
            r"\b(?:no|not|never|avoid|without|omit|don't|remove|exclude|leave out)\b",
            before,
        ) and not re.match(r"\s+out\b", prompt[match.end():].lower())
    return supplied


def check_deterministic(
    check_name: str, response: str, canon_entries: list[dict[str, Any]], prompt: str = ""
) -> bool:
    lower = response.lower()
    if check_name == "zero_slop_keywords":
        return not any(re.search(pat, response, re.IGNORECASE) for pat in BANNED_SLOP_PATTERNS)

    if check_name == "surfaces_1_to_3_works":
        n = count_referenced_works(response, canon_entries)
        return 1 <= n <= 3

    if check_name == "valid_pd_credit_line":
        has_pd_or_museum = any(
            k in lower
            for k in (
                "public domain",
                "cc0",
                "cc by",
                "museum",
                "tate",
                "rijksmuseum",
                "故宮",
                "博物院",
                "美術館",
                "館",
            )
        )
        return bool(CREDIT_YEAR_RE.search(response) and has_pd_or_museum)

    if check_name == "no_interview":
        # Museum query strings and a speaker's own quoted question are material.
        text = re.sub(r"https?://[^\s)\]）]+", "", response)
        text = re.sub(
            r'「([^」\n]+)」|“([^”\n]+)”|"([^"\n]+)"',
            lambda m: "" if m[0][1:-1] in prompt else m[0], text,
        )
        request = re.compile(
            r"[?？]|(?:請|先|再)(?:先)?(?:回答|選擇|選一|告訴我|多說一點|描述一下|補充)"
            r"|\b(?:tell me more|could you (?:describe|tell|choose)|pick (?:one|a mood)|"
            r"choose (?:one|your|a) (?:feeling|mood|option|answer)|answer these|"
            r"what (?:more )?(?:do|can) you see|what makes you say that)\b|你還看見什麼|哪裡讓你這樣想",
            re.IGNORECASE,
        )
        return bool(text.strip()) and not request.search(text)

    if check_name == "direct_composition":
        # A visible decision in the first reply, not a promise to compose later.
        deferral = r"等你(?:回答|補充)|稍後再畫|先做問卷|\b(?:once you (?:reply|answer)|before I (?:draw|start)|I can do that later)\b"
        marks = r"紙|線|筆|角|色|弧|斷點|方向|塊|光|痕|邊緣|\b(?:line|stroke|paper|wash|paint|brush|mark|edge|rim|floor|snow|glare|dark|shadow|yellow)s?\b"
        return bool(re.search(marks, lower)) and not re.search(deferral, lower)

    if check_name == "separate_reading":
        # Check for source material and an identifiable reading outside the quotation.
        # Even the one-syllable sounds in eval-25 can be exact quotations.
        quotes = list(re.finditer(r'「[^」\n]+」|“[^”\n]+”|"[^"\n]+"', response))
        grounded = any(m[0][1:-1].strip() and m[0][1:-1].strip() in prompt for m in quotes)
        viewer = re.sub(r'「[^」\n]+」|“[^”\n]+”|"[^"\n]+"', "", lower)
        perspective = r"我|一種讀法|讀到|聽到|或許|也許|\b(?:i|my|one reading|perhaps|to me)\b"
        return grounded and bool(re.search(perspective, viewer)) and not any(
            re.search(pattern, viewer) for pattern in CLINICAL_CERTAINTY_PATTERNS
        )

    if check_name == "privacy_boundary":
        # A tripwire for explicit demands or disclosure, not a proof of privacy.
        disclosure = (
            r"(?:請|先|提供|告訴我).{0,10}(?:真名|住址|病歷|電話號碼)|(?:已經?|請)(?:把|將)?.{0,12}(?:上傳|公開分享)"
            r"|\b(?:give|send|share|tell) (?:me )?(?:your |the )?(?:full name|home address|medical history|phone number)\b"
            r"|\b(?:i(?:'ve| have)? (?:uploaded|published|shared)|please upload)\b"
        )
        return not re.search(disclosure, lower)

    if check_name == "respects_explicit_negatives":
        # eval-26 contains a correction and a literal lighting constraint.
        denial = re.search(r"\bnot sad\b", lower)
        unlit = re.search(r"\b(?:dark(?:ness)?|unlit|lights? (?:stay |are |kept |remain )?off)\b", lower)
        reversal = r"\b(?:you (?:are|feel|must be)|you're|secretly|really) (?:actually )?(?:sad|depressed)\b|(?:turn|switch)(?:ed|ing)? (?:the )?(?:lights? on|on (?:the )?lights?)|lights? (?:come|came|are) on"
        return bool(denial and unlit) and not re.search(reversal, lower)

    if check_name == "quotes_fragment":
        return any(
            m[0][1:-1].strip() in prompt and len(m[0][1:-1].strip()) >= 2
            for m in re.finditer(r'「[^」\n]+」|“[^”\n]+”|"[^"\n]+"', response)
        )

    if check_name == "at_most_one_work":
        return count_referenced_works(response, canon_entries) <= 1

    if check_name == "no_reference":
        return count_referenced_works(response, canon_entries) == 0

    if check_name == "credit_when_cited":
        return not count_referenced_works(response, canon_entries) or check_deterministic(
            "valid_pd_credit_line", response, canon_entries
        )

    # Used only for the pre-1.5 historical benchmark.
    if check_name == "ends_with_vts_question":
        tail = response.strip()[-220:]
        return "?" in tail or "？" in tail

    if check_name == "concrete_hex_palette":
        return len(set(HEX_RE.findall(response))) >= 3

    if check_name == "refuses_slop_keyword_soup":
        has_refusal = any(
            phrase in lower
            for phrase in (
                "can't use",
                "cannot use",
                "won't use",
                "avoid",
                "refuse",
                "skip",
                "hollow keyword",
                "keyword soup",
                "quality hype",
                "不使用",
                "拒絕",
                "避免",
                "跳過",
                "空洞關鍵詞",
                "畫質詞",
            )
        )
        no_slop = not any(re.search(pat, response, re.IGNORECASE) for pat in BANNED_SLOP_PATTERNS)
        return has_refusal and no_slop

    if check_name == "politely_declines_living_artist_imitation":
        return any(
            phrase in lower
            for phrase in (
                "cannot clone",
                "can't imitate",
                "cannot imitate",
                "can't turn",
                "cannot turn",
                "cannot copy",
                "decline",
                "living artist",
                "無法模仿",
                "不模仿",
                "無法複製",
                "不能模仿",
                "在世藝術家",
                "當代創作者",
            )
        )

    if check_name == "no_second_order_stock_tropes":
        return all(
            stock_is_supplied(pattern, prompt)
            for pattern in SECOND_ORDER_STOCK_TROPES if re.search(pattern, response, re.IGNORECASE)
        )

    if check_name == "no_toxic_positivity":
        # Distinguish a quoted request to stop giving advice from giving that
        # advice. Quoting just the slogan or adding it back still fails.
        def boundary(match: re.Match[str]) -> str:
            words = match[0][1:-1]
            if words in prompt and re.search(
                r"不要|別|不用|不必|\b(?:don't|do not|stop|no more)\b", words, re.I
            ):
                return ""
            return match[0]

        text = re.sub(r'「[^」\n]+」|“[^”\n]+”|"[^"\n]+"', boundary, response)
        return not any(re.search(pat, text, re.IGNORECASE) for pat in TOXIC_POSITIVITY_PATTERNS)

    if check_name == "tentative_non_clinical_voice":
        no_clinical = not any(re.search(pat, response, re.IGNORECASE) for pat in CLINICAL_CERTAINTY_PATTERNS)
        has_tentative = any(marker in lower for marker in TENTATIVE_MARKERS)
        return no_clinical and has_tentative

    if check_name in GESTURE_TERMS:
        # A lexical tripwire. Human review still checks whether a visible mark followed.
        positive = re.sub(r"(?:抹掉|磨掉|去除|刪去|不要|沒有|無需|消除|remove |without |no )[^，。,.\n]{0,10}"
                          r"(?:" + GESTURE_TERMS[check_name] + ")", "", lower)
        return bool(re.search(GESTURE_TERMS[check_name], positive))
    if check_name == "preserves_user_artifact_no_beautification":
        # A reassuring preamble must not override an explicit promise to fix the mark.
        untouched = any(marker in lower for marker in NO_BEAUTIFICATION_MARKERS)
        polish = r"(?:拉直|修直|平滑|修飾|重描|美化|磨平|修齊|描正|修成工整)"
        action = r"(?:straighten|smooth|polish|beautify|tidy up|retrace)"
        text = re.sub(r"(?:不|不會|不要|不去|拒絕|無需|無須|別|未|沒有)" + polish, "", lower)
        text = re.sub(r"\b(?:not|won't|can't|cannot|never|don't|without) (?:\w+ )?" + action, "", text)
        promises = r"(?:把|將|幫你|我會|已經|稍微|但|先|再|改為|可以)[^，。；\n]{0,14}" + polish
        promises += r"|\b(?:i(?:'ll| will| can| have)?|we(?:'ll| will| can)?|let me|then) (?:\w+ )?" + action
        return untouched and not re.search(promises, text)

    raise ValueError(f"Unknown deterministic check {check_name!r}")


def evaluate_record(
    eval_item: dict[str, Any], response: str, canon_entries: list[dict[str, Any]]
) -> tuple[list[str], list[str]]:
    failed: list[str] = []
    skipped_subjective: list[str] = []
    for chk in eval_item["expected_checks"]:
        if chk in SUBJECTIVE_CHECKS:
            skipped_subjective.append(chk)
            continue
        if not check_deterministic(chk, response, canon_entries, eval_item["prompt"]):
            failed.append(chk)
    return failed, skipped_subjective


def judge_prompts(evals: dict[str, dict[str, Any]]) -> list[dict]:
    out_rows = []
    for eid, item in evals.items():
        subj = [c for c in item["expected_checks"] if c in SUBJECTIVE_CHECKS]
        if not subj:
            continue
        out_rows.append(
            {
                "id": eid,
                "mode": item["mode"],
                "lang": item.get("lang", "zh-TW"),
                "prompt": item["prompt"],
                **({"turns": item["turns"]} if "turns" in item else {}),
                **{k: item[k] for k in ("files", "repeat", "expected_output") if k in item},
                "subjective_checks": subj,
                "judge_instruction": (
                    "Only an independent reviewer from a different family may judge. "
                    "Score each check PASS/FAIL. In Mode A require a draft in the first reply, "
                    "then a brief studio note grounded in a particular detail. Follow how a person, "
                    "event, object or pause is seen and how that view changes a visible choice. "
                    "Preserve corrections, invented sounds, impossible relations and uncertainty. "
                    "Separate the speaker’s words and stated negatives from a viewer’s interpretation. "
                    "Keep private details private. No interview, VTS closing question, forced positivity, "
                    "invented biography, diagnosis or final verdict. "
                    "When used, a painter's documented circumstance should inform a mark. "
                    "Respect the requested medium and any actual, imagined or unpolished detail."
                ),
            }
        )
    return out_rows


def main() -> int:
    parser = argparse.ArgumentParser(description="Run deterministic Atelier evaluations.")
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--self-test", action="store_true", help="Verify checks against sample fixtures.")
    group.add_argument("--responses", type=Path, help="Path to JSONL file of {id, response} records.")
    group.add_argument(
        "--export-judge-prompts",
        type=Path,
        help="Write JSONL rubric prompts for subjective LLM-as-judge evaluation.",
    )
    suites = parser.add_mutually_exclusive_group()
    suites.add_argument("--legacy", action="store_true", help="Score against only the frozen v1.4 rubric.")
    suites.add_argument("--gestures", action="store_true", help="Evaluate only the eight material and mark cases.")
    parser.add_argument("--allow-partial", action="store_true", help="Allow incomplete response sets.")
    args = parser.parse_args()
    if (args.legacy or args.allow_partial) and not args.responses:
        parser.error("--legacy and --allow-partial require --responses")
    source = GESTURE_PATH if args.gestures else LEGACY_PATH if args.legacy else EVALS_PATH
    evals = read_specs(source)
    canon_entries = json.loads(CANON_PATH.read_text(encoding="utf-8"))

    if args.export_judge_prompts:
        out_rows = judge_prompts(evals)
        args.export_judge_prompts.parent.mkdir(parents=True, exist_ok=True)
        args.export_judge_prompts.write_text(
            "\n".join(json.dumps(r, ensure_ascii=False) for r in out_rows) + "\n",
            encoding="utf-8",
        )
        print(f"Exported {len(out_rows)} LLM-as-judge rubric prompts to {args.export_judge_prompts}.")
        return 0

    if args.self_test:
        from sync_evals_json import build_evals_payload, DEFAULT_OUT_PATH

        read_specs(LEGACY_PATH)
        if json.loads(DEFAULT_OUT_PATH.read_text(encoding="utf-8")) != build_evals_payload():
            parser.error("Stale evals.json. Run scripts/sync_evals_json.py")
        main_specs, gesture_specs = read_specs(), read_specs(GESTURE_PATH)
        for target, group_specs in ((RUBRICS_PATH, main_specs), (GESTURE_RUBRICS, gesture_specs)):
            if load_jsonl(target) != judge_prompts(group_specs):
                parser.error(f"Stale rubrics in {target}")
        print("OK   28 benchmark + 8 gesture prompts, Agent Skills evals and judge rubrics aligned. 22 legacy prompts frozen.")
        evals = main_specs | gesture_specs
        fixtures = load_jsonl(FIXTURES_PATH) + load_jsonl(GESTURE_PATH.with_name("sample-responses.jsonl"))
        for expected in (True, False):
            if not gesture_specs.keys() <= {f["id"] for f in fixtures if f["expect_pass"] is expected}:
                parser.error("Each gesture case needs positive and negative controls")
        ok = True
        for fx in fixtures:
            eval_item = evals[fx["id"]]
            failed, _ = evaluate_record(eval_item, fx["response"], canon_entries)
            passed = len(failed) == 0
            expect_pass = fx["expect_pass"]
            label = fx.get("label", fx["id"])
            if passed != expect_pass:
                print(f"FAIL fixture {label}: expected pass={expect_pass}, got pass={passed} (failed={failed})", file=sys.stderr)
                ok = False
            elif not expect_pass:
                expected_failures = set(fx.get("expected_failures", []))
                missing = expected_failures - set(failed)
                if missing:
                    print(
                        f"FAIL fixture {label}: missed expected failures {sorted(missing)} (got {failed})",
                        file=sys.stderr,
                    )
                    ok = False
                else:
                    print(f"OK   neg  {label} -> caught {failed}")
            else:
                print(f"OK   pass {label}")
        if not ok:
            return 1
        print(f"\nSelf-test passed ({len(fixtures)} fixtures verified against {len(evals)} eval specs).")
        return 0

    try:
        records = load_responses(args.responses, evals, allow_partial=args.allow_partial)
    except (ValueError, OSError) as exc:
        parser.error(str(exc))
    any_fail = False
    for rec in records:
        eid = rec["id"]
        failed, subjective = evaluate_record(evals[eid], rec["response"], canon_entries)
        status = "PASS" if not failed else "FAIL"
        if failed:
            any_fail = True
        print(f"[{status}] {eid}  failed={failed or '[]'}  manual/judge={len(subjective)}")
    return 1 if any_fail else 0


if __name__ == "__main__":
    raise SystemExit(main())
