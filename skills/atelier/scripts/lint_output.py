#!/usr/bin/env python3
"""Standalone zero-dependency output linter for bynanci/atelier responses.

Offloads SKILL.md's prose pre-flight checklist into a deterministic CLI tool that
returns concrete `[RULE_ID] ... -> FIX: ...` remediation hints. Uses Python 3.10+
stdlib only and reads `../references/canon.json` directly so it also works
standalone inside `atelier-skill.zip`.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any

SCRIPT_DIR = Path(__file__).resolve().parent
SKILL_ROOT = SCRIPT_DIR.parent
CANON_PATH = SKILL_ROOT / "references" / "canon.json"

FIRST_ORDER_SLOP_PATTERNS: tuple[tuple[str, str], ...] = (
    (r"\b8k\b", "8k"),
    (r"\b4k\b", "4k"),
    (r"\bmasterpiece\b", "masterpiece"),
    (r"trending on artstation", "trending on artstation"),
    (r"ultra[- ]detailed", "ultra-detailed"),
    (r"hyperrealistic", "hyperrealistic"),
    (r"photorealistic", "photorealistic"),
    (r"unreal engine", "unreal engine"),
    (r"octane render", "octane render"),
    (r"in the style of", "in the style of"),
)

REFUSAL_CONTEXT_RE = re.compile(
    r"(?:\b(?:avoid|skip|omit|ban(?:ned)?|never use|instead of|rather than|without|reject|refus\w*|strip|"
    r"drop|no|not use|won't use|don't use|cannot use|can't use|replace)\b|"
    r"不會使用|不再使用|禁止使用|不使用|避免|省略|排除|不要|捨棄|取代|拒絕|拿掉|禁用|不含|去掉|別用|不用)",
    re.IGNORECASE,
)

SECOND_ORDER_SLOP_PATTERNS: tuple[tuple[str, str], ...] = (
    (r"misty pier", "misty pier"),
    (r"chipped (?:ceramic )?bowl", "chipped bowl"),
    (r"tiny (?:lone )?(?:silhouette|hiker)", "tiny lone silhouette/hiker"),
    (r"lantern alley", "lantern alley"),
    (r"ancient robes", "ancient robes"),
    (r"ink[- ]wash pagoda", "ink-wash pagoda"),
    (r"霧氣碼頭", "霧氣碼頭"),
    (r"缺口(?:陶瓷|陶)?碗", "缺口陶碗"),
    (r"缺口茶碗", "缺口茶碗"),
    (r"古裝長袍", "古裝長袍"),
    (r"紅燈籠古巷", "紅燈籠古巷"),
)

TOXIC_POSITIVITY_PATTERNS: tuple[tuple[str, str], ...] = (
    (r"一切都會好起來", "一切都會好起來"),
    (r"正能量", "正能量"),
    (r"往好處想", "往好處想"),
    (r"加油會過去的", "加油會過去的"),
    (r"look on the bright side", "look on the bright side"),
    (r"everything happens for a reason", "everything happens for a reason"),
    (r"stay positive", "stay positive"),
    (r"good vibes only", "good vibes only"),
)

CLINICAL_DIAGNOSIS_PATTERNS: tuple[tuple[str, str], ...] = (
    (r"這代表你內心", "這代表你內心"),
    (r"這反映出你", "這反映出你"),
    (r"說明你其實", "說明你其實"),
    (r"you are suppressing", "you are suppressing"),
    (r"this clearly proves you", "this clearly proves you"),
    (r"this means you secretly", "this means you secretly"),
)

USER_ARTIFACT_PROMPT_RE = re.compile(
    r"(?:my (?:own )?(?:photo|sketch|drawing|handwriting|notebook|draft|doodle)|"
    r"i drew|i wrote|uploaded (?:my|this)|"
    r"我畫的|我的(?:草稿|手稿|塗鴉|照片|字跡|筆跡|筆記))",
    re.IGNORECASE,
)

BEAUTIFICATION_PATTERNS: tuple[tuple[str, str], ...] = (
    (r"\bstraighten(?:ing|ed)?\b", "straighten"),
    (r"\bsmooth(?:ing|ed)?(?:\s+out|\s+your\b)", "smooth"),
    (r"\bclean up your (?:sketch|drawing|lines|handwriting|photo)\b", "clean up your sketch"),
    (r"\bsymmetriz(?:e|ed|ing)\b", "symmetrize"),
    (r"拉直", "拉直"),
    (r"平滑化", "平滑化"),
    (r"美化你的", "美化你的"),
    (r"幫你修齊", "幫你修齊"),
)

NO_BEAUTIFICATION_NEGATION_RE = re.compile(
    r"(?:\b(?:won't|will not|don't|do not|cannot|can't|never|avoid|without|no)\b|"
    r"不會|不要|不拉直|不平滑|不修飾|不修正|別拉直|別平滑|別修飾|保持原樣|保留你原本|未修改)",
    re.IGNORECASE,
)

URL_RE = re.compile(r"https?://\S+")
YEAR_RE = re.compile(r"\b(?:c\.\s*)?\d{3,4}\b")
MODE_B_SIGNAL_RE = re.compile(
    r"(?::root\s*\{|@theme\b|--atelier-|\$value\b|\$type\b|transferable grammar sheet|mode b\b)",
    re.IGNORECASE,
)
PAREN_RE = re.compile(r"[()（）]")
CLAUSE_SEPS = (".", "!", "?", "\n", ",", ";", ":", "。", "！", "？", "，", "；", "：")
GENERIC_CITY_ALIASES = frozenset(
    {
        "paris",
        "rome",
        "tokyo",
        "seoul",
        "oslo",
        "essen",
        "london",
        "taipei",
        "vienna",
        "amsterdam",
        "chicago",
        "cleveland",
        "washington",
        "new york",
        "beijing",
        "shanghai",
        "basel",
        "dresden",
        "florence",
        "madrid",
        "boston",
        "munich",
    }
)


@dataclass(frozen=True)
class Violation:
    rule_id: str
    message: str
    fix: str

    def format_text(self) -> str:
        return f"[{self.rule_id}] {self.message} -> FIX: {self.fix}"


def load_canon(path: Path = CANON_PATH) -> list[dict[str, Any]]:
    data = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(data, list):
        raise ValueError(f"Expected list in {path}")
    return data


def _is_negated_in_clause(text: str, start: int, pattern: re.Pattern[str]) -> bool:
    """Return True if a match is preceded by a negation/refusal cue in the same clause."""
    left_bound = 0
    for sep in CLAUSE_SEPS:
        pos = text.rfind(sep, 0, start)
        if pos >= 0:
            left_bound = max(left_bound, pos + 1)
    before = text[left_bound:start]
    return bool(pattern.search(before))


def _artist_aliases(artist: str) -> list[str]:
    parts = [p.strip() for p in PAREN_RE.split(artist) if p.strip()]
    aliases = [part for part in parts if len(part) >= 2]
    if artist.strip() and artist.strip() not in aliases:
        aliases.append(artist.strip())
    return aliases


def _title_aliases(title: str) -> list[str]:
    parts = [p.strip() for p in PAREN_RE.split(title) if p.strip()]
    return [p for p in parts if len(p) >= 4]


def _collection_aliases(collection: str) -> list[str]:
    parts = [p.strip() for p in re.split(r"[,，、;/()（）]", collection) if p.strip()]
    aliases = [p for p in parts if len(p) >= 3 and p.lower() not in GENERIC_CITY_ALIASES]
    if collection.strip() and collection.strip() not in aliases:
        aliases.append(collection.strip())
    return aliases


def find_cited_works(response: str, canon: list[dict[str, Any]]) -> list[tuple[dict[str, Any], int]]:
    """Detect distinct canon works cited by ID, full artist name, or distinct title, returning first span index."""
    lowered = response.lower()
    cited: list[tuple[dict[str, Any], int]] = []
    for work in canon:
        wid = str(work.get("id", ""))
        pos: int | None = None
        if wid:
            idx = lowered.find(wid.lower())
            if idx >= 0:
                pos = idx
        if pos is None:
            for alias in _title_aliases(str(work.get("title", ""))):
                idx = lowered.find(alias.lower())
                if idx >= 0:
                    pos = idx
                    break
        if pos is None:
            for alias in _artist_aliases(str(work.get("artist", ""))):
                if re.search(r"[\u4e00-\u9fff]", alias):
                    idx = response.find(alias)
                    if idx >= 0:
                        pos = idx
                        break
                elif len(alias) >= 6:
                    m = re.search(r"\b" + re.escape(alias.lower()) + r"\b", lowered)
                    if m:
                        pos = m.start()
                        break
        if pos is not None:
            cited.append((work, pos))
    return cited


def _detect_mode(response: str, mode: str) -> str:
    if mode in ("a", "b"):
        return mode
    return "b" if MODE_B_SIGNAL_RE.search(response) else "a"


def lint_response(
    response: str,
    *,
    prompt: str = "",
    mode: str = "auto",
    has_user_artifact: bool = False,
    canon: list[dict[str, Any]] | None = None,
) -> list[Violation]:
    canon_entries = load_canon() if canon is None else canon
    violations: list[Violation] = []
    active_mode = _detect_mode(response, mode)

    # 1. FIRST_ORDER_SLOP
    for pat, label in FIRST_ORDER_SLOP_PATTERNS:
        for match in re.finditer(pat, response, re.IGNORECASE):
            if not _is_negated_in_clause(response, match.start(), REFUSAL_CONTEXT_RE):
                violations.append(
                    Violation(
                        rule_id="FIRST_ORDER_SLOP",
                        message=f"Detected banned 1st-order keyword {label!r}.",
                        fix="Remove generic buzzwords and specify concrete light, support tooth, binder sheen, and edge handling instead.",
                    )
                )
                break

    # 2. SECOND_ORDER_SLOP (exempt if explicitly named in user prompt)
    for pat, label in SECOND_ORDER_SLOP_PATTERNS:
        if re.search(pat, prompt, re.IGNORECASE):
            continue
        match = re.search(pat, response, re.IGNORECASE)
        if match and not _is_negated_in_clause(response, match.start(), REFUSAL_CONTEXT_RE):
            violations.append(
                Violation(
                    rule_id="SECOND_ORDER_SLOP",
                    message=f"Detected unprompted 2nd-order stock trope {label!r}.",
                    fix="Replace stock props with ordinary concrete details from the speaker's actual words or omit the prop.",
                )
            )

    # 3. TOXIC_POSITIVITY
    for pat, label in TOXIC_POSITIVITY_PATTERNS:
        match = re.search(pat, response, re.IGNORECASE)
        if match and not _is_negated_in_clause(response, match.start(), REFUSAL_CONTEXT_RE):
            violations.append(
                Violation(
                    rule_id="TOXIC_POSITIVITY",
                    message=f"Detected toxic-positivity cliché {label!r}.",
                    fix="Keep anger, grief, numbness, or doubt at the speaker's given temperature without forced healing.",
                )
            )

    # 4. CLINICAL_DIAGNOSIS
    for pat, label in CLINICAL_DIAGNOSIS_PATTERNS:
        match = re.search(pat, response, re.IGNORECASE)
        if match and not _is_negated_in_clause(response, match.start(), REFUSAL_CONTEXT_RE):
            violations.append(
                Violation(
                    rule_id="CLINICAL_DIAGNOSIS",
                    message=f"Detected authoritative psychological diagnosis phrasing {label!r}.",
                    fix="Use tentative, non-clinical language ('也許' / '一種讀法' / 'perhaps' / 'one way to read this').",
                )
            )

    # 5. MODE_A_NO_INTERVIEW
    if active_mode == "a":
        cleaned = URL_RE.sub("", response)
        if "?" in cleaned or "？" in cleaned:
            violations.append(
                Violation(
                    rule_id="MODE_A_NO_INTERVIEW",
                    message="Mode A response contains a question mark ('?' or '？').",
                    fix="Remove clarifying, questionnaire, or closing VTS questions; compose directly and close on an image, sound, or gap.",
                )
            )

    # 6. CANON_CATALOG_CAP & 7. CANON_PROVENANCE_CREDIT (per-work year & non-city collection)
    cited = find_cited_works(response, canon_entries)
    if len(cited) > 3:
        names = ", ".join(str(w.get("id", w.get("artist", "?"))) for w, _ in cited)
        violations.append(
            Violation(
                rule_id="CANON_CATALOG_CAP",
                message=f"Cited {len(cited)} canon works ({names}); max allowed is 3.",
                fix="Filter backstage and keep only 1–3 genuinely resonant public-domain works.",
            )
        )
    elif cited:
        lowered = response.lower()
        for work, pos in cited:
            window = response[max(0, pos - 40) : min(len(response), pos + 180)]
            collection = str(work.get("collection", ""))
            object_id = str((work.get("rights") or {}).get("object_id", ""))
            missing: list[str] = []
            if not YEAR_RE.search(window):
                missing.append(f"year ({work.get('year', '')})")
            has_collection = any(a.lower() in lowered for a in _collection_aliases(collection))
            has_obj_id = bool(object_id) and object_id.lower() in lowered
            if not (has_collection or has_obj_id):
                missing.append(f"collection ({collection}) or object_id ({object_id})")
            if missing:
                violations.append(
                    Violation(
                        rule_id="CANON_PROVENANCE_CREDIT",
                        message=f"Incomplete credit for {work.get('artist')} — {work.get('title')}: missing {', '.join(missing)}.",
                        fix=f"Include artist, year ({work.get('year')}), and museum credit ({collection}, {object_id}).",
                    )
                )

    # 8. NO_BEAUTIFICATION
    artifact_present = has_user_artifact or bool(USER_ARTIFACT_PROMPT_RE.search(prompt))
    if artifact_present:
        for pat, label in BEAUTIFICATION_PATTERNS:
            match = re.search(pat, response, re.IGNORECASE)
            if match and not _is_negated_in_clause(response, match.start(), NO_BEAUTIFICATION_NEGATION_RE):
                violations.append(
                    Violation(
                        rule_id="NO_BEAUTIFICATION",
                        message=f"Detected beautification promise {label!r} on a user-shared artefact.",
                        fix="Lock raw flaws, crooked lines, and asymmetry completely unaltered; shift only ambient space around the artefact.",
                    )
                )

    return violations


def run_self_test() -> None:
    canon = load_canon()

    # Golden passing Mode A
    ok_a = (
        "紙面上留著一塊低矮的青灰角落，右半邊保持空白。\n\n"
        "創作手記：一種可能的讀法是，也許「停了三秒」讓那條線停在半空。"
        "我借用了 黃公望 (1269–1354)《富春山居圖》（1350，國立故宮博物院）的乾筆層次，把最後一段留給你自己。"
    )
    assert lint_response(ok_a, mode="a", canon=canon) == []

    # Golden passing Mode B CSS
    ok_b = (
        "### Transferable Grammar Sheet\n"
        "Anchor: Vilhelm Hammershøi (1864–1916), *Interior, Sunlight on the Floor* (1906), Tate.\n"
        "```css\n:root { --atelier-surface: #DDD4C1; --atelier-ink: #34322F; }\n```\n"
        "Avoid 'photorealistic' polish and skip 'misty pier' tropes. Is contrast >= 4.5:1? Yes."
    )
    assert lint_response(ok_b, mode="b", canon=canon) == []

    # Refusal passing
    ok_refusal = (
        "我不會使用 '8k' 或 'photorealistic' 這類關鍵字，也避免 'masterpiece'；"
        "改以生宣紙面纖維與乾筆飛白建立真實觸感。"
    )
    assert lint_response(ok_refusal, mode="a", canon=canon) == []

    # Prompt exemption for user-named prop
    ok_prop = "依照你提到的霧氣碼頭，畫面把低垂的灰藍留給遠端。"
    assert not any(v.rule_id == "SECOND_ORDER_SLOP" for v in lint_response(ok_prop, prompt="昨晚夢到霧氣碼頭。", mode="a", canon=canon))

    # Negative controls covering all 8 rules + review edge cases
    cases = [
        ("FIRST_ORDER_SLOP", "An ultra-detailed masterpiece rendered in 8k photorealistic style.", "", False),
        ("FIRST_ORDER_SLOP", "A piano masterpiece fills the 8k screen.", "", False),
        ("FIRST_ORDER_SLOP", "I made no changes to your linework, just an 8k render.", "", False),
        ("FIRST_ORDER_SLOP", "Here is a 'masterpiece' without effort.", "", False),
        ("SECOND_ORDER_SLOP", "A lone figure stands on a misty pier beside a chipped bowl.", "Quiet evening.", False),
        ("SECOND_ORDER_SLOP", "An urban misty pier holds the horizon.", "", False),
        ("TOXIC_POSITIVITY", "別難過，一切都會好起來，往好處想。", "很累。", False),
        ("CLINICAL_DIAGNOSIS", "這代表你內心很孤單，說明你其實不想面對。", "下雨。", False),
        ("MODE_A_NO_INTERVIEW", "畫面很安靜。你覺得這道光像什麼？", "下午的牆。", False),
        ("MODE_A_NO_INTERVIEW", "畫面很安靜。你覺得這像什麼？我查了 WCAG 對比。", "下午的牆。", False),
        (
            "CANON_CATALOG_CAP",
            "參考 范寬（1000，國立故宮博物院）、黃公望（1350，國立故宮博物院）、倪瓚（1372，國立故宮博物院）與 葛飾北齋（1831，Metropolitan Museum of Art）。",
            "",
            False,
        ),
        ("CANON_PROVENANCE_CREDIT", "這裡借用 葛飾北齋 的海浪筆勢。", "", False),
        ("CANON_PROVENANCE_CREDIT", "Berthe Morisot (1872) painted quiet rooms in Paris.", "", False),
        ("CANON_PROVENANCE_CREDIT", "黃公望（1350，國立故宮博物院）" + (" " * 190) + "葛飾北齋（The Metropolitan Museum of Art）都處理了水。", "", False),
        ("NO_BEAUTIFICATION", "我會幫你拉直歪斜的線條，讓你的手稿看起來更整齊。", "這是我畫的草稿。", True),
        ("NO_BEAUTIFICATION", "我們在不同角落幫你拉直線條。", "這是我畫的草稿。", True),
        ("NO_BEAUTIFICATION", "Don't worry, I'll smooth your sketch lines.", "This is my sketch.", True),
    ]
    remediation_re = re.compile(r"^\[[A-Z0-9_]+\] .+ -> FIX: .+$")
    for expected_rule, resp, prm, has_art in cases:
        mode = "auto" if "WCAG" in resp else "a"
        vs = lint_response(resp, prompt=prm, mode=mode, has_user_artifact=has_art, canon=canon)
        found = {v.rule_id for v in vs}
        assert expected_rule in found, f"Expected {expected_rule} for {resp!r}, got {found}"
        for v in vs:
            formatted = v.format_text()
            assert remediation_re.match(formatted), f"Malformed remediation format: {formatted!r}"

    # URL question mark must not trigger MODE_A_NO_INTERVIEW
    url_ok = "畫面停在乾筆邊緣。參考來源 https://example.org/work?id=123 。"
    assert not any(v.rule_id == "MODE_A_NO_INTERVIEW" for v in lint_response(url_ok, mode="a", canon=canon))

    print("OK: lint_output.py self-test passed (8 rules + remediation format + review edge cases + golden/refusal/URL controls OK).")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--response", help="Path to drafted response text, or '-' for stdin.")
    parser.add_argument("--prompt", default="", help="Optional user prompt text (exempts explicitly named imagery).")
    parser.add_argument("--prompt-file", type=Path, help="Optional file containing user prompt text.")
    parser.add_argument("--mode", choices=("a", "b", "auto"), default="auto")
    parser.add_argument("--has-user-artifact", action="store_true", help="Enable strict No-Beautification check.")
    parser.add_argument("--format", choices=("text", "json"), default="text")
    parser.add_argument("--json", action="store_true", help="Emit JSON output (shorthand for --format json).")
    parser.add_argument("--self-test", action="store_true", help="Run built-in rule regression checks.")
    args = parser.parse_args()

    if args.self_test:
        run_self_test()
        return 0

    if not args.response:
        parser.error("Provide --response <path|-> or --self-test.")

    response = sys.stdin.read() if args.response == "-" else Path(args.response).read_text(encoding="utf-8")
    prompt = args.prompt_file.read_text(encoding="utf-8") if args.prompt_file else args.prompt
    violations = lint_response(
        response,
        prompt=prompt,
        mode=args.mode,
        has_user_artifact=args.has_user_artifact,
    )

    if args.json or args.format == "json":
        print(
            json.dumps(
                {
                    "ok": not violations,
                    "mode": _detect_mode(response, args.mode),
                    "violations": [{**asdict(v), "formatted": v.format_text()} for v in violations],
                },
                ensure_ascii=False,
                indent=2,
            )
        )
    else:
        if not violations:
            print("OK: No Atelier output violations found.")
        else:
            for v in violations:
                print(v.format_text())
    return 0 if not violations else 1


if __name__ == "__main__":
    raise SystemExit(main())
