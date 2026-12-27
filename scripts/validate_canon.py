#!/usr/bin/env python3
"""Zero-dependency validator for bynanci/atelier.

Checks:
1. All entries in references/canon.json satisfy schemas/artwork.schema.json fields
   (including artist_years, emotion_group, palette hex swatches, and minLength checks).
2. Strict global public-domain cutoff (death_year <= 1955), valid museum URLs,
   and provenance hygiene (rejects placeholder/API-doc URLs and domain mismatches).
3. East Asian / Western balance stays within 40%..60%.
4. Zero banned AI-slop keyword soup appears inside canon.json text fields.
5. Cross-file referential integrity: canon-index.md and emotion-tensions.md match
   canon.json IDs with zero missing or orphan entries.
6. SKILL.md YAML frontmatter has name + description and all referenced file paths exist.
7. evals/spoken-prompts.jsonl lines are valid JSON with unique IDs and valid modes.
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parent.parent
CANON_PATH = ROOT / "references" / "canon.json"
CANON_INDEX_PATH = ROOT / "references" / "canon-index.md"
EMOTION_TENSIONS_PATH = ROOT / "references" / "emotions" / "emotion-tensions.md"
SKILL_PATH = ROOT / "SKILL.md"
EVALS_PATH = ROOT / "evals" / "spoken-prompts.jsonl"

MAX_DEATH_YEAR = 1955  # 70+ years post-mortem as of 2026 (global PD safe)

REQUIRED_TOP_KEYS = {
    "id",
    "title",
    "artist",
    "artist_years",
    "year",
    "region",
    "tradition",
    "emotion_group",
    "collection",
    "rights",
    "palette",
    "historical_moment",
    "emotional_tensions",
    "visual_grammar",
    "vts_entry_question",
    "anti_slop_note",
}

REQUIRED_GRAMMAR_KEYS = {
    "light_and_atmosphere",
    "brushwork_and_edge",
    "space_and_composition",
    "color_restraint",
}

VALID_EMOTION_GROUPS = {
    "stillness_ma",
    "spaciousness_sanctuary",
    "solitude_distance",
    "vulnerability_dignity",
    "transience_tenderness",
    "awe_tension",
}

VALID_EVAL_MODES = {"A", "B", "guardrail"}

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

PLACEHOLDER_URL_SUBSTRINGS = (
    "metmuseum.github.io",
    "/open-access/public-api",
    "data.rijksmuseum.nl",
    "open.smk.dk",
)

HEX_COLOR_RE = re.compile(r"^#[0-9A-Fa-f]{6}$")


def validate_min_str(errors: list[str], label: str, field: str, value: object, min_len: int) -> None:
    if not isinstance(value, str) or len(value.strip()) < min_len:
        errors.append(f"[{label}] {field} must be a string with minLength >= {min_len}.")


def validate_provenance_url(errors: list[str], label: str, collection: str, source_url: str) -> None:
    if not re.match(r"^https?://", source_url):
        errors.append(f"[{label}] Invalid rights.source_url: {source_url!r}.")
        return

    parsed = urlparse(source_url)
    host = parsed.netloc.lower()
    path = parsed.path.rstrip("/")
    col_lower = collection.lower()

    for bad in PLACEHOLDER_URL_SUBSTRINGS:
        if bad in source_url.lower():
            errors.append(f"[{label}] Placeholder/API-doc rights.source_url not allowed: {source_url!r}.")

    if host == "digitalarchive.npm.gov.tw" and path in ("", "/opendata"):
        errors.append(f"[{label}] Bare NPM opendata URL is not an artwork permalink: {source_url!r}.")

    if host.endswith("nga.gov") and "national gallery of art" not in col_lower:
        errors.append(
            f"[{label}] Domain mismatch: nga.gov used for non-NGA collection {collection!r}."
        )

    if host == "digitalarchive.npm.gov.tw" and (
        "national palace museum" not in col_lower and "故宮" not in collection
    ):
        errors.append(
            f"[{label}] Domain mismatch: digitalarchive.npm.gov.tw used for non-NPM collection {collection!r}."
        )


def validate_canon(errors: list[str]) -> tuple[set[str], dict[str, int]]:
    seen_ids: set[str] = set()
    region_counts = {"east_asian": 0, "western": 0}

    if not CANON_PATH.exists():
        errors.append(f"Missing {CANON_PATH}")
        return seen_ids, region_counts

    try:
        entries = json.loads(CANON_PATH.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        errors.append(f"Invalid JSON in {CANON_PATH}: {exc}")
        return seen_ids, region_counts

    if not isinstance(entries, list) or len(entries) == 0:
        errors.append("canon.json must be a non-empty JSON array.")
        return seen_ids, region_counts

    for idx, item in enumerate(entries):
        label = item.get("id", f"index-{idx}")
        missing = REQUIRED_TOP_KEYS - set(item.keys())
        if missing:
            errors.append(f"[{label}] Missing required keys: {sorted(missing)}")
            continue

        if item["id"] in seen_ids:
            errors.append(f"[{label}] Duplicate artwork id.")
        seen_ids.add(item["id"])

        if not isinstance(item["id"], str) or not re.fullmatch(r"[a-z0-9-]+", item["id"]):
            errors.append(f"[{label}] ID must match ^[a-z0-9-]+$.")

        validate_min_str(errors, label, "title", item["title"], 2)
        validate_min_str(errors, label, "artist", item["artist"], 2)
        validate_min_str(errors, label, "artist_years", item["artist_years"], 4)
        validate_min_str(errors, label, "year", item["year"], 4)
        validate_min_str(errors, label, "tradition", item["tradition"], 2)
        validate_min_str(errors, label, "collection", item["collection"], 2)
        validate_min_str(errors, label, "historical_moment", item["historical_moment"], 10)
        validate_min_str(errors, label, "vts_entry_question", item["vts_entry_question"], 6)
        validate_min_str(errors, label, "anti_slop_note", item["anti_slop_note"], 10)

        region = item["region"]
        if region not in region_counts:
            errors.append(f"[{label}] Invalid region: {region!r} (must be east_asian or western).")
        else:
            region_counts[region] += 1

        emotion_group = item["emotion_group"]
        if emotion_group not in VALID_EMOTION_GROUPS:
            errors.append(
                f"[{label}] Invalid emotion_group: {emotion_group!r} "
                f"(must be one of {sorted(VALID_EMOTION_GROUPS)})."
            )

        rights = item["rights"]
        if not isinstance(rights, dict):
            errors.append(f"[{label}] rights must be an object.")
        else:
            validate_min_str(errors, label, "rights.status", rights.get("status"), 4)
            death_year = rights.get("death_year")
            if not isinstance(death_year, int) or death_year > MAX_DEATH_YEAR:
                errors.append(
                    f"[{label}] Fails global PD gate: death_year={death_year!r} (must be <= {MAX_DEATH_YEAR})."
                )
            if "object_id" in rights:
                validate_min_str(errors, label, "rights.object_id", rights["object_id"], 1)
            validate_provenance_url(errors, label, item["collection"], rights.get("source_url", ""))

        palette = item["palette"]
        if not isinstance(palette, list) or not (3 <= len(palette) <= 5):
            errors.append(f"[{label}] palette must be a list of 3..5 swatches.")
        else:
            for s_idx, swatch in enumerate(palette):
                if not isinstance(swatch, dict):
                    errors.append(f"[{label}] palette[{s_idx}] must be an object.")
                    continue
                validate_min_str(errors, label, f"palette[{s_idx}].name", swatch.get("name"), 2)
                hx = swatch.get("hex", "")
                if not isinstance(hx, str) or not HEX_COLOR_RE.fullmatch(hx):
                    errors.append(
                        f"[{label}] palette[{s_idx}].hex must match ^#[0-9A-Fa-f]{{6}}$, got {hx!r}."
                    )

        vg = item["visual_grammar"]
        if not isinstance(vg, dict):
            errors.append(f"[{label}] visual_grammar must be an object.")
            vg_values: list[str] = []
        else:
            missing_vg = REQUIRED_GRAMMAR_KEYS - set(vg.keys())
            if missing_vg:
                errors.append(f"[{label}] Missing visual_grammar keys: {sorted(missing_vg)}")
            for vg_key in REQUIRED_GRAMMAR_KEYS:
                if vg_key in vg:
                    validate_min_str(errors, label, f"visual_grammar.{vg_key}", vg[vg_key], 6)
            vg_values = [v for v in vg.values() if isinstance(v, str)]

        if not isinstance(item["emotional_tensions"], list) or len(item["emotional_tensions"]) == 0:
            errors.append(f"[{label}] emotional_tensions must be a non-empty list.")

        text_to_scan = " ".join(
            [
                str(item.get("historical_moment", "")),
                str(item.get("vts_entry_question", "")),
                str(item.get("anti_slop_note", "")),
                *vg_values,
            ]
        )
        for pat in BANNED_SLOP_PATTERNS:
            if re.search(pat, text_to_scan, re.IGNORECASE):
                errors.append(f"[{label}] Contains banned AI-slop keyword matching /{pat}/.")

    total = len(entries)
    ea_ratio = region_counts["east_asian"] / total
    if not (0.40 <= ea_ratio <= 0.60):
        errors.append(
            f"East-West balance out of range: east_asian={region_counts['east_asian']}/{total} "
            f"({ea_ratio:.0%}); expected 40%-60%."
        )

    return seen_ids, region_counts


def validate_cross_references(errors: list[str], canon_ids: set[str]) -> None:
    if CANON_INDEX_PATH.exists():
        index_text = CANON_INDEX_PATH.read_text(encoding="utf-8")
        index_ids = set(re.findall(r"^\|\s*`([a-z0-9-]+)`\s*\|", index_text, re.MULTILINE))
        missing = sorted(canon_ids - index_ids)
        extra = sorted(index_ids - canon_ids)
        if missing:
            errors.append(f"[canon-index.md] Missing canon IDs: {missing}")
        if extra:
            errors.append(f"[canon-index.md] Orphan IDs not in canon.json: {extra}")
    else:
        errors.append(f"Missing {CANON_INDEX_PATH}")

    if EMOTION_TENSIONS_PATH.exists():
        et_text = EMOTION_TENSIONS_PATH.read_text(encoding="utf-8")
        tokens = set(re.findall(r"`([a-z0-9_-]+)`", et_text))
        et_ids = {t for t in tokens if t not in VALID_EMOTION_GROUPS}
        et_groups = {t for t in tokens if t in VALID_EMOTION_GROUPS}
        missing_groups = sorted(VALID_EMOTION_GROUPS - et_groups)
        if missing_groups:
            errors.append(f"[emotion-tensions.md] Missing emotion_group slugs: {missing_groups}")
        missing = sorted(canon_ids - et_ids)
        extra = sorted(et_ids - canon_ids)
        if missing:
            errors.append(f"[emotion-tensions.md] Missing canon IDs: {missing}")
        if extra:
            errors.append(f"[emotion-tensions.md] Orphan IDs not in canon.json: {extra}")
    else:
        errors.append(f"Missing {EMOTION_TENSIONS_PATH}")


def validate_skill_md(errors: list[str]) -> None:
    if not SKILL_PATH.exists():
        errors.append(f"Missing {SKILL_PATH}")
        return

    text = SKILL_PATH.read_text(encoding="utf-8")
    fm_match = re.match(r"^---\n(.*?)\n---\n", text, re.DOTALL)
    if not fm_match:
        errors.append("[SKILL.md] Missing YAML frontmatter block.")
        return

    fm = fm_match.group(1)
    name_match = re.search(r"^name:\s*(.+)$", fm, re.MULTILINE)
    if not name_match or not name_match.group(1).strip():
        errors.append("[SKILL.md] Frontmatter missing non-empty 'name'.")
    desc_match = re.search(r"^description:\s*(.+)", fm, re.MULTILINE)
    if not desc_match or not desc_match.group(1).strip():
        errors.append("[SKILL.md] Frontmatter missing non-empty 'description'.")

    referenced_paths = set(re.findall(r"`((?:references|scripts)/[A-Za-z0-9._/-]+)`", text))
    for rel in sorted(referenced_paths):
        target = ROOT / rel
        if not target.exists():
            errors.append(f"[SKILL.md] Referenced file does not exist: {rel}")


def validate_evals(errors: list[str]) -> int:
    if not EVALS_PATH.exists():
        errors.append(f"Missing {EVALS_PATH}")
        return 0

    seen_eval_ids: set[str] = set()
    lines = EVALS_PATH.read_text(encoding="utf-8").splitlines()
    count = 0
    for lineno, raw in enumerate(lines, 1):
        line = raw.strip()
        if not line:
            continue
        count += 1
        try:
            obj = json.loads(line)
        except json.JSONDecodeError as exc:
            errors.append(f"[evals:{lineno}] Invalid JSON: {exc}")
            continue
        eid = obj.get("id")
        if not isinstance(eid, str) or not eid.strip():
            errors.append(f"[evals:{lineno}] Missing non-empty id.")
        elif eid in seen_eval_ids:
            errors.append(f"[evals:{lineno}] Duplicate eval id: {eid!r}.")
        else:
            seen_eval_ids.add(eid)
        mode = obj.get("mode")
        if mode not in VALID_EVAL_MODES:
            errors.append(f"[evals:{lineno}] Invalid mode {mode!r} (must be {sorted(VALID_EVAL_MODES)}).")
        prompt = obj.get("prompt")
        if not isinstance(prompt, str) or not prompt.strip():
            errors.append(f"[evals:{lineno}] Missing non-empty prompt.")
        checks = obj.get("expected_checks")
        if not isinstance(checks, list) or len(checks) == 0 or not all(isinstance(c, str) and c.strip() for c in checks):
            errors.append(f"[evals:{lineno}] expected_checks must be a non-empty list of strings.")
    return count


def main() -> int:
    errors: list[str] = []

    canon_ids, region_counts = validate_canon(errors)
    if canon_ids:
        validate_cross_references(errors, canon_ids)
    validate_skill_md(errors)
    eval_count = validate_evals(errors)

    if errors:
        print("VALIDATION FAILED:", file=sys.stderr)
        for err in errors:
            print(f"  - {err}", file=sys.stderr)
        return 1

    print(
        f"OK: {len(canon_ids)} public-domain masterworks validated "
        f"(east_asian={region_counts['east_asian']}, western={region_counts['western']}, "
        f"max death_year <= {MAX_DEATH_YEAR}, 0 banned AI-slop keywords, "
        f"provenance URLs & cross-references synced, SKILL.md OK, {eval_count} evals OK)."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
