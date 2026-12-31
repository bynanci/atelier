#!/usr/bin/env python3
"""Zero-dependency validator for bynanci/atelier.

Checks:
1. Plugin manifests (plugin.json and .claude-plugin/plugin.json) are valid JSON with required keys.
2. All entries in skills/atelier/references/canon.json satisfy schemas/artwork.schema.json fields
   including bilingual `en` metadata, artist_years, emotion_group, palette hex swatches, and minLength checks.
3. Strict global public-domain cutoff (death_year <= 1955), valid museum URLs,
   and provenance hygiene (rejects placeholder/API-doc URLs and domain mismatches).
4. East Asian / Western balance stays within 40%..60%.
5. Zero banned AI-slop keyword soup appears inside canon.json (both zh-TW and en fields).
6. Cross-file referential integrity across canon-index.md, emotion-tensions.md, and curatorial-pairings.md.
7. skills/atelier/SKILL.md <= 500 lines, strict portable agentskills.io block-YAML frontmatter,
   string-only metadata, No-Shell / Cloud-Sandbox Fallback section, and all referenced paths exist.
8. Spoken and gesture case lines are valid JSON with unique IDs, valid modes, and valid optional lang/turns.
9. All offline data files are in sync. Each artwork has a bilingual studio note.
10. mcp/mcp_config.example.json validity (PYTHONUTF8=1, PYTHONUNBUFFERED=1), server.json
    (2025-12-11 MCP Registry schema + deterministic .mcpb SHA-256 sync), evals/evals.json
    sync with both prompt collections, and 6-file version parity
    (Antigravity, Gemini, Claude, SKILL.md, atelier_mcp.SERVER_INFO and server.json).
11. Pure-stdlib OKLCH & APCA 0.0.98G-4g reference vectors, WCAG 2.1 AA contrast across CSS/DTCG/SDv4/Tailwind v4,
    default-deny IIIF host allowlist/hard-deny/<=1200px crop bounds, and offline purity across both gallery pages.
"""

from __future__ import annotations

import importlib.util
import json
import os
import re
import sys
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parent.parent
SKILL_ROOT = ROOT / "skills" / "atelier"
CANON_PATH = SKILL_ROOT / "references" / "canon.json"
CANON_INDEX_PATH = SKILL_ROOT / "references" / "canon-index.md"
ARTISTS_THINKING_PATH = SKILL_ROOT / "references" / "artists-and-thinking.md"
EMOTION_TENSIONS_PATH = SKILL_ROOT / "references" / "emotions" / "emotion-tensions.md"
PAIRINGS_PATH = SKILL_ROOT / "references" / "curatorial-pairings.md"
SKILL_PATH = SKILL_ROOT / "SKILL.md"
EVALS_PATH = ROOT / "evals" / "spoken-prompts.jsonl"
EVALS_JSON_PATH = ROOT / "evals" / "evals.json"
AGY_PLUGIN_PATH = ROOT / "plugin.json"
GEMINI_PATH = ROOT / "gemini-extension.json"
MARKETPLACE_PATH = ROOT / ".claude-plugin" / "marketplace.json"
CLAUDE_PLUGIN_PATH = ROOT / ".claude-plugin" / "plugin.json"
MCP_CONFIG_PATH = ROOT / "mcp" / "mcp_config.example.json"
MCP_SERVER_PATH = ROOT / "mcp" / "atelier_mcp.py"
SERVER_JSON_PATH = ROOT / "server.json"

MAX_DEATH_YEAR = 1955  # 70+ years post-mortem as of 2026 (global PD safe)
MAX_SKILL_LINES = 500
ALLOWED_SKILL_FRONTMATTER_KEYS = {
    "name",
    "description",
    "license",
    "compatibility",
    "metadata",
    "allowed-tools",
}
REQUIRED_SKILL_METADATA_KEYS = ("version", "author", "repository")
REQUIRED_NO_SHELL_FALLBACK_REFS = (
    "references/emotions/emotion-tensions.md",
    "references/canon-index.md",
    "references/curatorial-pairings.md",
    "references/canon.json",
    "references/techniques/css-tokens-and-editorial.md",
)
YAML_BOOL_OR_NULL = {"true", "false", "yes", "no", "on", "off", "null", "~", ".inf", "+.inf", "-.inf", ".nan"}
YAML_NUMERIC_RE = re.compile(
    r"^(?:[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?|0[xX][0-9A-Fa-f]+|0[oO][0-7]+|0[bB][01]+)$"
)
SEMVER_RE = re.compile(r"^\d+\.\d+\.\d+$")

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
    "artist_thinking",
    "physical_medium",
    "emotional_tensions",
    "visual_grammar",
    "vts_entry_question",
    "anti_slop_note",
    "en",
}

REQUIRED_EN_KEYS = {
    "historical_moment",
    "artist_thinking",
    "physical_medium",
    "emotional_tensions",
    "visual_grammar",
    "vts_entry_question",
    "anti_slop_note",
}

REQUIRED_THINKING_KEYS = {
    "core_philosophy",
    "primary_voice_or_text",
    "lived_context_and_habit",
}

REQUIRED_MEDIUM_KEYS = {
    "support",
    "pigment_and_binder",
    "tactile_signature",
}

VALID_MEDIUM_PRESETS = {
    "raw_xuan_ink",
    "sized_silk_ink",
    "silver_foil_tarashikomi",
    "woodblock_bokashi",
    "buon_fresco_plaster",
    "oil_impasto_glaze",
    "chalk_matte_oil",
    "lithograph_laid_paper",
    "plaster_bas_relief",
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
VALID_EVAL_LANGS = {"zh-TW", "en"}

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


def validate_plugins(errors: list[str]) -> dict[str, str]:
    versions = {}
    for path in (AGY_PLUGIN_PATH, GEMINI_PATH, CLAUDE_PLUGIN_PATH, MARKETPLACE_PATH):
        label = path.relative_to(ROOT).as_posix()
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError) as exc:
            errors.append(f"[{label}] Unreadable plugin manifest: {exc}")
            continue
        if not isinstance(data, dict):
            errors.append(f"[{label}] Must be a JSON object.")
            continue
        if path == MARKETPLACE_PATH:
            plugins = data.get("plugins")
            if (data.get("name") != "bynanci" or not data.get("owner")
                    or not isinstance(plugins, list) or len(plugins) != 1
                    or not isinstance(plugins[0], dict)
                    or plugins[0].get("name") != "atelier" or plugins[0].get("source") != "./"
                    or "version" in plugins[0]):
                errors.append(f"[{label}] Expected atelier@bynanci sourced from ./ with version in plugin.json.")
            continue
        versions[label] = data.get("version")
        if data.get("name") != "atelier":
            errors.append(f"[{label}] Expected plugin name 'atelier'.")
        validate_min_str(errors, label, "description", data.get("description"), 10)
        if path == CLAUDE_PLUGIN_PATH:
            validate_min_str(errors, label, "license", data.get("license"), 1)
        if path == AGY_PLUGIN_PATH and data.get("repository") != "https://github.com/bynanci/atelier":
            errors.append(f"[{label}] Antigravity expects a repository URL string.")

    if not (SKILL_ROOT / "agents/openai.yaml").is_file():
        errors.append("Missing Codex interface in skills/atelier/agents/openai.yaml.")
    return versions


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
        errors.append(f"[{label}] Domain mismatch: nga.gov used for non-NGA collection {collection!r}.")

    if host == "digitalarchive.npm.gov.tw" and (
        "national palace museum" not in col_lower and "故宮" not in collection
    ):
        errors.append(
            f"[{label}] Domain mismatch: digitalarchive.npm.gov.tw used for non-NPM collection {collection!r}."
        )


