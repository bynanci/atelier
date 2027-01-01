"""Development-only kit builder. No Python runtime is bundled in the v5 core."""
import hashlib
import io
import json
import posixpath
import re
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import build_mcpb as mcp
import build_studio as studio

VERSION = "6.0.0"
OUT = Path(sys.argv[1]).resolve()
SKILL = OUT / "skills/atelier"


def archive(files):
    stream = io.BytesIO()
    with zipfile.ZipFile(stream, "w") as z:
        for name, data in sorted(files.items()):
            mcp._write_deterministic_entry(z, name, data)
    return stream.getvalue()


def write(path, data):
    target = OUT / path
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(data)


def dumps(data):
    return (json.dumps(data, ensure_ascii=False, indent=2) + "\n").encode()


def text_safe_license_path(path):
    path = path.as_posix()
    if path == "LICENSE":
        return "LICENSE.txt"
    if path.endswith(".LICENSE"):
        return path[:-8] + "-LICENSE.txt"
    if path == "LICENSE-CONTENT" or path.endswith("/LICENSE-CONTENT"):
        return path + ".txt"
    return path


def guide(source, destination, generated=None):
    """Relocate checkout links without changing external URLs or shell examples."""
    def relocate(match):
        target = posixpath.normpath(posixpath.join("v5", match[1]))
        if not (ROOT / target).is_file():
            raise ValueError(f"Broken source link in {source} to {target}")
        installed = (generated or {}).get(target, target.removeprefix("v5/"))
        return "](" + posixpath.relpath(installed, posixpath.dirname(destination) or ".") + ")"
    text = (ROOT / "v5" / source).read_text(encoding="utf-8")
    return re.sub(r"\]\(([^:#?\s)]+)\)", relocate, text).encode()


def update(text):
    text = text.replace("Python 3.10+ stdlib tools", "Node.js 18+ tools")
    text = text.replace("Python 3.10+", "Node.js 18+").replace("需要 Python 3.10 以上", "需要 Node.js 18 以上")
    text = text.replace('scripts/chronicle.py`, `scripts/chronicle_frames.py', 'scripts/verify_chronicle_chain.js')
    for name in ("query_canon", "tactile_paint", "media_transfer", "lint_output", "atelier_mcp",
                 "pack_atelier_archive", "verify_chronicle_chain", "export_iiif"):
        text = text.replace(name + ".py", name + ".js")
        for prefix in ("python3 ", "python3 -IS ", "python3 -I "):
            text = text.replace(prefix+"scripts/"+name+".js","node skills/atelier/scripts/"+name+".js")
            for path in ("skills/atelier/scripts/", "mcp/"):
                text = text.replace(prefix+path+name+".js", "node "+path+name+".js")
    return (text.replace("~/.venvs/atelier-sign/bin/python scripts/verify_chronicle_chain.js",
                         "node skills/atelier/scripts/verify_chronicle_chain.js")
                .replace("docs/chronicle.md` 的 Python 指令", "docs/chronicle.md` 的 Node.js 指令")
                .replace("scripts/chronicle.py", "scripts/verify_chronicle_chain.js")
                .replace("between Python and browser rasterizers", "between the CLI and browser rasterizers")
                .replace("separately from the Python runtime", "in the source checkout")
                .replace("](../v5/optional/", "](../optional/")
                .replace("optional/voice-companion/", "optional/voice/")
                .replace("optional/c2pa-provenance/", "optional/c2pa/"))


# npm distributes this license with CRLF. Git stores it as LF. Normalize
# this upstream notice once, before packaging or embedding it in the HTML.
SPECTRAL = (ROOT / "engine/SPECTRAL-LICENSE.txt").read_text(encoding="utf-8").encode("utf-8")
ESM = b'{"type":"module"}\n'


def package_skill():
    source = (ROOT / "skills/atelier/SKILL.md").read_text(encoding="utf-8")
    old = json.loads((ROOT / "plugin.json").read_bytes())["version"]
    skill_text = update(source).replace('version: "'+old+'"', 'version: "'+VERSION+'"')
    write("skills/atelier/SKILL.md", skill_text.encode("utf-8"))
    for path in (SKILL / "references").rglob("*.md"):
        write(path.relative_to(OUT).as_posix(), update(path.read_text(encoding="utf-8")).encode("utf-8"))
    for rel in ("plugin.json", ".claude-plugin/plugin.json", "gemini-extension.json"):
        plugin = json.loads((ROOT / rel).read_bytes())
        plugin["version"] = VERSION
        write(rel, dumps(plugin))
    shutil.copyfile(ROOT / "LICENSE", SKILL / "LICENSE.txt")
    shutil.copyfile(ROOT / "v5/vendor/zlib.LICENSE", SKILL / "zlib-LICENSE.txt")
    write("skills/atelier/SPECTRAL-LICENSE.txt", SPECTRAL)
    write("skills/atelier/scripts/package.json", ESM)
    allowed = {".md", ".yaml", ".png", ".json", ".js", ".txt"}
    files = {}
    for path in SKILL.rglob("*"):
        if not path.is_file() or path.suffix not in allowed:
            continue
        rel = "atelier/" + path.relative_to(SKILL).as_posix()
        data = path.read_bytes()
        if path.suffix == ".md":
            data = data.replace(b"skills/atelier/scripts/", b"scripts/")
        files[rel] = data
    write("atelier-skill.zip", archive(files))


