#!/usr/bin/env python3
"""Verify the actual CLI exports consumed by the three standalone design examples."""

import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
EXAMPLES = ROOT / "examples/design-tokens"
CLI = ROOT / "skills/atelier/scripts/query_canon.py"
WORK = "whistler-nocturne-battersea-1872"


def exported(path, *args):
    output = subprocess.check_output([sys.executable, CLI, "--id", WORK, "--format", *args], text=True)
    if output != (EXAMPLES / path).read_text(encoding="utf-8"):
        raise ValueError(f"Refresh {path} with the commands in examples/design-tokens/README.md")
    return output


def main():
    native = json.loads(exported("style-dictionary-v5/atelier.tokens.json", "dtcg"))
    legacy = json.loads(exported("style-dictionary-v4/atelier.tokens.json", "dtcg", "--dtcg-compat", "hex"))
    css = exported("tailwind-v4/atelier.css", "tailwind")
    theme, fallback = css.split("@supports not (color: oklch(0 0 0)) {")
    assert "@theme {" in theme and theme.rstrip().endswith("}") and ":root {" in fallback
    roles = {"ink", "surface", "muted", "accent", "hairline"}
    assert set(native["color"]["atelier"]) == set(legacy["color"]["atelier"]) == roles
    for role in roles:
        value = native["color"]["atelier"][role]["$value"]
        assert value["colorSpace"] == "oklch" and len(value["components"]) == 3
        hex_color = legacy["color"]["atelier"][role]["$value"]
        assert re.fullmatch("#[0-9a-fA-F]{6}", hex_color) and value["hex"].lower() == hex_color.lower()
        name = "--color-atelier-" + role
        assert name + ": oklch(" in theme and f"{name}: {hex_color};".lower() in fallback.lower()
    for name in ("ma-section", "ma-gutter"):
        length = native["spacing"]["atelier"][name]["$value"]
        assert length["unit"] == "rem"
        assert str(length["value"]) + "rem" == legacy["spacing"]["atelier"][name]["$value"]
    print("OK: DTCG 2025.10 OKLCH, SD v4 hex and Tailwind v4 @theme + fallback match all three examples.")


if __name__ == "__main__":
    main()