def validate_visual_grammar(errors: list[str], label: str, prefix: str, vg: object) -> list[str]:
    if not isinstance(vg, dict):
        errors.append(f"[{label}] {prefix} must be an object.")
        return []
    missing_vg = REQUIRED_GRAMMAR_KEYS - set(vg.keys())
    if missing_vg:
        errors.append(f"[{label}] Missing {prefix} keys: {sorted(missing_vg)}")
    for vg_key in REQUIRED_GRAMMAR_KEYS:
        if vg_key in vg:
            validate_min_str(errors, label, f"{prefix}.{vg_key}", vg[vg_key], 6)
    return [v for v in vg.values() if isinstance(v, str)]


def validate_artist_thinking(errors: list[str], label: str, prefix: str, at: object) -> list[str]:
    if not isinstance(at, dict):
        errors.append(f"[{label}] {prefix} must be an object.")
        return []
    missing_at = REQUIRED_THINKING_KEYS - set(at.keys())
    if missing_at:
        errors.append(f"[{label}] Missing {prefix} keys: {sorted(missing_at)}")
    for at_key in REQUIRED_THINKING_KEYS:
        if at_key in at:
            validate_min_str(errors, label, f"{prefix}.{at_key}", at[at_key], 10)
    return [v for v in at.values() if isinstance(v, str)]


