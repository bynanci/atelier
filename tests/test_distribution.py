"""Check discoverable skills, MCPB content and agent metadata without a client installation."""

import io
import json
import re
import struct
import sys
import unittest
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))

import build_mcpb  # noqa: E402
import build_studio  # noqa: E402
import validate_canon  # noqa: E402


class Distribution(unittest.TestCase):
    def test_compact_studio_preserves_public_data_and_surrounding_code(self):
        for name, marker in build_studio.PUBLIC_DATA.items():
            with self.subTest(name=name):
                original = (ROOT / "gallery" / name).read_text(encoding="utf-8")
                embedded = build_studio.read(name)
                self.assertLess(len(embedded), len(original))
                before, after = [], []
                for text, result in ((original, before), (embedded, after)):
                    prefix, body = text.split(marker, 1)
                    data, end = json.JSONDecoder().raw_decode(body)
                    result.extend([prefix, data, body[end:]])
                self.assertEqual(before, after)

    def test_install_manifests(self):
        errors = []
        versions = validate_canon.validate_plugins(errors)
        self.assertEqual(errors, [])
        self.assertEqual(len(versions), 3)
        self.assertEqual(set(versions.values()), {json.loads((ROOT / "server.json").read_text())["version"]})
        for path, key in [("plugin.json", "logo"), (".claude-plugin/plugin.json", "icon")]:
            manifest = json.loads((ROOT / path).read_text())
            self.assertTrue((ROOT / manifest[key]).is_file())
        self.assertNotIn("mcpServers", json.loads((ROOT / "gemini-extension.json").read_text()))
        self.assertEqual(list((ROOT / "skills").rglob("SKILL.md")), [ROOT / "skills/atelier/SKILL.md"])

    def test_skill_icons_and_prompt(self):
        with zipfile.ZipFile(io.BytesIO(build_studio.build_skill())) as archive:
            # openai.yaml follows the official single-level, quoted scalar format.
            lines = archive.read("atelier/agents/openai.yaml").decode().splitlines()
            self.assertEqual(lines[0], "interface:")
            values = {}
            for line in lines[1:]:
                self.assertRegex(line, r'^  [a-z_]+: ".*"$')
                key, value = line.strip().split(": ", 1)
                self.assertNotIn(key, values)
                values[key] = json.loads(value)
            self.assertIn("$atelier", values["default_prompt"])
            self.assertIn("Atelier", values["display_name"])
            self.assertTrue(25 <= len(values["short_description"]) <= 64)
            for field, side in (("icon_small", 128), ("icon_large", 512)):
                path = values[field]
                self.assertRegex(path, r"^\./assets/[\w-]+\.png$")
                png = archive.read("atelier/" + path[2:])
                self.assertEqual(png[:8], b"\x89PNG\r\n\x1a\n")
                self.assertEqual(struct.unpack(">2I", png[16:24]), (side, side))

    def test_mcpb_has_ui_static_templates_and_both_locales(self):
        version = build_mcpb._default_version(ROOT)
        bundle, _, _ = build_mcpb.build_mcpb_bytes(ROOT, version)
        with zipfile.ZipFile(io.BytesIO(bundle)) as archive:
            data = json.loads(archive.read("manifest.json"))
            self.assertEqual(data["manifest_version"], "0.3")
            for icon in data["icons"]:
                dims = struct.unpack(">2I", archive.read(icon["src"])[16:24])
                self.assertEqual(icon["size"], "%dx%d" % dims)
            self.assertEqual(data["localization"]["default_locale"], "en-US")
            self.assertIn(b"ui/initialize", archive.read("mcp/ui/studio.html"))
            self.assertLess(len(bundle), 256_000)
            for asset in ("gallery/brush.js", "gallery/brush.css"):
                self.assertEqual(archive.read(asset), (ROOT / asset).read_bytes())
            for local in ("gallery/trace.js", "gallery/study-data.js"):
                self.assertNotIn(local, archive.namelist())
            self.assertFalse(any(name.startswith(("optional/", "evals/")) for name in archive.namelist()))
            for locale, title in (("zh-Hant", "心裡的畫"), ("en-US", "Paint in words")):
                path = data["localization"]["resources"].replace("${locale}", locale)
                localized = json.loads(archive.read(path))
                self.assertIn(title, localized["display_name"])
                for group in ("tools", "prompts"):
                    self.assertEqual([x["name"] for x in data[group]], [x["name"] for x in localized[group]])
                    for entry in localized[group]:
                        pattern = r"[\u4e00-\u9fff]" if locale == "zh-Hant" else r"[A-Za-z]"
                        self.assertRegex(entry["description"], pattern)
            for prompt in data["prompts"]:
                arguments = re.findall(r"\$\{arguments\.(\w+)\}", prompt["text"])
                self.assertCountEqual(arguments, prompt["arguments"])
            self.assertIn("No interview", data["prompts"][0]["text"])