def package_mcp():
    write("mcp/package.json", ESM)
    metadata = OUT / "mcp/metadata.js"
    api = json.loads(subprocess.check_output(["node", metadata]))
    metadata.unlink()
    manifest = mcp.build_manifest(ROOT, VERSION)
    manifest.update(api)
    entry = "mcp/atelier_mcp.js"
    manifest["server"] = {"type":"node", "entry_point":entry, "mcp_config":{
        "command":"node", "args":["${__dirname}/"+entry]}}
    manifest["compatibility"]["runtimes"] = {"node":">=18.0.0"}
    files = {text_safe_license_path(Path(rel)):p.read_bytes()
             for p,rel in mcp._collect_files(ROOT) if not rel.endswith(".py")}
    for path in files:
        files[path] = files[path].replace(b"mediabunny.LICENSE", b"mediabunny-LICENSE.txt")
    for path in files:
        if path.startswith("skills/atelier/references/"):
            files[path] = (OUT/path).read_bytes()
    files["SPECTRAL-LICENSE.txt"] = SPECTRAL
    files["mcp/package.json"] = ESM
    files[entry] = (OUT / entry).read_bytes()
    files["manifest.json"] = dumps(manifest)
    files["zlib-LICENSE.txt"] = (ROOT / "v5/vendor/zlib.LICENSE").read_bytes()
    # Keep the installation note, excluding links to optional workers that
    # only exist in the full toolkit.
    intro, marker, _ = (ROOT / "v5/README.md").read_text().partition("## Commands from the extracted toolkit")
    if not marker:
        raise ValueError("Missing boundary for MCPB installation notes")
    files["README.md"] = intro.rstrip().encode() + b"\n"
    for name, data in files.items():
        if name.startswith("mcp/"):
            write(name, data)
    # MCP Apps run in a sealed iframe without wasm-eval permission. Use the
    # independent Canvas renderer there, also when running from the toolkit.
    write("mcp/ui/brush.js", files["gallery/brush.js"])
    bundle = archive(files)
    if len(bundle) >= 256000:
        raise ValueError("MCPB must stay below 256000 bytes")
    print("MCPB", len(bundle), "bytes")
    write("atelier.mcpb", bundle)
    digest = hashlib.sha256(bundle).hexdigest()
    write("atelier.mcpb.sha256", (digest+"  atelier.mcpb\n").encode())
    server = json.loads((ROOT/"server.json").read_bytes())
    server["version"] = VERSION
    server["packages"][0].update(identifier=mcp.RELEASE_URL_TEMPLATE.format(version=VERSION),fileSha256=digest)
    write("server.json", dumps(server))
    write("mcp/mcp_config.example.json", dumps({"mcpServers":{"atelier":{"command":"node","args":[entry]}}}))


def package_optional():
    # Strict allowlist. Cargo targets, user models, keys and executables are
    # machine-local. Neither packaging nor normal use compiles the workers.
    write("optional/package.json", ESM)
    tree = ROOT / "v5/optional"
    files = ["build.js"]
    for worker, extra in {
        "voice": ["src/wav.rs", "tests/workflow.rs", "tests/fixtures/whisper.rs"],
        "decode": ["tests/worker.rs", *("tests/fixtures/" + name for name in (
            "baseline.jpg", "progressive.jpg", "baseline.rgb", "cmyk.jpg", "cmyk.rgb",
            "alpha.webp", "alpha.rgb", "animated.webp", "animated.rgb"))],
        "c2pa": ["rust-toolchain.toml", "src/pixels.rs", "src/binding.rs", "src/profile.rs", "src/sdk.rs", "src/tests.rs"],
    }.items():
        files.extend(f"{worker}/{name}" for name in ("Cargo.toml", "Cargo.lock", "src/main.rs", "README.md", *extra))
    for name in files:
        path = tree / name
        if not path.is_file() or path.resolve() != path:
            raise ValueError(f"Missing or indirect native source: {name}")
        write("optional/" + name, path.read_bytes())
    for name in ("package.json", "package-lock.json", "profile.json", "README.md", "semantic-lint.js",
                 "browser.js", "inference.js", "evaluate.js", "diagnostics.js", "eval/fixtures.jsonl", "eval/challenge.jsonl"):
        path = tree / "semantic-lint" / name
        if not path.is_file() or path.resolve() != path:
            raise ValueError(f"Missing or indirect optional semantic-lint asset: {name}")
        write("optional/semantic-lint/" + name, path.read_bytes())