def validate_physical_medium(
    errors: list[str],
    label: str,
    prefix: str,
    pm: object,
    *,
    require_preset: bool,
) -> list[str]:
    if not isinstance(pm, dict):
        errors.append(f"[{label}] {prefix} must be an object.")
        return []
    req_keys = set(REQUIRED_MEDIUM_KEYS) | ({"medium_preset"} if require_preset else set())
    missing_pm = req_keys - set(pm.keys())
    if missing_pm:
        errors.append(f"[{label}] Missing {prefix} keys: {sorted(missing_pm)}")
    if require_preset and "medium_preset" in pm:
        preset = pm.get("medium_preset")
        if preset not in VALID_MEDIUM_PRESETS:
            errors.append(
                f"[{label}] Invalid {prefix}.medium_preset {preset!r} "
                f"(must be one of {sorted(VALID_MEDIUM_PRESETS)})."
            )
    for key, min_len in (("support", 6), ("pigment_and_binder", 6), ("tactile_signature", 10)):
        if key in pm:
            validate_min_str(errors, label, f"{prefix}.{key}", pm[key], min_len)
    return [v for k, v in pm.items() if k != "medium_preset" and isinstance(v, str)]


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
            validate_min_str(errors, label, "rights.object_id", rights.get("object_id"), 1)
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

        at_values = validate_artist_thinking(errors, label, "artist_thinking", item["artist_thinking"])
        pm_values = validate_physical_medium(
            errors, label, "physical_medium", item["physical_medium"], require_preset=True
        )
        vg_values = validate_visual_grammar(errors, label, "visual_grammar", item["visual_grammar"])
        if not isinstance(item["emotional_tensions"], list) or len(item["emotional_tensions"]) == 0:
            errors.append(f"[{label}] emotional_tensions must be a non-empty list.")

        # Validate bilingual `en` block
        en_texts: list[str] = []
        en = item.get("en")
        if not isinstance(en, dict):
            errors.append(f"[{label}] en must be an object.")
        else:
            missing_en = REQUIRED_EN_KEYS - set(en.keys())
            if missing_en:
                errors.append(f"[{label}] Missing en keys: {sorted(missing_en)}")
            else:
                validate_min_str(errors, label, "en.historical_moment", en["historical_moment"], 10)
                validate_min_str(errors, label, "en.vts_entry_question", en["vts_entry_question"], 6)
                validate_min_str(errors, label, "en.anti_slop_note", en["anti_slop_note"], 10)
                if not isinstance(en["emotional_tensions"], list) or len(en["emotional_tensions"]) == 0:
                    errors.append(f"[{label}] en.emotional_tensions must be a non-empty list.")
                else:
                    for t_idx, tens in enumerate(en["emotional_tensions"]):
                        validate_min_str(errors, label, f"en.emotional_tensions[{t_idx}]", tens, 4)
                        if isinstance(tens, str):
                            en_texts.append(tens)
                en_at_values = validate_artist_thinking(
                    errors, label, "en.artist_thinking", en["artist_thinking"]
                )
                en_pm_values = validate_physical_medium(
                    errors, label, "en.physical_medium", en["physical_medium"], require_preset=False
                )
                en_vg_values = validate_visual_grammar(errors, label, "en.visual_grammar", en["visual_grammar"])
                en_texts.extend(
                    [
                        str(en.get("historical_moment", "")),
                        str(en.get("vts_entry_question", "")),
                        str(en.get("anti_slop_note", "")),
                        *en_at_values,
                        *en_pm_values,
                        *en_vg_values,
                    ]
                )

        text_to_scan = " ".join(
            [
                str(item.get("historical_moment", "")),
                str(item.get("vts_entry_question", "")),
                str(item.get("anti_slop_note", "")),
                *at_values,
                *pm_values,
                *vg_values,
                *en_texts,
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

    if ARTISTS_THINKING_PATH.exists():
        at_text = ARTISTS_THINKING_PATH.read_text(encoding="utf-8")
        at_ids = set(re.findall(r"`([a-z0-9]+(?:-[a-z0-9]+)+-\d{4})`", at_text))
        missing = sorted(canon_ids - at_ids)
        extra = sorted(at_ids - canon_ids)
        if missing:
            errors.append(f"[artists-and-thinking.md] Missing canon IDs: {missing}")
        if extra:
            errors.append(f"[artists-and-thinking.md] Orphan IDs not in canon.json: {extra}")
    else:
        errors.append(f"Missing {ARTISTS_THINKING_PATH}")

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

    if PAIRINGS_PATH.exists():
        p_text = PAIRINGS_PATH.read_text(encoding="utf-8")
        tokens = set(re.findall(r"`([a-z0-9_-]+)`", p_text))
        p_ids = {t for t in tokens if t not in VALID_EMOTION_GROUPS}
        p_groups = {t for t in tokens if t in VALID_EMOTION_GROUPS}
        missing_groups = sorted(VALID_EMOTION_GROUPS - p_groups)
        if missing_groups:
            errors.append(f"[curatorial-pairings.md] Missing emotion_group slugs: {missing_groups}")
        extra = sorted(p_ids - canon_ids)
        if extra:
            errors.append(f"[curatorial-pairings.md] Orphan IDs not in canon.json: {extra}")
    else:
        errors.append(f"Missing {PAIRINGS_PATH}")


def _parse_strict_yaml_scalar(raw: str, *, strict_metadata_string: bool = False) -> tuple[str | None, str | None]:
    val = raw.strip()
    if not val:
        return None, "empty or null value is not allowed"
    if val.startswith(("{", "[", "&", "*", "!", ">", "|")) or val in ("{", "}", "[", "]"):
        return None, f"flow syntax, YAML tag, anchor/alias, or block indicator is not allowed: {val!r}"
    if val.startswith("- ") or val == "-":
        return None, f"YAML list value is not allowed: {val!r}"

    if val.startswith('"'):
        try:
            parsed = json.loads(val)
        except json.JSONDecodeError as exc:
            return None, f"invalid double-quoted string {val!r}: {exc}"
        if not isinstance(parsed, str):
            return None, f"expected string, got {type(parsed).__name__}"
        return parsed, None

    if val.startswith("'"):
        if not re.fullmatch(r"'(?:[^']|'')*'", val):
            return None, f"invalid single-quoted string {val!r}"
        return val[1:-1].replace("''", "'"), None

    if any(ch in val for ch in ("{", "}", "[", "]")):
        return None, f"flow collection characters ({{}}/[]) are not allowed in unquoted scalar: {val!r}"

    if val.startswith("#") or re.search(r"\s+#", val):
        return None, f"unquoted inline YAML comment '#' is not allowed: {val!r}"

    if ": " in val or val.endswith(":"):
        return None, f"unquoted mapping colon (': ' or trailing ':') is not allowed in plain scalar: {val!r}"

    if val.lower() in YAML_BOOL_OR_NULL:
        return None, f"unquoted boolean/null YAML literal is not allowed: {val!r}"

    if strict_metadata_string and YAML_NUMERIC_RE.fullmatch(val):
        return None, f"unquoted numeric literal is not allowed in metadata: {val!r}"

    return val, None


def _fold_yaml_block(
    block_lines: list[str],
    indicator: str,
    errors: list[str] | None = None,
    *,
    key: str = "",
    start_lineno: int = 0,
) -> str:
    first_indent: int | None = None
    for offset, ln in enumerate(block_lines):
        if not ln.strip():
            continue
        indent = len(ln) - len(ln.lstrip(" "))
        if first_indent is None:
            first_indent = indent
        elif indent < first_indent and errors is not None:
            lineno_hint = f":{start_lineno + offset}" if start_lineno else ""
            key_hint = f" for key {key!r}" if key else ""
            errors.append(
                f"[SKILL.md{lineno_hint}] Invalid block scalar indentation{key_hint}: "
                f"line indented {indent} spaces < block indent {first_indent}: {ln!r}."
            )

    base_indent = first_indent if first_indent is not None else 0
    stripped = [
        ln[min(base_indent, len(ln) - len(ln.lstrip(" "))) :] if ln.strip() else ""
        for ln in block_lines
    ]
    chomp_strip = indicator.endswith("-")
    while stripped and stripped[-1] == "":
        stripped.pop()

    if indicator.startswith("|"):
        text = "\n".join(stripped)
    else:
        paragraphs: list[str] = []
        current: list[str] = []
        for ln in stripped:
            if ln == "":
                if current:
                    paragraphs.append(" ".join(current))
                    current = []
                else:
                    paragraphs.append("")
            else:
                current.append(ln)
        if current:
            paragraphs.append(" ".join(current))
        text = "\n".join(paragraphs)

    if not chomp_strip:
        text += "\n"
    return text


def _parse_skill_frontmatter(fm_lines: list[str], errors: list[str]) -> dict[str, object]:
    data: dict[str, object] = {}
    for lineno, line in enumerate(fm_lines, start=2):
        if "\t" in line:
            errors.append(f"[SKILL.md:{lineno}] Tab indentation is not allowed in YAML frontmatter.")
        if "---" in line:
            errors.append(f"[SKILL.md:{lineno}] '---' is not allowed inside YAML frontmatter.")

    i = 0
    n = len(fm_lines)
    while i < n:
        raw = fm_lines[i]
        stripped = raw.strip()
        if not stripped or stripped.startswith("#"):
            i += 1
            continue
        if raw.startswith(" "):
            errors.append(f"[SKILL.md:{i + 2}] Unexpected indented line outside block/mapping: {raw!r}")
            i += 1
            continue

        m = re.match(r"^([A-Za-z0-9_-]+):(?:[ ]+(.*)|[ ]*)$", raw)
        if not m:
            errors.append(f"[SKILL.md:{i + 2}] Invalid frontmatter line: {raw!r}")
            i += 1
            continue

        key = m.group(1)
        rest = (m.group(2) or "").strip()

        if key not in ALLOWED_SKILL_FRONTMATTER_KEYS:
            errors.append(
                f"[SKILL.md:{i + 2}] Unknown frontmatter key {key!r} "
                f"(allowed portable agentskills.io keys: {sorted(ALLOWED_SKILL_FRONTMATTER_KEYS)})."
            )
        if key in data:
            errors.append(f"[SKILL.md:{i + 2}] Duplicate frontmatter key: {key!r}.")

        if key == "metadata":
            if rest:
                errors.append(
                    f"[SKILL.md:{i + 2}] 'metadata' must be a block mapping (no inline/flow value {rest!r})."
                )
                i += 1
                continue
            i += 1
            meta_map: dict[str, str] = {}
            meta_indent: int | None = None
            while i < n:
                ml = fm_lines[i]
                ms = ml.strip()
                if not ms or ms.startswith("#"):
                    i += 1
                    continue
                indent = len(ml) - len(ml.lstrip(" "))
                if indent == 0:
                    break
                if meta_indent is None:
                    meta_indent = indent
                elif indent != meta_indent:
                    errors.append(
                        f"[SKILL.md:{i + 2}] Invalid metadata indentation (nested dicts/blocks not allowed): {ml!r}"
                    )
                    i += 1
                    continue
                if ms.startswith("- ") or ms == "-":
                    errors.append(f"[SKILL.md:{i + 2}] List items are not allowed in metadata: {ml!r}")
                    i += 1
                    continue
                mm = re.match(r"^([A-Za-z0-9_.-]+):(?:[ ]+(.*)|[ ]*)$", ms)
                if not mm:
                    errors.append(f"[SKILL.md:{i + 2}] Invalid metadata entry: {ml!r}")
                    i += 1
                    continue
                mkey = mm.group(1)
                mval_raw = (mm.group(2) or "").strip()
                if mkey in meta_map:
                    errors.append(f"[SKILL.md:{i + 2}] Duplicate metadata key: {mkey!r}.")
                parsed_val, err = _parse_strict_yaml_scalar(mval_raw, strict_metadata_string=True)
                if err is not None or parsed_val is None:
                    errors.append(f"[SKILL.md:{i + 2}] metadata.{mkey}: {err}.")
                else:
                    meta_map[mkey] = parsed_val
                i += 1
            data["metadata"] = meta_map
            continue

        if rest in (">-", ">", "|-", "|"):
            indicator = rest
            i += 1
            block_start_lineno = i + 2
            block_lines: list[str] = []
            while i < n:
                bl = fm_lines[i]
                if bl.strip() == "" or bl.startswith(" "):
                    block_lines.append(bl)
                    i += 1
                else:
                    break
            if not any(bl.strip() for bl in block_lines):
                errors.append(f"[SKILL.md:{i + 1}] Empty block scalar for frontmatter key {key!r}.")
                data[key] = ""
            else:
                data[key] = _fold_yaml_block(
                    block_lines,
                    indicator,
                    errors,
                    key=key,
                    start_lineno=block_start_lineno,
                )
            continue

        parsed_scalar, err = _parse_strict_yaml_scalar(rest, strict_metadata_string=False)
        if err is not None or parsed_scalar is None:
            errors.append(f"[SKILL.md:{i + 2}] {key}: {err}.")
            data[key] = ""
        else:
            data[key] = parsed_scalar
        i += 1

    return data


def validate_skill_md(errors: list[str]) -> str | None:
    if not SKILL_PATH.exists():
        errors.append(f"Missing {SKILL_PATH}")
        return None

    text = SKILL_PATH.read_text(encoding="utf-8").replace("\r\n", "\n")
    lines = text.splitlines()
    if len(lines) > MAX_SKILL_LINES:
        errors.append(f"[SKILL.md] Exceeds {MAX_SKILL_LINES}-line limit ({len(lines)} lines).")

    if not lines or lines[0] != "---":
        errors.append("[SKILL.md] Missing opening YAML frontmatter '---' on line 1.")
        return None

    close_idx: int | None = None
    for idx in range(1, len(lines)):
        if lines[idx] == "---":
            close_idx = idx
            break
    if close_idx is None:
        errors.append("[SKILL.md] Missing closing YAML frontmatter '---'.")
        return None

    fm_lines = lines[1:close_idx]
    body = "\n".join(lines[close_idx + 1 :])
    fm = _parse_skill_frontmatter(fm_lines, errors)

    name = fm.get("name")
    if not isinstance(name, str) or not name.strip():
        errors.append("[SKILL.md] Frontmatter missing non-empty 'name'.")
    else:
        if len(name) > 64 or not re.fullmatch(r"[a-z0-9]+(-[a-z0-9]+)*", name):
            errors.append(
                f"[SKILL.md] Frontmatter 'name' must match ^[a-z0-9]+(-[a-z0-9]+)*$ with len <= 64, got {name!r}."
            )
        if name != SKILL_ROOT.name:
            errors.append(
                f"[SKILL.md] Frontmatter 'name' ({name!r}) must match parent directory ({SKILL_ROOT.name!r})."
            )

    desc = fm.get("description")
    if not isinstance(desc, str) or not desc.strip():
        errors.append("[SKILL.md] Frontmatter missing non-empty 'description'.")
    elif len(desc) > 1024:
        errors.append(f"[SKILL.md] Frontmatter 'description' exceeds 1024 chars ({len(desc)} chars).")

    lic = fm.get("license")
    if not isinstance(lic, str) or not lic.strip():
        errors.append("[SKILL.md] Frontmatter missing non-empty 'license'.")

    compat = fm.get("compatibility")
    if not isinstance(compat, str) or not compat.strip():
        errors.append("[SKILL.md] Frontmatter missing non-empty 'compatibility'.")
    elif len(compat) > 500:
        errors.append(f"[SKILL.md] Frontmatter 'compatibility' exceeds 500 chars ({len(compat)} chars).")

    skill_version: str | None = None
    metadata = fm.get("metadata")
    if not isinstance(metadata, dict) or not metadata:
        errors.append("[SKILL.md] Frontmatter missing non-empty 'metadata' mapping.")
    else:
        for req_k in REQUIRED_SKILL_METADATA_KEYS:
            val = metadata.get(req_k)
            if not isinstance(val, str) or not val.strip():
                errors.append(f"[SKILL.md] Frontmatter metadata missing non-empty string {req_k!r}.")
        ver = metadata.get("version")
        if isinstance(ver, str) and ver.strip():
            skill_version = ver
            if ver != ver.strip():
                errors.append(
                    f"[SKILL.md] Frontmatter metadata 'version' must not have leading or trailing whitespace: {ver!r}."
                )

    fallback_match = re.search(
        r"^## No-Shell / Cloud-Sandbox Fallback\s*$(.*?)(?=^## |\Z)",
        body,
        re.MULTILINE | re.DOTALL,
    )
    if not fallback_match:
        errors.append("[SKILL.md] Missing required '## No-Shell / Cloud-Sandbox Fallback' section.")
    else:
        fallback_section = fallback_match.group(1)
        for req_ref in REQUIRED_NO_SHELL_FALLBACK_REFS:
            if f"`{req_ref}`" not in fallback_section:
                errors.append(
                    f"[SKILL.md] '## No-Shell / Cloud-Sandbox Fallback' missing required reference `{req_ref}`."
                )

    referenced_paths = set(re.findall(r"`((?:references|scripts)/[A-Za-z0-9._/-]+)`", text))
    v5_cli_sources = {
        "scripts/anchor_chronicle.js": ROOT / "v5/cli/ots.ts",
        "scripts/lint_output.js": ROOT / "v5/cli/lint.ts",
        "scripts/media_transfer.js": ROOT / "v5/cli/media.ts",
        "scripts/query_canon.js": ROOT / "v5/cli/query.ts",
        "scripts/tactile_paint.js": ROOT / "v5/cli/tactile.ts",
        "scripts/verify_chronicle_chain.js": ROOT / "v5/cli/verify.ts",
    }
    for rel in sorted(referenced_paths):
        target = SKILL_ROOT / rel
        if not target.exists() and not v5_cli_sources.get(rel, Path()).is_file():
            errors.append(f"[SKILL.md] Referenced file does not exist: skills/atelier/{rel}")

    return skill_version


def validate_evals(errors: list[str]) -> int:
    if not EVALS_PATH.exists():
        errors.append(f"Missing {EVALS_PATH}")
        return 0

    seen_eval_ids: set[str] = set()
    extra = EVALS_PATH.parent / "gestures/prompts.jsonl"
    if not extra.is_file():
        errors.append(f"Missing {extra}")
        return 0
    lines = EVALS_PATH.read_text(encoding="utf-8").splitlines()
    lines += extra.read_text(encoding="utf-8").splitlines()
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
        if "lang" in obj and obj["lang"] not in VALID_EVAL_LANGS:
            errors.append(f"[evals:{lineno}] Invalid lang {obj['lang']!r} (must be {sorted(VALID_EVAL_LANGS)}).")
        if "turns" in obj:
            turns = obj["turns"]
            if not isinstance(turns, list) or len(turns) == 0 or not all(
                isinstance(t, dict) and t.get("role") in ("user", "assistant") and isinstance(t.get("content"), str) and t["content"].strip()
                for t in turns
            ):
                errors.append(f"[evals:{lineno}] turns must be a non-empty list of {{role, content}} objects.")
        prompt = obj.get("prompt")
        if not isinstance(prompt, str) or not prompt.strip():
            errors.append(f"[evals:{lineno}] Missing non-empty prompt.")
        checks = obj.get("expected_checks")
        if not isinstance(checks, list) or len(checks) == 0 or not all(isinstance(c, str) and c.strip() for c in checks):
            errors.append(f"[evals:{lineno}] expected_checks must be a non-empty list of strings.")
        elif mode == "A" and ("no_interview" not in checks or "ends_with_vts_question" in checks):
            errors.append(f"[evals:{lineno}] Mode A must be possible from one description.")
    if seen_eval_ids != {f"eval-{i:02d}" for i in range(1, 37)}:
        errors.append("Expected 28 spoken cases and 8 gesture cases")
    return count


def validate_gallery_sync(errors: list[str]) -> None:
    if not CANON_PATH.exists():
        return
    if str(ROOT / "scripts") not in sys.path:
        sys.path.insert(0, str(ROOT / "scripts"))
    import sync_gallery_data as sync

    try:
        notes = json.loads(sync.NOTES_PATH.read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        errors.append(f"Invalid or missing resonances.json: {exc}")
        return
    for target, build in (
        (sync.OUT_PATH, sync.build_payload),
        (sync.NOTES_OUT, sync.build_notes),
        (sync.MATERIAL_OUT, sync.build_materials),
        (sync.STUDIES_OUT, sync.build_studies),
    ):
        if not target.is_file() or target.read_text(encoding="utf-8") != build():
            errors.append(f"Stale or missing {target.name}. Run python3 scripts/sync_gallery_data.py")

    canon = json.loads(CANON_PATH.read_text(encoding="utf-8"))
    groups = {work["id"]: work["emotion_group"] for work in canon}
    for key, required in (("works", set(groups)), ("groups", set(groups.values()))):
        section = notes.get(key) if isinstance(notes, dict) else None
        if not isinstance(section, dict) or set(section) != required:
            errors.append(f"[resonances.json] {key} must match the canon exactly.")
            continue
        for name, entry in section.items():
            label = f"[resonances.json:{key}.{name}]"
            if not isinstance(entry, dict):
                errors.append(f"{label} Expected a note object.")
                continue
            cues = entry.get("cues")
            if (not isinstance(cues, list) or not cues
                    or not all(isinstance(c, str) and c.strip() and c == c.strip().lower() for c in cues)
                    or len(cues) != len(set(cues))):
                errors.append(f"{label} Expected unique nonempty normalized cues.")
            if key == "works":
                for lang in ("zh", "en"):
                    text = entry.get(lang)
                    validate_min_str(errors, label, lang, text, 12)
                    if isinstance(text, str) and ("?" in text or "？" in text):
                        errors.append(f"{label} Studio notes must not quiz the reader.")
            elif groups.get(str(entry.get("anchor"))) != name:
                errors.append(f"{label} Anchor must belong to its own group.")


def validate_canon_group_balance(errors: list[str]) -> str:
    if not CANON_PATH.exists():
        return ""
    entries = json.loads(CANON_PATH.read_text(encoding="utf-8"))
    by_group: dict[str, dict[str, int]] = {
        g: {"east_asian": 0, "western": 0} for g in sorted(VALID_EMOTION_GROUPS)
    }
    for item in entries:
        g = item.get("emotion_group")
        r = item.get("region")
        if g in by_group and r in ("east_asian", "western"):
            by_group[g][r] += 1
    for g, counts in by_group.items():
        if counts["east_asian"] < 1 or counts["western"] < 1:
            errors.append(
                f"[canon.json] Emotion group {g!r} lacks East-West representation: {counts}."
            )
    symmetric = all(c["east_asian"] == c["western"] for c in by_group.values())
    ea_counts = {c["east_asian"] for c in by_group.values()}
    if symmetric and len(ea_counts) == 1:
        per_side = next(iter(ea_counts))
        return f"per-group {per_side}+{per_side} symmetric"
    return "per-group EA/W symmetric" if symmetric else "per-group EA/W covered"


def validate_v1_artifacts(errors: list[str]) -> None:
    doctrine_path = SKILL_ROOT / "references" / "anti-slop-doctrine.md"
    if not doctrine_path.exists():
        errors.append("Missing skills/atelier/references/anti-slop-doctrine.md")
    else:
        doc_text = doctrine_path.read_text(encoding="utf-8")
        for heading in ("First-Order Banned Keyword Soup", "Second-Order AI Slop Guardrails", "Pretty Picture Trap"):
            if heading not in doc_text:
                errors.append(f"[anti-slop-doctrine.md] Missing required section: {heading!r}")

    for rel in (
        "mcp/atelier_mcp.py",
        "mcp/mcp_config.example.json",
        "mcp/README.md",
        "server.json",
        "scripts/build_mcpb.py",
        "scripts/build_studio.py",
        "skills/atelier/references/description-to-painting.md",
        "scripts/sync_evals_json.py",
        "skills/atelier/references/techniques/physical-media-and-tactility.md",
        "skills/atelier/scripts/tactile_paint.py",
        "evals/evals.json",
        "evals/gestures/prompts.jsonl",
        "evals/gestures/judge-rubrics.jsonl",
        "evals/gestures/crooked-note.svg",
        "evals/gestures/unfinished-sketch.svg",
        "scripts/eval_gestures.py",
        ".github/ISSUE_TEMPLATE/curatorial-rfc.yml",
        ".github/workflows/publish-mcp.yml",
        ".github/workflows/validate-skill-spec.yml",
        "scripts/benchmark_evals.py",
        "evals/benchmarks/README.md",
        "evals/benchmarks/BENCHMARK_REPORT.md",
        "evals/benchmarks/judge-rubrics.jsonl",
        "AGENTS.md",
        "CLAUDE.md",
        ".claude/settings.json",
        "harness/acceptance.json",
        "schemas/harness-acceptance.schema.json",
        "scripts/harness_gate.py",
        "skills/atelier/scripts/lint_output.py",
        "skills/atelier/references/workflows/structured-playbook.md",
    ):
        if not (ROOT / rel).exists():
            errors.append(f"Missing expected artifact: {rel}")


def validate_evals_json_sync(errors: list[str]) -> None:
    if not EVALS_PATH.exists():
        return
    if not EVALS_JSON_PATH.exists():
        errors.append("Missing evals/evals.json. Run: python3 scripts/sync_evals_json.py")
        return
    scripts_dir = str(ROOT / "scripts")
    if scripts_dir not in sys.path:
        sys.path.insert(0, scripts_dir)
    import sync_evals_json as sej

    expected = sej.render_evals_json(EVALS_PATH)
    actual = EVALS_JSON_PATH.read_text(encoding="utf-8")
    if actual != expected:
        errors.append("evals/evals.json is out of sync with the spoken and gesture prompts. Run: python3 scripts/sync_evals_json.py")


def validate_server_json(errors: list[str], expected_version: str | None) -> str | None:
    if not SERVER_JSON_PATH.exists():
        errors.append("Missing server.json.")
        return None
    try:
        data = json.loads(SERVER_JSON_PATH.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        errors.append(f"[server.json] Invalid JSON: {exc}")
        return None
    if not isinstance(data, dict):
        errors.append("[server.json] Root must be a JSON object.")
        return None

    schema_url = data.get("$schema")
    if schema_url != "https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json":
        errors.append(
            "[server.json] '$schema' must be 'https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json'."
        )
    if data.get("name") != "io.github.bynanci/atelier":
        errors.append(f"[server.json] 'name' must be 'io.github.bynanci/atelier', got {data.get('name')!r}.")

    desc = data.get("description")
    if not isinstance(desc, str) or not (1 <= len(desc) <= 100):
        errors.append(
            f"[server.json] 'description' must be 1..100 chars per 2025-12-11 schema, got len={len(desc) if isinstance(desc, str) else 'N/A'}."
        )

    repo = data.get("repository")
    if not isinstance(repo, dict) or repo.get("url") != "https://github.com/bynanci/atelier" or repo.get("source") != "github" or repo.get("id") != "1513249984":
        errors.append("[server.json] 'repository' must match {url: github.com/bynanci/atelier, source: 'github', id: '1513249984'}.")

    pkgs = data.get("packages")
    if not isinstance(pkgs, list) or not pkgs or not isinstance(pkgs[0], dict):
        errors.append("[server.json] 'packages' must be a non-empty list of package objects.")
    else:
        pkg = pkgs[0]
        if pkg.get("registryType") != "mcpb":
            errors.append(f"[server.json] packages[0].registryType must be 'mcpb', got {pkg.get('registryType')!r}.")
        if "registryBaseUrl" in pkg:
            errors.append("[server.json] packages[0] must NOT include 'registryBaseUrl' (rejected by MCP Registry mcpb validator).")
        ident = pkg.get("identifier")
        if not isinstance(ident, str) or not ident.startswith("https://github.com/bynanci/atelier/releases/download/") or "mcp" not in ident.lower():
            errors.append(f"[server.json] packages[0].identifier must be an HTTPS GitHub Release URL containing 'mcp', got {ident!r}.")
        sha = pkg.get("fileSha256")
        if not isinstance(sha, str) or not re.fullmatch(r"[0-9a-f]{64}", sha):
            errors.append(f"[server.json] packages[0].fileSha256 must be 64-char lowercase hex, got {sha!r}.")
        transport = pkg.get("transport")
        if not isinstance(transport, dict) or transport.get("type") != "stdio":
            errors.append("[server.json] packages[0].transport must be {'type': 'stdio'}.")

    server_version = data.get("version") if isinstance(data.get("version"), str) else None
    check_ver = expected_version or server_version
    if check_ver:
        scripts_dir = str(ROOT / "scripts")
        if scripts_dir not in sys.path:
            sys.path.insert(0, scripts_dir)
        import build_mcpb as bm

        for drift_err in bm.check_server_json(ROOT, check_ver):
            errors.append(f"[server.json] {drift_err}")

    return server_version


def validate_mcp_config(errors: list[str]) -> None:
    if not MCP_CONFIG_PATH.exists():
        errors.append(f"Missing {MCP_CONFIG_PATH.relative_to(ROOT)}")
        return
    try:
        cfg = json.loads(MCP_CONFIG_PATH.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        errors.append(f"[mcp/mcp_config.example.json] Invalid JSON: {exc}")
        return
    if not isinstance(cfg, dict):
        errors.append("[mcp/mcp_config.example.json] Root must be a JSON object.")
        return
    servers = cfg.get("mcpServers")
    if not isinstance(servers, dict) or not isinstance(servers.get("atelier"), dict):
        errors.append("[mcp/mcp_config.example.json] Missing object 'mcpServers.atelier'.")
        return
    atelier = servers["atelier"]
    if not isinstance(atelier.get("command"), str) or not atelier["command"].strip():
        errors.append("[mcp/mcp_config.example.json] 'mcpServers.atelier.command' must be a non-empty string.")
    args = atelier.get("args")
    if not isinstance(args, list) or not args or not all(isinstance(a, str) and a.strip() for a in args):
        errors.append("[mcp/mcp_config.example.json] 'mcpServers.atelier.args' must be a non-empty list of strings.")
    env = atelier.get("env")
    if not isinstance(env, dict):
        errors.append("[mcp/mcp_config.example.json] Missing 'mcpServers.atelier.env' object.")
        return
    if env.get("PYTHONUTF8") != "1":
        errors.append("[mcp/mcp_config.example.json] 'mcpServers.atelier.env.PYTHONUTF8' must equal '1'.")
    if env.get("PYTHONUNBUFFERED") != "1":
        errors.append("[mcp/mcp_config.example.json] 'mcpServers.atelier.env.PYTHONUNBUFFERED' must equal '1'.")


def validate_version_parity(
    errors: list[str],
    plugin_versions: dict[str, str],
    skill_version: str | None,
    server_version: str | None,
) -> str:
    mcp_version: str | None = None
    if MCP_SERVER_PATH.exists():
        spec = importlib.util.spec_from_file_location("atelier_mcp_parity_check", MCP_SERVER_PATH)
        if spec is None or spec.loader is None:
            errors.append("Unable to load mcp/atelier_mcp.py for version parity check.")
        else:
            prev_atelier_root = os.environ.get("ATELIER_ROOT")
            prev_sys_path = list(sys.path)
            os.environ["ATELIER_ROOT"] = str(ROOT)
            try:
                mod = importlib.util.module_from_spec(spec)
                spec.loader.exec_module(mod)
                server_info = getattr(mod, "SERVER_INFO", None)
                if isinstance(server_info, dict) and isinstance(server_info.get("version"), str):
                    mcp_version = server_info["version"]
            finally:
                if prev_atelier_root is None:
                    os.environ.pop("ATELIER_ROOT", None)
                else:
                    os.environ["ATELIER_ROOT"] = prev_atelier_root
                sys.path[:] = prev_sys_path

    versions = {
        **plugin_versions,
        "skills/atelier/SKILL.md": skill_version,
        "mcp/atelier_mcp.py": mcp_version,
        "server.json": server_version,
    }
    for label, ver in versions.items():
        if not isinstance(ver, str) or not SEMVER_RE.fullmatch(ver):
            errors.append(f"[version-parity] {label} requires X.Y.Z, got {ver!r}.")
        elif ver != skill_version:
            errors.append(f"[version-parity] {label} has {ver!r}, expected SKILL.md {skill_version!r}.")
    return skill_version or "unknown"


IIIF_KEYS = ("iiif_manifest", "detail_crop_url", "detail_crop_alt", "iiif_license", "iiif_attribution")
IIIF_ELIGIBLE_SOURCE_HOSTS: dict[str, dict[str, object]] = {
    "digitalarchive.npm.gov.tw": {
        "crop_hosts": {"iiifod.npm.gov.tw"},
        "manifest_hosts": {"digitalarchive.npm.gov.tw", "iiifod.npm.gov.tw"},
        "license": "CC BY 4.0",
    },
    "www.rijksmuseum.nl": {
        "crop_hosts": {"iiif.micr.io"},
        "manifest_hosts": {"iiif.micr.io", "data.rijksmuseum.nl", "id.rijksmuseum.nl"},
        "license": "CC0",
    },
    "www.nga.gov": {
        "crop_hosts": {"api.nga.gov"},
        "manifest_hosts": {"api.nga.gov", "media.nga.gov"},
        "license": "CC0",
    },
    "www.artic.edu": {
        "crop_hosts": {"www.artic.edu"},
        "manifest_hosts": {"api.artic.edu"},
        "license": "CC0",
    },
}
IIIF_REGION_RE = re.compile(
    r"^(?:full|square|(?:pct:)?\d+(?:\.\d+)?,\d+(?:\.\d+)?,\d+(?:\.\d+)?,\d+(?:\.\d+)?)$"
)
IIIF_SIZE_RE = re.compile(r"^(!)?(?:(\d+),(\d*)|,(\d+))$")
IIIF_QUALITY_FMT_RE = re.compile(r"^(?:default|color|gray)\.(?:jpg|png|webp)$")
MAX_IIIF_CROP_DIM = 1200


def validate_iiif_fields(errors: list[str]) -> tuple[int, int]:
    """Enforce default-deny IIIF host allowlist, Tate hard-deny, license/attribution, and <=1200px crop bounds."""
    if not CANON_PATH.exists():
        return (0, 0)
    entries = json.loads(CANON_PATH.read_text(encoding="utf-8"))
    crop_count = 0
    manifest_count = 0

    for item in entries:
        aid = item.get("id", "<unknown>")
        rights = item.get("rights", {})
        present_iiif = [k for k in IIIF_KEYS if k in rights]
        if not present_iiif:
            continue

        src_host = (urlparse(rights.get("source_url", "")).hostname or "").lower()
        policy = IIIF_ELIGIBLE_SOURCE_HOSTS.get(src_host)
        if policy is None:
            errors.append(
                f"[{aid}] IIIF fields {present_iiif} are hard-denied for source host {src_host!r} (permalink-only)."
            )
            continue

        if "detail_crop_url" in rights:
            for req in ("detail_crop_alt", "iiif_license", "iiif_attribution"):
                if not isinstance(rights.get(req), str) or len(rights[req].strip()) < 3:
                    errors.append(f"[{aid}] rights.detail_crop_url requires non-empty rights.{req}.")
        if "iiif_manifest" in rights:
            for req in ("iiif_license", "iiif_attribution"):
                if not isinstance(rights.get(req), str) or len(rights[req].strip()) < 3:
                    errors.append(f"[{aid}] rights.iiif_manifest requires non-empty rights.{req}.")

        expected_license = policy["license"]
        if rights.get("iiif_license") != expected_license:
            errors.append(
                f"[{aid}] rights.iiif_license must be {expected_license!r} for {src_host}, got {rights.get('iiif_license')!r}."
            )
        if src_host == "digitalarchive.npm.gov.tw":
            attr = rights.get("iiif_attribution", "")
            if "CC BY 4.0" not in attr or "www.npm.gov.tw" not in attr:
                errors.append(
                    f"[{aid}] NPM Taiwan rights.iiif_attribution must include 'CC BY 4.0' and 'www.npm.gov.tw'."
                )

        if "iiif_manifest" in rights:
            manifest_count += 1
            m_url = rights["iiif_manifest"]
            parsed_m = urlparse(m_url)
            m_host = (parsed_m.hostname or "").lower()
            if parsed_m.scheme != "https" or m_host not in policy["manifest_hosts"]:
                errors.append(
                    f"[{aid}] rights.iiif_manifest host {m_host!r} not in allowlist {sorted(policy['manifest_hosts'])}."
                )

        if "detail_crop_url" in rights:
            crop_count += 1
            c_url = rights["detail_crop_url"]
            parsed_c = urlparse(c_url)
            c_host = (parsed_c.hostname or "").lower()
            if parsed_c.scheme != "https" or c_host not in policy["crop_hosts"]:
                errors.append(
                    f"[{aid}] rights.detail_crop_url host {c_host!r} not in allowlist {sorted(policy['crop_hosts'])}."
                )
            segs = [s for s in parsed_c.path.split("/") if s]
            if len(segs) < 4:
                errors.append(f"[{aid}] rights.detail_crop_url lacks 4 trailing IIIF path segments: {c_url}")
            else:
                region_seg, size_seg, rot_seg, qfmt_seg = segs[-4:]
                if not IIIF_REGION_RE.fullmatch(region_seg):
                    errors.append(f"[{aid}] rights.detail_crop_url invalid IIIF region {region_seg!r}.")
                if size_seg.startswith("^") or size_seg in ("full", "max") or size_seg.startswith("pct:"):
                    errors.append(
                        f"[{aid}] rights.detail_crop_url size {size_seg!r} forbidden (must be bounded <= {MAX_IIIF_CROP_DIM}px)."
                    )
                else:
                    sm = IIIF_SIZE_RE.fullmatch(size_seg)
                    if not sm:
                        errors.append(f"[{aid}] rights.detail_crop_url size {size_seg!r} invalid (expected w,, ,h, w,h, or !w,h).")
                    else:
                        dims = [int(d) for d in sm.groups()[1:] if d]
                        if not dims or any(d < 1 or d > MAX_IIIF_CROP_DIM for d in dims):
                            errors.append(
                                f"[{aid}] rights.detail_crop_url size {size_seg!r} out of 1..{MAX_IIIF_CROP_DIM}px bounds."
                            )
                if rot_seg not in ("0", "90", "180", "270"):
                    errors.append(f"[{aid}] rights.detail_crop_url invalid IIIF rotation {rot_seg!r}.")
                if not IIIF_QUALITY_FMT_RE.fullmatch(qfmt_seg):
                    errors.append(f"[{aid}] rights.detail_crop_url invalid IIIF quality.format {qfmt_seg!r}.")

            if "detail_crop_alt" in rights:
                validate_min_str(errors, aid, "rights.detail_crop_alt", rights["detail_crop_alt"], 8)

    return (crop_count, manifest_count)


def validate_gallery_offline_purity(errors: list[str]) -> None:
    gallery = ROOT / "gallery"
    for name in (
        "index.html", "collection.html", "studio.css", "brush.css", "brush.js",
        "scale.js", "plate.js", "scale.css",
        "lessons.js", "lesson-data.js", "lessons.css", "lesson-ink.js",
        "archive.js", "notebook.js", "wetfield.js", "wet-gpu.js", "foley.js", "surface.js",
        "chronicle.js", "motion.js", "ink.js", "recorder.js", "vendor/mediabunny.min.js", "replay.js", "replay.css",
        "spacetime.js", "spacetime-view.js", "spacetime.css", "trace.js", "study-data.js",
        "material-data.js", "materials.js", "gesture.js", "meaning.js", "reading.js", "journal.js", "pigment.js", "paper.js",
        "touch.js", "paint.js", "gesture-view.js", "voice.js", "media.js", "studio.js", "seal.svg",
    ):
        path = gallery / name
        if not path.is_file():
            errors.append(f"Missing gallery/{name}")
            continue
        source = path.read_text(encoding="utf-8")
        for label, pattern in (
            ("external resource", r"<(?:img|link|script|iframe)\b[^>]*\b(?:src|href)\s*=\s*['\"]?(?:https?:)?//"),
            ("external stylesheet or CSS asset", r"(?:@import\s+|url\s*\(\s*)[\"']?(?:https?:)?//"),
            ("network request", r"\b(?:fetch|sendBeacon|XMLHttpRequest|WebSocket|EventSource)\s*\("),
        ):
            if re.search(pattern, source, re.IGNORECASE):
                errors.append(f"[gallery/{name}] Offline-purity violation: found {label}.")
        if name == "collection.html":
            if 'referrerPolicy = "no-referrer"' not in source:
                errors.append("[gallery/collection.html] Missing no-referrer on the opt-in IIIF image loader.")
            if 'img.crossOrigin = "anonymous"' not in source or "use-credentials" in source:
                errors.append("[gallery/collection.html] Require anonymous CORS for opt-in IIIF images.")


def validate_css_contrast(errors: list[str]) -> None:
    if not CANON_PATH.exists():
        return
    scripts_path = str(SKILL_ROOT / "scripts")
    if scripts_path not in sys.path:
        sys.path.insert(0, scripts_path)
    import query_canon as qc

    # 1. Verify OKLCH reference vectors (pure stdlib math)
    oklch_vectors = [
        ("#000000", (0.0, 0.0, None)),
        ("#FFFFFF", (1.0, 0.0, None)),
        ("#FF0000", (0.6280, 0.2577, 29.23)),
        ("#00FF00", (0.8664, 0.2948, 142.50)),
        ("#0000FF", (0.4520, 0.3132, 264.05)),
        ("#FFFF00", (0.9680, 0.2110, 109.77)),
    ]
    for hx, (exp_L, exp_C, exp_H) in oklch_vectors:
        L, C, H = qc.hex_to_oklch(hx)
        if abs(L - exp_L) > 0.0005 or abs(C - exp_C) > 0.0005:
            errors.append(f"[oklch] Vector {hx} mismatch: got ({L}, {C}, {H}), expected ({exp_L}, {exp_C}, {exp_H}).")
        if exp_H is None:
            if H is not None:
                errors.append(f"[oklch] Achromatic {hx} must return H=None, got {H!r}.")
        elif H is None or abs(H - exp_H) > 0.05:
            errors.append(f"[oklch] Hue mismatch for {hx}: got {H!r}, expected {exp_H}.")

    # 2. Verify APCA-W3 0.0.98G-4g keystones
    apca_vectors = [
        ("#000000", "#FFFFFF", 106.04),
        ("#FFFFFF", "#000000", -107.88),
        ("#888888", "#FFFFFF", 63.06),
        ("#FFFFFF", "#888888", -68.54),
    ]
    for txt_hex, bg_hex, exp_lc in apca_vectors:
        got_lc = qc.apca_contrast(txt_hex, bg_hex)
        if abs(got_lc - exp_lc) > 0.05:
            errors.append(f"[apca] Keystone {txt_hex}/{bg_hex} mismatch: got {got_lc}, expected {exp_lc}.")

    # 3. Validate all 48 works across CSS, DTCG 2025.10, DTCG hex (SDv4), and Tailwind v4
    entries = json.loads(CANON_PATH.read_text(encoding="utf-8"))
    for item in entries:
        aid = item["id"]
        css = qc.format_css([item])
        m_surf = re.search(r"--atelier-surface:\s*(#[0-9A-Fa-f]{6});", css)
        m_ink = re.search(r"--atelier-ink:\s*(#[0-9A-Fa-f]{6});", css)
        if not m_surf or not m_ink:
            errors.append(f"[{aid}] Failed to emit --atelier-surface/--atelier-ink tokens.")
            continue
        cr = qc.contrast_ratio(m_surf.group(1), m_ink.group(1))
        if cr < 4.5:
            errors.append(f"[{aid}] CSS token contrast below WCAG AA 4.5:1 ({cr:.2f}:1).")
        if "oklch(" not in css or "APCA ink Lc" not in css:
            errors.append(f"[{aid}] CSS export missing OKLCH comment or informational APCA Lc readout.")

        # DTCG 2025.10
        dtcg_2025 = json.loads(qc.format_dtcg([item], compat="2025.10"))
        surf_val = dtcg_2025["color"]["atelier"]["surface"]["$value"]
        if (
            not isinstance(surf_val, dict)
            or surf_val.get("colorSpace") != "oklch"
            or not isinstance(surf_val.get("components"), list)
            or len(surf_val["components"]) != 3
            or not HEX_COLOR_RE.fullmatch(surf_val.get("hex", ""))
        ):
            errors.append(f"[{aid}] Invalid DTCG 2025.10 color $value: {surf_val!r}")
        dim_2025 = dtcg_2025["spacing"]["atelier"]["ma-section"]["$value"]
        if dim_2025 != {"value": 4, "unit": "rem"}:
            errors.append(f"[{aid}] Invalid DTCG 2025.10 dimension $value: {dim_2025!r}")

        # DTCG hex (Style Dictionary v4 compat)
        dtcg_hex = json.loads(qc.format_dtcg([item], compat="hex"))
        surf_hex = dtcg_hex["color"]["atelier"]["surface"]["$value"]
        if not isinstance(surf_hex, str) or not HEX_COLOR_RE.fullmatch(surf_hex):
            errors.append(f"[{aid}] Invalid DTCG hex compat color $value: {surf_hex!r}")
        dim_hex = dtcg_hex["spacing"]["atelier"]["ma-section"]["$value"]
        if dim_hex != "4rem":
            errors.append(f"[{aid}] Invalid DTCG hex compat SDv4 dimension $value: {dim_hex!r}")

        # Tailwind v4 @theme + sibling @supports fallback
        tw = qc.format_tailwind([item])
        theme_idx = tw.find("@theme {")
        supports_idx = tw.find("@supports not (color: oklch(0 0 0))")
        if theme_idx == -1 or supports_idx == -1 or supports_idx < theme_idx:
            errors.append(f"[{aid}] Tailwind v4 export missing top-level @theme or sibling @supports fallback.")
        else:
            theme_block = tw[theme_idx:supports_idx]
            if "}" not in theme_block:
                errors.append(f"[{aid}] Tailwind v4 @supports appears nested inside @theme block.")

    # Multi-work Tailwind slug prefix check
    if len(entries) >= 2:
        tw_multi = qc.format_tailwind(entries[:2])
        for item in entries[:2]:
            if f"--color-atelier-{item['id']}-surface:" not in tw_multi:
                errors.append(f"[{item['id']}] Multi-work Tailwind export missing collision-free slug prefix.")


def main() -> int:
    errors: list[str] = []

    plugin_versions = validate_plugins(errors)
    canon_ids, region_counts = validate_canon(errors)
    group_status = validate_canon_group_balance(errors)
    if canon_ids:
        validate_cross_references(errors, canon_ids)
    iiif_crops, iiif_manifests = validate_iiif_fields(errors)
    skill_version = validate_skill_md(errors)
    eval_count = validate_evals(errors)
    validate_evals_json_sync(errors)
    validate_gallery_sync(errors)
    validate_gallery_offline_purity(errors)
    validate_v1_artifacts(errors)
    validate_mcp_config(errors)
    server_version = validate_server_json(errors, skill_version)
    verified_version = validate_version_parity(errors, plugin_versions, skill_version, server_version)
    validate_css_contrast(errors)

    if errors:
        print("VALIDATION FAILED:", file=sys.stderr)
        for err in errors:
            print(f"  - {err}", file=sys.stderr)
        return 1

    print(
        f"OK: {len(canon_ids)} bilingual public-domain masterworks validated "
        f"(east_asian={region_counts['east_asian']}, western={region_counts['western']}, {group_status}, "
        f"max death_year <= {MAX_DEATH_YEAR}, 0 banned AI-slop keywords, "
        f"WCAG AA + OKLCH/APCA/DTCG/Tailwind OK, opt-in IIIF crops={iiif_crops}/manifests={iiif_manifests} OK, "
        f"plugin manifests OK, provenance & cross-refs synced, SKILL.md & No-Shell fallback OK, "
        f"MCP config/server.json/.mcpb SHA-256 & 6-file version parity v{verified_version} OK, "
        f"doctrine/MCP/RFC/benchmarks OK, gallery offline-pure & synced, evals.json synced, {eval_count} evals OK)."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