def package_kit():
    # OUT starts empty and contains only named assets from assets.json and the
    # compilers. Never walk an existing install, dist/, optional/ or a user's home.
    import build_studio_demo as demos
    from build_release import check_guide_links

    write("LICENSE.txt", (ROOT / "LICENSE").read_bytes())
    write("SPECTRAL-LICENSE.txt", SPECTRAL)
    write("README.md", guide("README.md", "README.md"))
    write("examples/two-days.atelier", demos.notebook())
    write("docs/quiet-studio/pressure.html", demos.pressure())
    write("evals/meaning/trial.html", demos.meaning_trial())
    write("spacetime-check.html", studio.build_benchmark().encode())
    for name in (
        "docs/guide.zh-Hant.md", "docs/archives.md", "docs/scale.md", "docs/chronicle.md",
        "docs/quiet-studio/README.md", "docs/quiet-studio/leave-the-paper.md",
        *(f"docs/quiet-studio/v6/{file}" for file in (
            "README.md", "lens.html", "hardware-matrix.json", "wet-comparison.json", "colour.json", "gpu.json", "video.json", "video-fallback.json",
            "video.csv", "h264.csv", "h264-detail.csv", "rates.csv", "control.csv", "sweep.csv", "q0.csv", "tune-av1.csv",
            "semantic-sensitivity.json",
            "semantic-q8.json", "semantic-fp32.json", "semantic-mdeberta.json", "semantic-controls.json",
        )),
        "docs/quiet-studio/lens.html", "docs/quiet-studio/video-v3.1.csv",
        "docs/quiet-studio/paper.mp4", "docs/quiet-studio/paper-2.png",
        "docs/quiet-studio/three-choices.png", "docs/quiet-studio/meaning.png",
        "docs/releases/v6.0.0.md", "docs/releases/v5.0.1.md", "docs/releases/v5.0.0.md", "lessons/README.md", "lessons/works.json",
        "lessons/pairs/light.json", "lessons/pairs/weight.json", "schemas/chronicle.schema.json",
    ):
        data = (ROOT / name).read_bytes()
        # Only adapt legacy guides. The v6 research instructions refer to
        # Python measurement scripts in a checkout, even in the Node toolkit.
        if name.endswith(".md") and not name.startswith(("docs/quiet-studio/v6/", "docs/releases/v6.")):
            data = update(data.decode()).encode()
        output_name = text_safe_license_path(Path(name))
        if output_name.endswith("/README.md") or output_name == "README.md":
            data = data.replace(b"mediabunny.LICENSE", b"mediabunny-LICENSE.txt")
        if name == "docs/quiet-studio/README.md":
            data = guide("studies.md", name, {"README.md": "atelier.html",
                                                "docs/archives.md": "examples/two-days.atelier"})
        write(output_name, data)
        if output_name != name:
            (OUT / name).unlink(missing_ok=True)
    vendored_license = OUT / "gallery/vendor/mediabunny.LICENSE"
    if vendored_license.is_file():
        vendored_license.rename(OUT / "gallery/vendor/mediabunny-LICENSE.txt")
    vendored_readme = OUT / "gallery/vendor/README.md"
    if vendored_readme.is_file():
        vendored_readme.write_bytes(vendored_readme.read_bytes().replace(
            b"mediabunny.LICENSE", b"mediabunny-LICENSE.txt"))
    vendored_js = OUT / "gallery/vendor/mediabunny.min.js"
    if vendored_js.is_file():
        vendored_js.write_bytes(vendored_js.read_bytes().replace(
            b"mediabunny.LICENSE", b"mediabunny-LICENSE.txt"))
    files = {p.relative_to(OUT).as_posix(): p.read_bytes() for p in OUT.rglob("*") if p.is_file()}
    check_guide_links(files)
    kit = f"atelier-{VERSION}.zip"
    write(kit, archive(files))
    names = (kit, "atelier-skill.zip", "atelier.mcpb", "atelier.html", "server.json")
    sums = "".join(f"{hashlib.sha256((OUT/name).read_bytes()).hexdigest()}  {name}\n" for name in names)
    write("SHA256SUMS.txt", sums.encode("ascii"))
    for name in names:
        print(name, (OUT/name).stat().st_size, "bytes")


# The static studies are independent v4 interoperability fixtures. The main
# studio, collection and all new creative exports run the v5 implementation.
studio.GALLERY = OUT/"gallery"
write("atelier.html", studio.build_html().encode() + b"\n<!-- Spectral.js 3.0.0\n" + SPECTRAL + b"-->\n")
studio.GALLERY = ROOT/"gallery"
package_skill()
package_optional()
package_mcp()
package_kit()
